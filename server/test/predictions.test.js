import assert from 'node:assert/strict';
import { after, beforeEach, describe, it, mock } from 'node:test';
import { createToken } from '../src/auth/token.js';
import { applySchema } from '../src/db/applySchema.js';
import { createPool } from '../src/db/pool.js';
import { savePrediction, scoreOver } from '../src/db/predictionStore.js';
import { BUCKETS, bucketOf, nextOver, pointsFor } from '../src/domain/predictions.js';
import { createEngine } from '../src/sim/engine.js';
import { JWT_SECRET, startTestApp } from './helpers.js';
import { until } from './liveHelpers.js';
import { scriptBalls, scriptGame } from './scripted.js';
import { seededRandom } from './seeded.js';

describe('prediction rules', () => {
  it('puts 5, 6, 10 and 11 runs in the right buckets', () => {
    assert.deepEqual(
      [0, 5, 6, 10, 11, 36].map(bucketOf),
      ['0-5', '0-5', '6-10', '6-10', '11+', '11+'],
    );
  });

  it('gives 10 for the right bucket, 3 for a neighbour, else 0', () => {
    const table = BUCKETS.map((picked) => BUCKETS.map((actual) => pointsFor(picked, actual)));
    assert.deepEqual(table, [
      [10, 3, 0],
      [3, 10, 3],
      [0, 3, 10],
    ]);
  });

  it('finds the first over that can still be predicted', () => {
    const dots = (overs) => Array.from({ length: overs }, () => [0, 0, 0, 0, 0, 0]);
    const first = (overs) => scriptBalls('A', 'B', overs);
    const second = (overs) =>
      scriptBalls('B', 'A', overs).map((ball) => ({ ...ball, innings: 2 }));
    const one = (balls) => balls.map((ball) => ({ ...ball, innings: 1 }));
    const whole = one(first([[1, 0, 0, 0, 0, 0], ...dots(19)]));

    assert.deepEqual(nextOver([]), { innings: 1, over: 1 });
    assert.deepEqual(nextOver(one(first([['wd']]))), { innings: 1, over: 2 });
    assert.deepEqual(nextOver(one(first(dots(19)))), { innings: 1, over: 20 });
    assert.deepEqual(nextOver(whole.slice(0, -5)), { innings: 2, over: 1 }); // over 20 begun
    assert.deepEqual(nextOver(whole), { innings: 2, over: 1 }); // last ball of innings 1
    const allOut = one(first([['W', 'W', 'W', 'W', 'W', 'W'], ['W', 'W', 'W', 'W']]));
    assert.deepEqual(nextOver(allOut), { innings: 2, over: 1 });
    assert.deepEqual(nextOver([...whole, ...second([[0]])]), { innings: 2, over: 2 });
    assert.equal(nextOver([...whole, ...second([...dots(19), [0]])]), null); // over 20 begun
    assert.equal(nextOver([...whole, ...second([[6]])]), null); // chased: finished
  });
});

