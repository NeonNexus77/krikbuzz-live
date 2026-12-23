import assert from 'node:assert/strict';
import { after, afterEach, describe, it, mock } from 'node:test';
import { ballsAfter, ballsOfRound } from '../src/db/ballStore.js';
import { createPool } from '../src/db/pool.js';
import { withTransaction } from '../src/db/transaction.js';
import { inningsScorecard, matchScorecard, shortScores } from '../src/domain/scorecard.js';
import { createEngine } from '../src/sim/engine.js';
import { assertSeqs, startLive, until } from './liveHelpers.js';

describe('recent balls in memory', () => {
  let ctx;
  let otherPool;
  afterEach(async () => {
    await ctx?.close();
    await otherPool?.end();
    ctx = otherPool = null;
  });
  after(() => mock.restoreAll());

  // Another server: its balls are saved, but our engine never hears them.
  function otherServer() {
    otherPool = createPool({ databaseUrl: process.env.TEST_DATABASE_URL, databaseSsl: false });
    return createEngine({ pool: otherPool });
  }

  it('gets a ball bowled by another process to clients within 1 second', async () => {
    ctx = await startLive();
    const other = otherServer();
    const client = await ctx.watch();
    const ball = await other.bowlNextBall();
    const started = Date.now();
    await until(() => ctx.has(client, ball.seq));
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
    assert.deepEqual(client.balls.at(-1), ball);
  });

  it('fills a gap in order before announcing the new ball', async () => {
    ctx = await startLive({ pollMs: 60_000 }); // only the fast path can help
    const other = otherServer();
    const client = await ctx.watch();
    const start = ctx.recent.lastSeq();
    for (let i = 0; i < 3; i += 1) await other.bowlNextBall();
    const own = await ctx.engine.bowlNextBall();
    assert.equal(own.seq, start + 4);
    await until(() => ctx.has(client, own.seq));
    assertSeqs(client.balls.filter((b) => b.seq > start), start + 1, own.seq);
  });

  it('finds a ball whose commit reply was lost, and retries after an error', async () => {
    ctx = await startLive({ pollMs: 50 });
    const log = mock.method(console, 'error', () => {});
    const lostReply = createEngine({
      pool: {
        async connect() {
          const client = await ctx.pool.connect();
          return {
            async query(sql, values) {
              const result = await client.query(sql, values);
              if (sql === 'COMMIT') throw new Error('connection lost');
              return result;
            },
            release: (err) => client.release(err),
          };
        },
      },
    });
    // The first check of the database fails too.
    const query = mock.method(ctx.pool, 'query');
    query.mock.mockImplementationOnce(async () => {
      throw new Error('database is down');
    });
    const start = ctx.recent.lastSeq();
    await assert.rejects(lostReply.bowlNextBall(), /connection lost/);
    await until(() => ctx.recent.lastSeq() === start + 1);
    query.mock.restore();
    log.mock.restore();
    assert.ok(log.mock.callCount() >= 1);
  });

  it('starts again and reconnects clients if the missing balls no longer exist', async () => {
    ctx = await startLive({ pollMs: 50 });
    const client = await ctx.watch();
    const last = ctx.recent.lastSeq();
    // In one step: a ball two places ahead, as if the one between was deleted.
    await withTransaction(ctx.pool, async (db) => {
      await db.query(
        `INSERT INTO balls
         SELECT (jsonb_populate_record(b, jsonb_build_object('seq', $1::int + 2))).*
         FROM balls b WHERE seq = $1`,
        [last],
      );
      await db.query('UPDATE matches SET last_seq = $1::int + 2', [last]);
    });
    await until(() => client.closeCode !== null);
    assert.equal(client.closeCode, 1012);
    assert.equal(ctx.recent.lastSeq(), last + 2);
  });

  it('answers REST like the database, also when a game ends and the next starts', async () => {
    ctx = await startLive();
    const get = async (path) => (await ctx.app.request('GET', path)).body;
    const round = async () =>
      (await ctx.pool.query(`SELECT round, last_seq FROM matches WHERE id = 'demo'`)).rows[0];

    async function compare() {
      const { round: now, last_seq: lastSeq } = await round();
      const current = await ballsOfRound(ctx.pool, 'demo', now);
      const previous = await ballsOfRound(ctx.pool, 'demo', now - 1);
      const both = [...previous, ...current];
      for (const since of [0, 1, both[0].seq - 2, both[0].seq - 1, both[20].seq, lastSeq, lastSeq + 9]) {
        const expected = since === 0 ? both : await ballsAfter(ctx.pool, 'demo', since);
        const { balls } = await get(`/api/matches/demo/balls?since=${since}`);
        assert.deepEqual(balls, expected, `since=${since}`);
      }
      const { match } = await get('/api/matches/demo');
      const card = matchScorecard(current);
      assert.equal(match.lastSeq, lastSeq);
      assert.equal(match.round, now);
      assert.deepEqual(match.innings, card.innings);
      assert.equal(match.target, card.target);

      const { rows } = await ctx.pool.query(
        'SELECT round, scores, result FROM games ORDER BY round DESC',
      );
      const { matches } = await get('/api/matches');
      assert.deepEqual(
        matches.map((m) => [m.round, m.scores, m.result]),
        rows.map((g) => [g.round, g.scores ?? shortScores(card), g.result]),
      );
    }

    await ctx.bowl(8);
    await compare();
    const first = (await round()).round;
    while ((await round()).round === first) await ctx.bowl(1);
    await compare(); // the next game has no ball yet
    await ctx.bowl(1);
    await compare();
    const { match } = await get('/api/matches/demo');
    const balls = await ballsOfRound(ctx.pool, 'demo', first + 1);
    assert.deepEqual(match.innings, [inningsScorecard(balls)]);
  });

  it('does not ask the database for balls it already has', async () => {
    ctx = await startLive();
    await ctx.app.request('GET', '/api/matches'); // loads the games table once
    const query = mock.method(ctx.pool, 'query');
    for (const path of ['/api/matches', '/api/matches/demo', '/api/matches/demo/balls']) {
      await ctx.app.request('GET', path);
    }
    const sent = query.mock.calls.map((call) => call.arguments[0]);
    query.mock.restore();
    // Only the small poll of last_seq may happen.
    assert.ok(sent.every((sql) => sql.startsWith('SELECT last_seq')), sent.join('\n'));
  });
});
