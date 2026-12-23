import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { createPool } from '../src/db/pool.js';
import { ballsAfter, ballsOfRound } from '../src/db/ballStore.js';
import { withTransaction } from '../src/db/transaction.js';
import { createEngine } from '../src/sim/engine.js';
import { playHistory, startGame } from '../src/sim/games.js';
import { loadPrepared } from '../src/sim/preparedInnings.js';
import { checkInnings } from './cricketRules.js';
import { openTestDatabase } from './helpers.js';
import { seededRandom } from './seeded.js';

describe('engine', () => {
  let pool;
  let engine;
  let heard;

  const newEngine = (usedPool = pool) => createEngine({ pool: usedPool, random: seededRandom(5) });
  const match = async () => (await pool.query(`SELECT * FROM matches WHERE id = 'demo'`)).rows[0];
  const games = async () => (await pool.query('SELECT * FROM games ORDER BY round')).rows;
  const assertNoGaps = (balls) =>
    balls.forEach((ball, index) => assert.equal(ball.seq, balls[0].seq + index));

  async function bowlUntil(done) {
    while (!done(await match())) await engine.bowlNextBall();
  }

  before(async () => {
    pool = await openTestDatabase();
  });
  beforeEach(async () => {
    for (const table of ['matches', 'games', 'balls', 'prepared_innings']) {
      await pool.query(`DELETE FROM ${table}`);
    }
    engine = newEngine();
    heard = [];
    engine.onBall((ball) => heard.push(ball));
  });
  after(() => pool?.end());

  it('creates three finished games on an empty database, once, without announcing them', async () => {
    await Promise.all([engine.setUp(), newEngine().setUp()]);
    await engine.setUp();
    const list = await games();
    assert.deepEqual(list.map((g) => g.status), ['finished', 'finished', 'finished', 'live']);
    assert.ok(list.slice(0, 3).every((g) => g.result && g.scores.length === 2));
    const balls = await ballsAfter(pool, 'demo', 0);
    assert.equal(balls[0].seq, 1);
    assertNoGaps(balls);
    assert.equal((await match()).last_seq, balls.length);
    assert.equal((await match()).round, 4);
    for (let round = 1; round <= 3; round += 1) {
      const game = await ballsOfRound(pool, 'demo', round);
      const first = game.filter((ball) => ball.innings === 1);
      const { runs } = checkInnings(first);
      checkInnings(game.filter((ball) => ball.innings === 2), { target: runs + 1 });
    }
    assert.ok(await loadPrepared(pool, 'demo', 4, 1), 'the first live innings is ready');
    assert.equal(heard.length, 0);
  });

  it('never repeats or skips a ball when many calls arrive at once', async () => {
    await engine.setUp();
    const start = (await match()).last_seq;
    const planned = await loadPrepared(pool, 'demo', 4, 1);
    // A second engine with its own connections, like a second server: only the
    // row lock in the database can keep the two apart.
    const otherPool = createPool({ databaseUrl: process.env.TEST_DATABASE_URL, databaseSsl: false });
    const other = newEngine(otherPool);
    const calls = [];
    for (let i = 0; i < 30; i += 1) calls.push(engine.bowlNextBall(), other.bowlNextBall());
    const results = await Promise.all(calls);
    await otherPool.end();

    const seqs = results.map((ball) => ball.seq).sort((a, b) => a - b);
    assert.deepEqual(seqs, Array.from({ length: 60 }, (_, i) => start + 1 + i));
    const stored = await ballsOfRound(pool, 'demo', 4);
    const strip = ({ over, ball, batter, bowler, runs }) => ({ over, ball, batter, bowler, runs });
    assert.deepEqual(stored.map(strip), planned.slice(0, 60).map(strip));
    // Listeners of one server hear its balls in order.
    assert.deepEqual(heard.map((b) => b.seq), heard.map((b) => b.seq).toSorted((a, b) => a - b));
    assert.equal(heard.length, 30);
    assert.ok(await loadPrepared(pool, 'demo', 4, 2), 'innings 2 is prepared early');
  });

  it('finishes a game, saves the result and starts the next one', async () => {
    await engine.setUp();
    await bowlUntil((m) => m.innings === 2);
    assert.ok(await loadPrepared(pool, 'demo', 4, 2));
    await engine.bowlNextBall();
    assert.ok(await loadPrepared(pool, 'demo', 5, 1), 'the next game is prepared early');
    await bowlUntil((m) => m.round === 5);

    const list = await games();
    const finished = list.find((g) => g.round === 4);
    assert.equal(finished.status, 'finished');
    assert.match(finished.result, /won by|tied/);
    assert.equal(list.at(-1).round, 5);
    assert.equal(list.at(-1).status, 'live');
    const game = await ballsOfRound(pool, 'demo', 4);
    const { runs } = checkInnings(game.filter((ball) => ball.innings === 1));
    checkInnings(game.filter((ball) => ball.innings === 2), { target: runs + 1 });
    assert.equal(heard.length, game.length);

    const next = await engine.bowlNextBall();
    assert.deepEqual([next.round, next.innings, next.over, next.ball], [5, 1, 1, 1]);
    assert.equal(next.seq, game.at(-1).seq + 1);
    assert.equal(next.battingTeam, list.at(-1).team1);
  });

  it('continues from the last saved ball after a restart', async () => {
    await engine.setUp();
    let last;
    for (let i = 0; i < 10; i += 1) last = await engine.bowlNextBall();
    const restarted = newEngine();
    await restarted.setUp();
    const next = await restarted.bowlNextBall();
    assert.equal(next.seq, last.seq + 1);
    assert.equal((await ballsOfRound(pool, 'demo', 4)).length, 11);
  });

  it('does not fetch the whole prepared innings for a normal ball', async () => {
    await engine.setUp();
    await engine.bowlNextBall(); // the first ball also prepares the next innings
    const wholeInnings = JSON.stringify(await loadPrepared(pool, 'demo', 4, 1)).length;
    // The same database, counting the size of everything it sends back.
    let received = 0;
    const countingPool = {
      async connect() {
        const client = await pool.connect();
        return {
          async query(sql, values) {
            const result = await client.query(sql, values);
            received += JSON.stringify(result.rows ?? []).length;
            return result;
          },
          release: (err) => client.release(err),
        };
      },
    };
    await newEngine(countingPool).bowlNextBall();
    assert.ok(wholeInnings > 10_000);
    assert.ok(received > 0 && received < 1500, `received ${received} characters`);
  });

  it('remakes a lost prepared innings half way through', async () => {
    await engine.setUp();
    for (let i = 0; i < 20; i += 1) await engine.bowlNextBall();
    await pool.query('DELETE FROM prepared_innings');
    await bowlUntil((m) => m.innings === 2);
    await pool.query('DELETE FROM prepared_innings');
    await bowlUntil((m) => m.round === 5);
    const game = await ballsOfRound(pool, 'demo', 4);
    assertNoGaps(game);
    const { runs } = checkInnings(game.filter((ball) => ball.innings === 1));
    checkInnings(game.filter((ball) => ball.innings === 2), { target: runs + 1 });
  });

  it('announces nothing and moves nowhere if the transaction fails', async () => {
    await engine.setUp();
    const before = await match();
    // The same database, except that saving the transaction always fails.
    const failingPool = {
      async connect() {
        const client = await pool.connect();
        return {
          query: (sql, values) =>
            sql === 'COMMIT' ? Promise.reject(new Error('commit failed')) : client.query(sql, values),
          release: (err) => client.release(err),
        };
      },
    };
    const failing = createEngine({ pool: failingPool });
    const listener = mock.fn();
    failing.onBall(listener);
    await assert.rejects(failing.bowlNextBall(), /commit failed/);
    await assert.rejects(failing.bowlNextBall(), /commit failed/);
    assert.equal(listener.mock.callCount(), 0);
    assert.deepEqual(await match(), before);
    assert.equal((await ballsAfter(pool, 'demo', before.last_seq)).length, 0);
  });

  it('still returns the ball when a listener throws', async () => {
    await engine.setUp();
    engine.onBall(() => {
      throw new Error('listener broke');
    });
    const log = mock.method(console, 'error', () => {});
    const ball = await engine.bowlNextBall();
    log.mock.restore();
    assert.equal((await match()).last_seq, ball.seq);
  });

  it('keeps only the 20 newest finished games', async () => {
    await withTransaction(pool, async (db) => {
      const random = seededRandom(9);
      const lastSeq = await playHistory(db, { matchId: 'demo', games: 22, random });
      await db.query(`INSERT INTO matches VALUES ('demo', 23, 1, 0, $1)`, [lastSeq]);
      await startGame(db, 'demo', 23, ['Neon Otters', 'Copper Comets']);
      await db.query(`INSERT INTO prepared_innings VALUES ('demo', 1, 1, '[]')`);
    });
    await bowlUntil((m) => m.round === 24);

    const rounds = (await games()).map((g) => g.round);
    assert.deepEqual(rounds, Array.from({ length: 21 }, (_, i) => i + 4)); // 20 finished + live
    const oldestBall = await pool.query('SELECT min(round) AS round FROM balls');
    assert.equal(oldestBall.rows[0].round, 4);
    // The history games have no prepared rows, so only the one added above is old.
    const oldPrepared = await pool.query('SELECT 1 FROM prepared_innings WHERE round <= 3');
    assert.equal(oldPrepared.rowCount, 0);
  });
});
