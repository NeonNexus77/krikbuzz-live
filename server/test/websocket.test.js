import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it, mock } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { ballsAfter, ballsOfRound } from '../src/db/ballStore.js';
import { matchScorecard } from '../src/domain/scorecard.js';
import { assertSeqs, startLive, until } from './liveHelpers.js';

const currentRound = async (ctx) =>
  (await ctx.pool.query(`SELECT round FROM matches WHERE id = 'demo'`)).rows[0].round;

// What the score message should say, worked out from the database.
async function expectedScore(ctx, round, upTo = null) {
  const balls = await ballsOfRound(ctx.pool, 'demo', round, { upTo });
  const card = matchScorecard(balls);
  const now = card.innings.at(-1);
  const { battingTeam, runs, wickets, overs, runRate } = now;
  const { target, runsNeeded, result } = card;
  const innings = card.innings.length;
  const last = balls.at(-1);
  let next = last.over < 20 ? { innings, over: last.over + 1 } : null;
  if (innings === 1 && (target !== null || next === null)) next = { innings: 2, over: 1 };
  if (result) next = null;
  return { type: 'score', round, innings, battingTeam, runs, wickets, overs, runRate, target, runsNeeded, result, nextOver: next };
}

describe('websocket', () => {
  let ctx;
  before(async () => {
    ctx = await startLive();
    await ctx.bowl(10);
  });
  after(() => ctx?.close());

  it('replays the previous and current game for since=0 or no since, then goes live', async () => {
    const rest = (await ctx.app.request('GET', '/api/matches/demo/balls')).body.balls;
    for (const query of ['matchId=demo', 'matchId=demo&since=0']) {
      const client = await ctx.watch(query);
      await until(() => ctx.has(client, rest.at(-1).seq));
      assert.deepEqual(client.balls, rest);
      // One ball per message, then one score.
      assert.equal(client.messages.length, rest.length + 1);
      assert.deepEqual(client.messages.at(-1), await expectedScore(ctx, rest.at(-1).round));
      const next = await ctx.bowl(1);
      await until(() => ctx.has(client, next.seq));
      assert.deepEqual(client.messages.slice(-2), [
        next,
        await expectedScore(ctx, next.round),
      ]);
      rest.push(next);
      client.ws.close();
    }
  });

  it('replays from the middle of memory and from games only the database has', async () => {
    const last = ctx.recent.lastSeq();
    const middle = ctx.recent.firstSeq() + 100;
    for (const since of [middle, 1]) {
      assert.equal(ctx.recent.covers(since), since === middle);
      const client = await ctx.watch(`matchId=demo&since=${since}`);
      await until(() => ctx.has(client, last));
      assert.deepEqual(client.balls, await ballsAfter(ctx.pool, 'demo', since));
      client.ws.close();
    }
  });

  it('never skips or repeats a ball across several reconnects', async () => {
    const start = ctx.recent.lastSeq();
    const balls = [];
    let since = start;
    for (let i = 0; i < 6; i += 1) {
      const client = await ctx.watch(`matchId=demo&since=${since}`);
      const newest = await ctx.bowl(3);
      await until(() => ctx.has(client, newest.seq));
      client.ws.close();
      await ctx.bowl(2); // bowled while this fan is away
      balls.push(...client.balls);
      since = balls.at(-1).seq;
    }
    assertSeqs(balls, start + 1, start + 28);
  });

  it('has nothing to replay when since is ahead, then sends live balls', async () => {
    for (const since of [ctx.recent.lastSeq(), ctx.recent.lastSeq() + 1_000_000]) {
      const client = await ctx.watch(`matchId=demo&since=${since}`);
      await until(() => client.messages.length === 1);
      assert.equal(client.messages[0].type, 'score');
      const ball = await ctx.bowl(1);
      await until(() => ctx.has(client, ball.seq));
      assert.deepEqual(client.balls, [ball]);
      client.ws.close();
    }
  });

  it('sends a score without seq that matches the scorecard after every ball', async () => {
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    const last = await ctx.bowl(15);
    await until(() => ctx.has(client, last.seq));
    const scores = client.messages.slice(1); // the first is from after the replay
    assert.equal(scores.length, 30);
    for (let i = 0; i < 30; i += 2) {
      const [ball, score] = [scores[i], scores[i + 1]];
      assert.equal('seq' in score, false);
      assert.deepEqual(score, await expectedScore(ctx, ball.round, ball.seq));
    }
    client.ws.close();
  });

  it('replays a finished match and then stays open quietly', async () => {
    const rest = (await ctx.app.request('GET', '/api/matches/demo-2/balls')).body.balls;
    const client = await ctx.watch('matchId=demo-2');
    const later = await ctx.watch(`matchId=demo-2&since=${rest[5].seq}`);
    await until(() => ctx.has(client, rest.at(-1).seq));
    assert.deepEqual(client.balls, rest);
    assert.deepEqual(client.messages.at(-1), await expectedScore(ctx, 2));
    await until(() => ctx.has(later, rest.at(-1).seq));
    assert.deepEqual(later.balls, rest.slice(6));
    await ctx.bowl(2);
    await sleep(100);
    assert.equal(client.messages.length, rest.length + 1);
    assert.equal(client.ws.readyState, WebSocket.OPEN);
  });

  it('ignores messages but closes a client that sends a large one', async () => {
    const client = await ctx.watch();
    client.ws.send('hello');
    const ball = await ctx.bowl(1);
    await until(() => ctx.has(client, ball.seq));
    client.ws.send('x'.repeat(2000));
    await until(() => client.closeCode !== null);
    assert.equal(client.closeCode, 1009);
  });

  it('refuses bad requests before accepting the connection', async () => {
    const status = async (path) => {
      const ws = new WebSocket(ctx.wsUrl('').replace('/ws?', path));
      ws.on('error', () => {});
      const [, response] = await once(ws, 'unexpected-response');
      ws.terminate();
      return response.statusCode;
    };
    for (const since of ['-1', 'abc', '1.5', '', '1e3', '9007199254740992', '1&since=2']) {
      assert.equal(await status(`/ws?matchId=demo&since=${since}`), 400, since);
    }
    const current = await currentRound(ctx);
    for (const id of ['', 'other', 'demo-0', 'demo-01', 'demo-99', `demo-${current}`]) {
      assert.equal(await status(`/ws?matchId=${id}`), 404, id);
    }
    for (const path of ['/', '/ws/', '/other?matchId=demo', '/api/matches']) {
      assert.equal(await status(path), 404, path);
    }
  });

  it('never sends a ball that has not been bowled', async () => {
    const client = await ctx.watch();
    const { rows } = await ctx.pool.query(`SELECT last_seq FROM matches WHERE id = 'demo'`);
    await until(() => ctx.has(client, rows[0].last_seq));
    await sleep(100);
    assert.equal(client.balls.at(-1).seq, rows[0].last_seq);
    assert.ok(client.messages.every((m) => m.type === 'ball' || m.type === 'score'));
    assert.doesNotMatch(JSON.stringify(client.messages), /prepared|position/);
    client.ws.close();
  });
});

