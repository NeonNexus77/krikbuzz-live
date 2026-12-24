import assert from 'node:assert/strict';
import { after, afterEach, describe, it, mock } from 'node:test';
import { createPool } from '../src/db/pool.js';
import { createLeaderboard } from '../src/live/leaderboardCache.js';
import { createPredictionUpdates } from '../src/live/predictionUpdates.js';
import { createEngine } from '../src/sim/engine.js';
import { startLive, until } from './liveHelpers.js';
import { scriptGame } from './scripted.js';

describe('live prediction messages', () => {
  let ctx;
  let updates;
  let otherPool;
  let round;

  // Wired up as in index.js: the updates listen after the live server.
  async function start({ withUpdates = true } = {}) {
    ctx = await startLive({ pollMs: 50 });
    round = await scriptGame(ctx.pool);
    const { pool, recent, live } = ctx;
    const leaderboard = createLeaderboard({ pool, recent });
    if (withUpdates) updates = createPredictionUpdates({ pool, recent, live, leaderboard });
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, name)
       VALUES ('a@example.com', 'x', 'Ann'), ('b@example.com', 'x', 'Bob') RETURNING id`,
    );
    const insert = `INSERT INTO predictions
      (user_id, match_id, round, innings, over_number, bucket) VALUES ($1, 'demo', $2, 1, 1, $3)`;
    await pool.query(insert, [rows[0].id, round, '6-10']);
    await pool.query(insert, [rows[1].id, round, '11+']);
    return rows.map((row) => row.id);
  }
  afterEach(async () => {
    await updates?.settled();
    await ctx?.close();
    await otherPool?.end();
    ctx = updates = otherPool = null;
  });
  after(() => mock.restoreAll());

  const count = (client, type) => client.messages.filter((m) => m.type === type).length;
  const extras = (client) =>
    client.messages.filter((m) => !['ball', 'score'].includes(m.type));
  const types = (messages) => messages.map((m) => m.type);

  it('shows totals at the first ball, then the result and leaderboard', async () => {
    const [ann, bob] = await start();
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    const finished = await ctx.watch('matchId=demo-1');
    await until(() => count(client, 'score') === 1);
    for (const path of ['/api/matches/demo', '/api/matches/demo/leaderboard']) {
      assert.doesNotMatch((await ctx.app.request('GET', path)).text, /totals|6-10|11\+/);
    }
    assert.deepEqual(extras(client), []);

    await ctx.bowl(1);
    await until(() => count(client, 'predictions') === 1);
    assert.deepEqual(types(client.messages.slice(1)), ['ball', 'score', 'predictions']);
    assert.deepEqual(client.messages.at(-1), {
      type: 'predictions',
      round,
      innings: 1,
      over: 1,
      totals: { '0-5': 0, '6-10': 1, '11+': 1 },
    });

    await ctx.bowl(6);
    await until(() => count(client, 'leaderboard') === 1);
    assert.deepEqual(types(client.messages.slice(-4)), [
      'ball',
      'score',
      'over_result',
      'leaderboard',
    ]);
    const [result, board] = client.messages.slice(-2);
    assert.deepEqual(result, {
      type: 'over_result',
      round,
      innings: 1,
      over: 1,
      runs: 6,
      bucket: '6-10',
    });
    assert.deepEqual(board.leaderboard.map((r) => [r.userId, r.rank, r.points]), [
      [ann, 1, 10],
      [bob, 2, 3],
    ]);
    assert.doesNotMatch(JSON.stringify(board), /@/);

    // Nobody picked over 2: totals and result, but no new leaderboard.
    await ctx.bowl(6);
    await until(() => count(client, 'over_result') === 2);
    await updates.settled();
    await ctx.bowl(1); // once this arrives, everything before it has too
    await until(() => count(client, 'predictions') === 3);
    assert.equal(count(client, 'leaderboard'), 1);
    for (const message of extras(client)) assert.equal('seq' in message, false);
    assert.equal(count(finished, 'predictions') + count(finished, 'over_result'), 0);
  });

  it('sends a result when an innings ends mid-over, and nextOver with each score', async () => {
    await start();
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    await ctx.bowl(24);
    await until(() => count(client, 'over_result') === 4);
    const last = client.messages.filter((m) => m.type === 'over_result').at(-1);
    assert.deepEqual([last.over, last.runs, last.bucket], [4, 1, '0-5']);
    const scores = () => client.messages.filter((m) => m.type === 'score');
    assert.deepEqual(scores()[1].nextOver, { innings: 1, over: 2 });
    assert.deepEqual(scores().at(-1).nextOver, { innings: 2, over: 1 });
    await ctx.bowl(8);
    await until(() => count(client, 'over_result') === 6);
    assert.equal(scores().at(-1).nextOver, null);
  });

  // What a fan who connects now is sent, up to the first message after joining.
  async function joinNow() {
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq() - 1}`);
    ctx.live.broadcast({ type: 'marker' });
    await until(() => count(client, 'marker') === 1);
    return client.messages.slice(0, -1);
  }
  const totalsIn = (messages) => messages.filter((m) => m.type === 'predictions');

  it('tells a fan who connects mid-over its totals, after the replay and score', async () => {
    await start();
    // Over 1 has not started: its picks are still secret.
    assert.deepEqual(totalsIn(await joinNow()), []);
    await ctx.bowl(3);
    await updates.settled();
    const messages = await joinNow();
    assert.deepEqual(types(messages), ['ball', 'score', 'predictions']);
    assert.deepEqual(messages.at(-1), {
      type: 'predictions',
      round,
      innings: 1,
      over: 1,
      totals: { '0-5': 0, '6-10': 1, '11+': 1 },
    });
    // A finished game gets none.
    const finished = await ctx.watch('matchId=demo-1');
    await until(() => count(finished, 'score') === 1);
    assert.deepEqual(totalsIn(finished.messages), []);
    await ctx.bowl(4); // the over ends
    await updates.settled();
    assert.deepEqual(totalsIn(await joinNow()), []);
    // The next over: only its own totals, from its first ball.
    await ctx.bowl(1);
    await updates.settled();
    const next = totalsIn(await joinNow());
    assert.deepEqual(next.map((m) => [m.over, m.totals['6-10']]), [[2, 0]]);
  });

  it('loads the totals of an over that had begun before the server started', async () => {
    await start({ withUpdates: false });
    await ctx.bowl(2);
    const { pool, recent, live } = ctx;
    const leaderboard = createLeaderboard({ pool, recent });
    updates = createPredictionUpdates({ pool, recent, live, leaderboard });
    await updates.settled();
    const [message] = totalsIn(await joinNow());
    assert.deepEqual([message.over, message.totals['11+']], [1, 1]);
  });

  it('loads nothing when the server starts between overs', async () => {
    await start({ withUpdates: false });
    await ctx.bowl(7); // exactly over 1
    const { pool, recent, live } = ctx;
    const query = mock.method(pool, 'query');
    const leaderboard = createLeaderboard({ pool, recent });
    updates = createPredictionUpdates({ pool, recent, live, leaderboard });
    await updates.settled();
    assert.equal(query.mock.calls.filter((c) => /FROM predictions/.test(c.arguments[0])).length, 0);
    query.mock.restore();
    assert.deepEqual(totalsIn(await joinNow()), []);
  });

  it('never sends totals of an over that ended while the database was slow', async () => {
    await start();
    const real = ctx.pool.query.bind(ctx.pool);
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const query = mock.method(ctx.pool, 'query', async (sql, values) => {
      if (/FROM predictions/.test(sql)) await gate;
      return real(sql, values);
    });
    await ctx.bowl(7);
    release();
    await updates.settled();
    query.mock.restore();
    assert.deepEqual(totalsIn(await joinNow()), []);
  });

  it('also sends them when another server bowls', async () => {
    await start();
    otherPool = createPool({ databaseUrl: process.env.TEST_DATABASE_URL, databaseSsl: false });
    const other = createEngine({ pool: otherPool });
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    for (let i = 0; i < 7; i += 1) await other.bowlNextBall();
    await until(() => count(client, 'leaderboard') === 1);
    assert.deepEqual(types(extras(client)), ['predictions', 'over_result', 'leaderboard']);
  });

  it('still delivers balls when the prediction queries hang or fail', async () => {
    await start();
    const real = ctx.pool.query.bind(ctx.pool);
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const query = mock.method(ctx.pool, 'query', async (sql, values) => {
      if (/FROM predictions/.test(sql)) {
        await gate;
        throw new Error('database is down');
      }
      return real(sql, values);
    });
    const log = mock.method(console, 'error', () => {});
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    const newest = await ctx.bowl(7);
    await until(() => client.balls.at(-1)?.seq === newest.seq);
    assert.deepEqual(extras(client), []);
    release();
    await until(() => count(client, 'over_result') === 1);
    await updates.settled();
    assert.deepEqual(types(extras(client)), ['over_result']);
    assert.ok(log.mock.callCount() >= 2);
    query.mock.restore();
    log.mock.restore();
  });
});