describe('predictions', () => {
  let app;
  let engine;
  let round;
  let fans;
  let otherPool;

  // Each test starts with a fresh game whose balls are written by hand.
  beforeEach(async () => {
    await app?.close();
    await otherPool?.end();
    otherPool = null;
    app = await startTestApp();
    engine = createEngine({ pool: app.pool, random: seededRandom(4) });
    await engine.setUp();
    round = await scriptGame(app.pool);
    // The app's own memory must hear this engine, as on the real server.
    await app.recent.start();
    fans = [];
  });
  after(async () => {
    await app?.close();
    await otherPool?.end();
  });

  async function fan(name = `Fan ${fans.length + 1}`, role = 'fan') {
    const { rows } = await app.pool.query(
      `INSERT INTO users (email, password_hash, name, role) VALUES ($1, 'x', $2, $3) RETURNING id`,
      [`secret${fans.length}@example.com`, name, role],
    );
    const user = { id: rows[0].id, name };
    user.headers = { authorization: `Bearer ${createToken(user.id, JWT_SECRET)}` };
    fans.push(user);
    return user;
  }

  const predict = (user, innings, over, bucket = '0-5', id = 'demo') =>
    app.post(`/api/matches/${id}/predictions`, { innings, over, bucket }, user?.headers);
  const get = (path, user) => app.request('GET', `/api/matches/${path}`, { headers: user?.headers });
  const board = async (user, id = 'demo') => (await get(`${id}/leaderboard`, user)).body;

  async function bowl(count) {
    let ball;
    for (let i = 0; i < count; i += 1) ball = await engine.bowlNextBall();
    // app.recent listens to its own engine, so wait for its database check.
    await until(() => app.recent.lastSeq() === ball.seq);
    return ball;
  }

  const saved = async () =>
    (
      await app.pool.query(
        `SELECT user_id, round, innings, over_number AS over, bucket, status, points
         FROM predictions ORDER BY id`,
      )
    ).rows;
  const results = async () => (await saved()).map((p) => [p.status, p.points]);

  // Another connection pool, whose transactions stop just before COMMIT until
  // "release" is called. This keeps a row lock held for as long as we like.
  function pausedPool() {
    otherPool ??= createPool({ databaseUrl: process.env.TEST_DATABASE_URL, databaseSsl: false });
    let release;
    let reached;
    const gate = new Promise((resolve) => (release = resolve));
    const paused = new Promise((resolve) => (reached = resolve));
    const pool = {
      async connect() {
        const client = await otherPool.connect();
        return {
          async query(sql, values) {
            if (sql === 'COMMIT') {
              reached();
              await gate;
            }
            return client.query(sql, values);
          },
          release: (err) => client.release(err),
        };
      },
    };
    return { pool, paused, release };
  }

  const someoneWaitsForALock = async () =>
    (
      await app.pool.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      )
    ).rowCount > 0;

  it('saves a pick of any logged-in user and answers 201', async () => {
    for (const role of ['fan', 'admin']) {
      const res = await predict(await fan(role, role), 1, 3, '11+');
      assert.equal(res.status, 201);
      const { id, createdAt, ...rest } = res.body.prediction;
      assert.ok(Number.isInteger(id) && !Number.isNaN(Date.parse(createdAt)));
      assert.deepEqual(rest, { round, innings: 1, over: 3, bucket: '11+', status: 'open', points: 0 });
    }
  });

  it('answers 401 without a valid token', async () => {
    for (const headers of [undefined, { authorization: 'Bearer nonsense' }]) {
      assert.equal((await predict({ headers }, 1, 1)).status, 401);
      assert.equal((await get('demo/predictions', { headers })).status, 401);
    }
  });

  it('answers 400 with a message for a bad body', async () => {
    const user = await fan();
    const good = { innings: 1, over: 3, bucket: '0-5' };
    const bad = [
      {},
      [],
      { ...good, innings: 0 },
      { ...good, innings: 3 },
      { ...good, innings: '1' },
      { ...good, over: 0 },
      { ...good, over: 21 },
      { ...good, over: 1.5 },
      { ...good, over: '3' },
      { ...good, bucket: '0-6' },
      { ...good, bucket: ' 0-5' },
      { over: 3, bucket: '0-5' },
    ];
    for (const body of bad) {
      const res = await app.post('/api/matches/demo/predictions', body, user.headers);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.ok(res.body.error);
    }
    const empty = await app.request('POST', '/api/matches/demo/predictions', {
      headers: user.headers,
    });
    assert.equal(empty.status, 400);
    assert.deepEqual(await saved(), []);
  });

  it('answers 404 for an unknown match and 409 for a finished one', async () => {
    const user = await fan();
    for (const id of ['other', 'demo-99', `demo-${round}`, 'demo-0']) {
      assert.equal((await predict(user, 1, 1, '0-5', id)).status, 404, id);
      assert.equal((await get(`${id}/predictions`, user)).status, 404, id);
      assert.equal((await get(`${id}/leaderboard`)).status, 404, id);
    }
    assert.equal((await predict(user, 1, 1, '0-5', 'demo-2')).status, 409);
  });

  it('refuses a second pick for an over and keeps the first', async () => {
    const user = await fan();
    assert.equal((await predict(user, 1, 2, '6-10')).status, 201);
    const again = await predict(user, 1, 2, '11+');
    assert.equal(again.status, 409);
    assert.match(again.body.error, /already predicted/);
    assert.deepEqual((await saved()).map((p) => p.bucket), ['6-10']);
    assert.equal((await predict(user, 2, 2)).status, 201); // same over, other innings
  });

  it('saves one of 20 picks sent at the same moment', async () => {
    const user = await fan();
    const answers = await Promise.all(Array.from({ length: 20 }, () => predict(user, 1, 5)));
    const statuses = answers.map((res) => res.status).sort();
    assert.deepEqual(statuses, [201, ...Array(19).fill(409)]);
    assert.equal((await saved()).length, 1);
  });

  it('refuses an over that has started, even by only a wide', async () => {
    const user = await fan();
    const ball = await bowl(1);
    assert.equal(ball.extraType, 'wide');
    const res = await predict(user, 1, 1);
    assert.equal(res.status, 409);
    assert.match(res.body.error, /already started/);
    assert.equal((await predict(user, 1, 2)).status, 201);
    assert.equal((await predict(user, 2, 1)).status, 201);
  });

  it('refuses every over of innings 1 once innings 2 is here', async () => {
    const user = await fan();
    await bowl(24);
    for (const over of [1, 4, 20]) assert.equal((await predict(user, 1, over)).status, 409);
    assert.equal((await predict(user, 2, 1)).status, 201);
  });

  it('makes a pick wait for a ball in progress, then refuses it', async () => {
    const user = await fan();
    const { pool, paused, release } = pausedPool();
    const bowling = createEngine({ pool }).bowlNextBall(); // holds the match row
    await paused;
    let answered = false;
    const request = predict(user, 1, 1).finally(() => (answered = true));
    await until(someoneWaitsForALock);
    assert.equal(answered, false);
    release();
    await bowling;
    assert.equal((await request).status, 409);
    assert.deepEqual(await saved(), []);
  });

  it('makes a ball wait for a pick in progress, then bowls it', async () => {
    const user = await fan();
    const { pool, paused, release } = pausedPool();
    const choice = { userId: user.id, matchId: 'demo', innings: 1, over: 1, bucket: '6-10' };
    const saving = savePrediction(pool, choice);
    await paused;
    let bowled = false;
    const bowling = engine.bowlNextBall().finally(() => (bowled = true));
    await until(someoneWaitsForALock);
    assert.equal(bowled, false);
    // Another pick does not have to wait: FOR SHARE locks run side by side.
    assert.equal((await predict(await fan(), 1, 2)).status, 201);
    release();
    assert.ok((await saving).prediction);
    await bowling;
  });

  it('scores an over on its 6th legal ball, counting extras', async () => {
    const [a, b, c] = [await fan(), await fan(), await fan()];
    await predict(a, 1, 1, '6-10');
    await predict(b, 1, 1, '0-5');
    await predict(c, 1, 2, '0-5');
    await bowl(6); // the wide means this is only 5 legal balls
    assert.deepEqual(await results(), [['open', 0], ['open', 0], ['open', 0]]);
    await bowl(1);
    assert.deepEqual(await results(), [['scored', 10], ['scored', 3], ['open', 0]]);
    await bowl(6); // over 2 makes 11
    assert.deepEqual(await results(), [['scored', 10], ['scored', 3], ['scored', 0]]);
  });

  it('scores the last over and voids the later ones when an innings ends', async () => {
    const user = await fan();
    await predict(user, 1, 4, '0-5');
    await predict(user, 1, 5, '0-5');
    await predict(user, 1, 20, '0-5');
    await predict(user, 2, 2, '6-10');
    await predict(user, 2, 3, '6-10');
    await bowl(24); // all out in the middle of over 4
    assert.deepEqual(await results(), [
      ['scored', 10],
      ['void', 0],
      ['void', 0],
      ['open', 0],
      ['open', 0],
    ]);
    await bowl(8); // the chase ends in the middle of over 2
    assert.deepEqual((await results()).slice(3), [['scored', 10], ['void', 0]]);
    assert.equal((await saved()).filter((p) => p.status === 'open').length, 0);
  });

  it('scores from the saved balls when the prepared innings was remade', async () => {
    const user = await fan();
    await predict(user, 1, 1, '6-10');
    await bowl(3);
    await app.pool.query('DELETE FROM prepared_innings');
    while (
      (await app.pool.query('SELECT 1 FROM balls WHERE round = $1 AND over_number = 2', [round]))
        .rowCount === 0
    ) {
      await bowl(1);
    }
    const { rows } = await app.pool.query(
      'SELECT sum(runs)::int AS runs FROM balls WHERE round = $1 AND over_number = 1',
      [round],
    );
    const points = pointsFor('6-10', bucketOf(rows[0].runs));
    assert.deepEqual(await results(), [['scored', points]]);
  });

  it('saves neither the ball nor the points if the transaction fails', async () => {
    await predict(await fan(), 1, 1, '6-10');
    await bowl(6);
    const failingPool = {
      async connect() {
        const client = await app.pool.connect();
        return {
          query: (sql, values) =>
            sql === 'COMMIT' ? Promise.reject(new Error('commit failed')) : client.query(sql, values),
          release: (err) => client.release(err),
        };
      },
    };
    await assert.rejects(createEngine({ pool: failingPool }).bowlNextBall(), /commit failed/);
    assert.deepEqual(await results(), [['open', 0]]);
    assert.equal((await app.pool.query('SELECT 1 FROM balls WHERE round = $1', [round])).rowCount, 6);
    await bowl(1);
    assert.deepEqual(await results(), [['scored', 10]]);
  });

  it('never scores a prediction twice', async () => {
    await predict(await fan(), 1, 1, '6-10');
    await bowl(7);
    await app.pool.query('UPDATE balls SET runs = 20 WHERE round = $1', [round]);
    const over = { matchId: 'demo', round, innings: 1, over: 1, inningsEnded: true };
    await scoreOver(app.pool, over);
    assert.deepEqual(await results(), [['scored', 10]]);
  });

  it('runs no prediction query for a ball that ends nothing', async () => {
    const texts = [];
    const spyPool = {
      async connect() {
        const client = await app.pool.connect();
        return {
          query(sql, values) {
            texts.push(sql);
            return client.query(sql, values);
          },
          release: (err) => client.release(err),
        };
      },
    };
    const spied = createEngine({ pool: spyPool });
    for (let i = 0; i < 6; i += 1) await spied.bowlNextBall();
    assert.doesNotMatch(texts.join(), /predictions/);
    await spied.bowlNextBall();
    assert.match(texts.join(), /predictions/);
  });

  it('adds up two games, shares ranks and never shows an email', async () => {
    const [a, b, c, d, idle] = [await fan(), await fan(), await fan(), await fan(), await fan()];
    await predict(a, 1, 1, '6-10'); // 10
    await predict(b, 1, 1, '6-10'); // 10
    await predict(c, 1, 1, '0-5'); // 3
    await predict(d, 1, 1, '11+'); // 3
    await predict(idle, 2, 9); // will be void, so not on the board
    await bowl(32); // the whole first game
    const next = await scriptGame(app.pool);
    assert.equal(next, round + 1);
    await predict(d, 1, 1, '6-10'); // 10
    await predict(c, 1, 2, '11+'); // 10
    await predict(a, 1, 3, '6-10'); // 3
    await bowl(19);

    const res = await get('demo/leaderboard');
    const row = (rank, user, points, correct, predictions) => ({
      rank,
      userId: user.id,
      name: user.name,
      points,
      correct,
      predictions,
    });
    assert.deepEqual(res.body, {
      leaderboard: [
        row(1, a, 13, 1, 2),
        row(1, c, 13, 1, 2),
        row(1, d, 13, 1, 2),
        row(4, b, 10, 1, 1),
      ],
    });
    assert.doesNotMatch(res.text, /@|email|password/);
    assert.deepEqual((await get('demo-2/leaderboard')).body, res.body);
    assert.deepEqual((await board(b)).me, row(4, b, 10, 1, 1));
    assert.equal((await board(idle)).me, null);
    const bad = await get('demo/leaderboard', { headers: { authorization: 'Bearer nonsense' } });
    assert.equal(bad.status, 200);
    assert.equal('me' in bad.body, false);
  });

  it('puts more correct picks first when points are equal', async () => {
    const [a, b] = [await fan(), await fan()];
    const insert = `INSERT INTO predictions
      (user_id, match_id, round, innings, over_number, bucket, status, points)
      VALUES ($1, 'demo', 1, 1, $2, '0-5', 'scored', $3)`;
    for (let over = 1; over <= 4; over += 1) {
      await app.pool.query(insert, [a.id, over, over === 4 ? 1 : 3]); // 10 from near misses
    }
    await app.pool.query(insert, [b.id, 1, 10]);
    const rows = (await board()).leaderboard;
    assert.deepEqual(rows.map((r) => [r.userId, r.rank, r.points]), [
      [b.id, 1, 10],
      [a.id, 2, 10],
    ]);
  });

  it('lists 100 rows but still gives "me" below them', async () => {
    await app.pool.query(
      `INSERT INTO users (email, password_hash, name)
       SELECT 'many' || n || '@example.com', 'x', 'Many ' || n FROM generate_series(1, 100) n`,
    );
    const last = await fan('Last');
    await app.pool.query(
      `INSERT INTO predictions
         (user_id, match_id, round, innings, over_number, bucket, status, points)
       SELECT id, 'demo', 1, 1, 1, '0-5', 'scored',
              CASE WHEN id = $1 THEN 0 ELSE 10 END FROM users`,
      [last.id],
    );
    const body = await board(last);
    assert.equal(body.leaderboard.length, 100);
    assert.equal(body.me.rank, 101);
  });

  // Counts the reads of the top 100, and can hold or fail the next one.
  function watchBoardReads() {
    const real = app.pool.query.bind(app.pool);
    const watch = { reads: 0, next: null };
    watch.mock = mock.method(app.pool, 'query', async (sql, values) => {
      if (!sql.includes('LIMIT $2')) return real(sql, values);
      watch.reads += 1;
      const act = watch.next;
      watch.next = null;
      const result = await real(sql, values);
      await act?.();
      return result;
    });
    return watch;
  }

  it('reads the board once, and again only after an over is scored', async () => {
    await predict(await fan(), 1, 1, '6-10');
    const watch = watchBoardReads();
    await Promise.all([board(), board(), board()]);
    await bowl(6);
    assert.deepEqual((await board()).leaderboard, []);
    assert.equal(watch.reads, 1);
    await bowl(1);
    assert.equal((await board()).leaderboard[0].points, 10);
    await board();
    assert.equal(watch.reads, 2);
  });

  it('does not keep a failed read, or one that an over overtook', async () => {
    await predict(await fan(), 1, 1, '6-10');
    const watch = watchBoardReads();
    const log = mock.method(console, 'error', () => {});
    watch.next = () => Promise.reject(new Error('database is down'));
    assert.equal((await get('demo/leaderboard')).status, 500);
    log.mock.restore();

    // The over ends after the database answered but before we got the answer.
    watch.next = () => bowl(7);
    assert.equal((await board()).leaderboard[0]?.points, 10);
    assert.equal(watch.reads, 3);
  });

  it('gives a fan only their own picks of the current game, newest first', async () => {
    const [a, b] = [await fan(), await fan()];
    await predict(a, 1, 2);
    await predict(b, 1, 3);
    await predict(a, 1, 4);
    const mine = (await get('demo/predictions', a)).body.predictions;
    assert.deepEqual(mine.map((p) => p.over), [4, 2]);
    assert.deepEqual((await get('demo-2/predictions', a)).body, { predictions: [] });
    await bowl(32);
    assert.deepEqual((await get('demo/predictions', a)).body, { predictions: [] });
    const old = (await get(`demo-${round}/predictions`, a)).body.predictions;
    assert.deepEqual(old.map((p) => p.status), ['scored', 'scored']);
  });

  it('gives nextOver in the live match, also just after a game ends', async () => {
    const next = async () => (await get('demo')).body.match.nextOver;
    assert.deepEqual(await next(), { innings: 1, over: 1 });
    await bowl(1);
    assert.deepEqual(await next(), { innings: 1, over: 2 });
    await bowl(23);
    assert.deepEqual(await next(), { innings: 2, over: 1 });
    await bowl(8);
    const match = (await get('demo')).body.match;
    assert.equal(match.round, round + 1);
    assert.deepEqual(match.innings, []);
    assert.deepEqual(match.nextOver, { innings: 1, over: 1 });
    assert.equal((await get('demo-2')).body.match.nextOver, undefined);
  });

  it('keeps picks when old games are deleted, and the schema runs again', async () => {
    await predict(await fan(), 1, 1);
    await applySchema(app.pool);
    await app.pool.query('UPDATE matches SET round = round + 30');
    await app.pool.query('UPDATE games SET round = round + 30 WHERE round = $1', [round]);
    await app.pool.query('DELETE FROM prepared_innings');
    let ball = await engine.bowlNextBall();
    while (ball.round !== round + 31) ball = await engine.bowlNextBall();
    assert.equal((await saved()).length, 1);
    const { rows } = await app.pool.query(
      `SELECT relrowsecurity AS on FROM pg_class WHERE oid = 'predictions'::regclass`,
    );
    assert.equal(rows[0].on, true);
  });
});