describe('websocket under pressure', () => {
  let ctx;
  after(() => ctx?.close());

  it('keeps the order when memory drops old balls in the middle of a slow replay', async () => {
    ctx = await startLive({ pageSize: 50 });
    // Holds back the second page until a whole game has been bowled.
    const realQuery = ctx.pool.query.bind(ctx.pool);
    let pages = 0;
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const query = mock.method(ctx.pool, 'query', async (sql, values) => {
      if (sql.includes('LIMIT $4') && values[3] === 50) {
        pages += 1;
        if (pages === 2) await gate;
      }
      return realQuery(sql, values);
    });

    const round = await currentRound(ctx);
    const client = await ctx.watch('matchId=demo&since=1');
    await until(() => pages === 2);
    const firstBefore = ctx.recent.firstSeq();
    while ((await currentRound(ctx)) === round) await ctx.bowl(1);
    assert.ok(ctx.recent.firstSeq() > firstBefore, 'memory dropped the older game');
    assert.equal(client.balls.at(-1).seq, 51, 'the replay is still at its first page');

    release();
    const last = await ctx.bowl(30); // bowled quickly while the replay goes on
    await until(() => ctx.has(client, last.seq));
    assertSeqs(client.balls, 2, last.seq);
    assert.ok(pages > 3, 'read the dropped balls from the database');
    query.mock.restore();
  });

  it('stops replaying for a client that vanishes half way through', async () => {
    const query = mock.method(ctx.pool, 'query');
    const pages = () => query.mock.calls.filter((c) => c.arguments[0].includes('LIMIT $4')).length;
    const before = ctx.live.size();
    const client = await ctx.watch('matchId=demo&since=1');
    client.ws.terminate();
    await until(() => ctx.live.size() === before);
    const read = pages();
    await sleep(100);
    assert.equal(pages(), read, 'no more pages are read');
    query.mock.restore();
    const ball = await ctx.bowl(1); // the server is fine
    const other = await ctx.watch(`matchId=demo&since=${ball.seq - 1}`);
    await until(() => ctx.has(other, ball.seq));
  });

  it('keeps the order for many clients joining while balls are bowled', async () => {
    const start = ctx.recent.lastSeq();
    let bowling = true;
    const loop = (async () => {
      while (bowling) await ctx.bowl(1);
    })();
    const clients = [];
    for (let i = 0; i < 20; i += 1) {
      clients.push(await ctx.watch(`matchId=demo&since=${start - i * 40}`));
      await sleep(5);
    }
    bowling = false;
    await loop;
    const last = ctx.recent.lastSeq();
    for (const [i, client] of clients.entries()) {
      await until(() => ctx.has(client, last));
      assertSeqs(client.balls, start - i * 40 + 1, last);
    }
  });
});

