import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';
import { createToken } from '../src/auth/token.js';
import { inningsScorecard } from '../src/domain/scorecard.js';
import { createEngine } from '../src/sim/engine.js';
import { JWT_SECRET, startTestApp } from './helpers.js';
import { seededRandom } from './seeded.js';

describe('matches API', () => {
  let app;
  let admin;
  let fan;

  const get = (path) => app.request('GET', path);
  const simulate = (id, headers, body) => app.post(`/api/matches/${id}/simulate`, body, headers);
  const lastSeq = async () =>
    (await app.pool.query(`SELECT last_seq FROM matches WHERE id = 'demo'`)).rows[0].last_seq;

  before(async () => {
    app = await startTestApp();
    await createEngine({ pool: app.pool, random: seededRandom(11) }).setUp();
    await app.recent.start();
    const insert = `INSERT INTO users (email, password_hash, name, role)
                    VALUES ($1, 'x', 'x', $2) RETURNING id`;
    const bearer = async (email, role) => {
      const { rows } = await app.pool.query(insert, [email, role]);
      return { authorization: `Bearer ${createToken(rows[0].id, JWT_SECRET)}` };
    };
    admin = await bearer('admin@example.com', 'admin');
    fan = await bearer('fan@example.com', 'fan');
    for (let i = 0; i < 8; i += 1) await simulate('demo', admin);
  });
  after(() => app?.close());

  it('lists the live demo first, then finished games newest first', async () => {
    const { status, body } = await get('/api/matches');
    assert.equal(status, 200);
    assert.deepEqual(body.matches.map((m) => m.id), ['demo', 'demo-3', 'demo-2', 'demo-1']);
    assert.ok(body.matches.every((m) => m.simulated === true && m.teams.length === 2));
    const [live, finished] = body.matches;
    assert.equal(live.status, 'live');
    assert.equal(live.scores.length, 1);
    assert.equal(finished.status, 'finished');
    assert.equal(finished.scores.length, 2);
    assert.match(finished.result, /won by|tied/);
  });

  it('gives a scorecard calculated from the stored balls', async () => {
    const demo = (await get('/api/matches/demo')).body.match;
    assert.equal(demo.lastSeq, await lastSeq());
    const current = (await get('/api/matches/demo/balls')).body.balls.filter((b) => b.round === 4);
    assert.deepEqual(demo.innings, [inningsScorecard(current)]);
    assert.equal(demo.firstSeq, current[0].seq);

    const old = (await get('/api/matches/demo-2')).body.match;
    assert.equal(old.status, 'finished');
    assert.equal(old.innings.length, 2);
    assert.equal(old.target, old.innings[0].runs + 1);
    assert.equal(old.lastSeq, undefined);
    assert.match(old.result, /won by|tied/);
  });

  it('gives a new fan only the previous and current game', async () => {
    for (const path of ['/api/matches/demo/balls', '/api/matches/demo/balls?since=0']) {
      const { balls } = (await get(path)).body;
      assert.deepEqual([...new Set(balls.map((b) => b.round))], [3, 4]);
      assert.equal(balls.at(-1).seq, await lastSeq());
      balls.forEach((ball, i) => assert.equal(ball.seq, balls[0].seq + i));
    }
  });

  it('gives a returning fan every ball after since, across games', async () => {
    const { balls } = (await get('/api/matches/demo/balls?since=5')).body;
    assert.equal(balls[0].seq, 6);
    assert.equal(balls.length, (await lastSeq()) - 5);
    assert.deepEqual([...new Set(balls.map((b) => b.round))], [1, 2, 3, 4]);
    const none = await get(`/api/matches/demo/balls?since=${Number.MAX_SAFE_INTEGER}`);
    assert.deepEqual(none.body, { balls: [] });
  });

  it('gives the balls of a finished game after since', async () => {
    const all = (await get('/api/matches/demo-2/balls')).body.balls;
    assert.ok(all.every((b) => b.round === 2));
    const later = (await get(`/api/matches/demo-2/balls?since=${all[9].seq}`)).body.balls;
    assert.deepEqual(later, all.slice(10));
  });

  it('answers 400 for a bad since', async () => {
    const bad = ['-1', 'abc', '1.5', '', '1e3', '0x10', '9007199254740992', '1&since=2'];
    for (const since of bad) {
      const res = await get(`/api/matches/demo/balls?since=${since}`);
      assert.equal(res.status, 400, since);
    }
  });

  it('answers 404 for a match that does not exist', async () => {
    // demo-4 is the game being played: it has no finished match yet.
    for (const id of ['demo-4', 'demo-99', 'demo-0', 'demo-01', 'demo-99999999999', 'other']) {
      assert.equal((await get(`/api/matches/${id}`)).status, 404, id);
      assert.equal((await get(`/api/matches/${id}/balls`)).status, 404, id);
      assert.equal((await simulate(id, admin)).status, 404, id);
    }
  });

  it('says where a game with no ball yet will begin', async () => {
    const { recent } = app;
    const only = mock.method(recent, 'ballsOfRound', () => []);
    const demo = (await get('/api/matches/demo')).body.match;
    only.mock.restore();
    assert.equal(demo.round, 4);
    assert.equal(demo.firstSeq, demo.lastSeq + 1);
  });

  it('lets only an admin simulate', async () => {
    const before = await lastSeq();
    assert.equal((await simulate('demo')).status, 401);
    assert.equal((await simulate('demo', fan)).status, 403);
    assert.equal((await simulate('demo-1', fan)).status, 403);
    assert.equal(await lastSeq(), before);
    assert.equal((await simulate('demo-1', admin)).status, 409);
  });

  it('bowls one ball at once and returns the same object as the feed, ignoring the body', async () => {
    const before = await lastSeq();
    const res = await simulate('demo', admin, { seq: 1, runs: 99 });
    assert.equal(res.status, 200);
    assert.equal(res.body.ball.type, 'ball');
    assert.equal(res.body.ball.seq, before + 1);
    assert.equal(typeof res.body.ball.commentary, 'string'); // saved with the ball
    assert.equal(res.body.ball.commentaryBy, 'ready-made'); // there is no AI here
    const { balls } = (await get(`/api/matches/demo/balls?since=${before}`)).body;
    assert.deepEqual(balls, [res.body.ball]);
  });

  it('never shows a ball that has not been bowled', async () => {
    const seq = await lastSeq();
    const { rows } = await app.pool.query(
      `SELECT jsonb_array_length(balls) AS length FROM prepared_innings WHERE round = 4 AND innings = 1`,
    );
    assert.ok(rows[0].length > 20, 'there are upcoming balls to hide');

    const balls = (await get('/api/matches/demo/balls?since=1')).body.balls;
    assert.equal(balls.at(-1).seq, seq);
    const demo = (await get('/api/matches/demo')).body.match;
    const bowled = balls.filter((b) => b.round === 4);
    assert.equal(demo.innings.length, 1);
    assert.deepEqual(demo.innings[0], inningsScorecard(bowled));
    const listed = (await get('/api/matches')).body.matches[0];
    assert.equal(listed.scores[0].runs, demo.innings[0].runs);
    for (const path of ['/api/matches', '/api/matches/demo']) {
      assert.doesNotMatch((await get(path)).text, /prepared|position/);
    }
  });
});