describe('websocket connections', () => {
  let ctx;
  after(() => ctx?.close());

  it('drops a client that reads too slowly, while others get every ball', async () => {
    let announce;
    ctx = await startLive({ recentEngine: { onBall: (listener) => (announce = listener) } });
    const fast = await ctx.watch();
    const slow = await ctx.watch();
    slow.ws.pause();
    const [sample] = ctx.recent.after(ctx.recent.lastSeq() - 1);
    const start = ctx.recent.lastSeq();
    // Very large balls, so the slow client's backlog passes 1 MB quickly.
    let sent = 0;
    while (ctx.live.size() === 2) {
      assert.ok(sent < 500, 'the slow client was never dropped');
      sent += 1;
      announce({ ...sample, seq: start + sent, commentary: 'x'.repeat(100_000) });
      await until(() => fast.balls.at(-1)?.seq === start + sent);
    }
    announce({ ...sample, seq: start + sent + 1 });
    await until(() => fast.balls.at(-1).seq === start + sent + 1);
    assert.equal(ctx.live.size(), 1);
    assertSeqs(fast.balls.filter((b) => b.seq > start), start + 1, start + sent + 1);
    await ctx.close();
    ctx = null;
  });

  it('removes a client that does not answer a ping', async () => {
    ctx = await startLive({ pingMs: 50 });
    const alive = await ctx.watch();
    const dead = await ctx.watch('matchId=demo', { autoPong: false });
    await until(() => dead.closeCode !== null);
    assert.equal(dead.closeCode, 1006); // cut off without a goodbye
    await sleep(200);
    assert.equal(alive.ws.readyState, WebSocket.OPEN);
    assert.equal(ctx.live.size(), 1);
    await ctx.close();
    ctx = null;
  });

  it('answers 503 over the connection limit, and accepts again later', async () => {
    ctx = await startLive({ maxConnections: 2 });
    // Sent all at once: connections still being checked count too.
    const tries = await Promise.allSettled([1, 2, 3, 4].map(() => ctx.watch('matchId=demo-1')));
    const accepted = tries.filter((t) => t.status === 'fulfilled').map((t) => t.value);
    assert.equal(accepted.length, 2);
    for (const t of tries.filter((x) => x.status === 'rejected')) assert.match(t.reason.message, /503/);
    accepted[0].ws.close();
    await until(() => ctx.live.size() === 1);
    await ctx.watch();
    await ctx.close();
    ctx = null;
  });
});
