import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { after, before, describe, it, mock } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { ballsAfter } from '../src/db/ballStore.js';
import { createReplayQueue, MAX_DATABASE_REPLAYS } from '../src/ws/replayQueue.js';
import { assertSeqs, startLive, until } from './liveHelpers.js';

// Holds every replay page read until "open" is called, so the slots stay busy.
function holdPageReads(pool, pageSize) {
  const realQuery = pool.query.bind(pool);
  const held = { reads: 0 };
  const gate = new Promise((resolve) => (held.open = resolve));
  const query = mock.method(pool, 'query', async (sql, values) => {
    if (sql.includes('LIMIT $4') && values[3] === pageSize) {
      held.reads += 1;
      await gate;
    }
    return realQuery(sql, values);
  });
  held.restore = () => query.mock.restore();
  return held;
}

describe('replay queue', () => {
  // All the queue needs of a socket. 1 means open, 3 means closed.
  const socket = () => Object.assign(new EventEmitter(), { readyState: 1 });

  it('takes turns in order, and lets a client that leaves go at once', async () => {
    const withSlot = createReplayQueue(1);
    const started = [];
    const holder = new EventEmitter();
    const first = withSlot(socket(), () => once(holder, 'done'));
    const sockets = [socket(), socket(), socket()];
    const rest = sockets.map((ws, i) => withSlot(ws, async () => started.push(i)));

    sockets[1].readyState = 3;
    sockets[1].emit('close');
    await rest[1]; // resolves although the only slot is still taken
    assert.deepEqual(started, []);

    holder.emit('done');
    await Promise.all([first, ...rest]);
    assert.deepEqual(started, [0, 2]);
  });
});

describe('limit on database replays', () => {
  let ctx;
  let last;
  const old = 'matchId=demo&since=1'; // older than memory: needs the database

  before(async () => {
    ctx = await startLive({ pageSize: 97 });
    last = ctx.recent.lastSeq();
  });
  after(() => ctx?.close());

  async function assertComplete(client) {
    await until(() => ctx.has(client, last));
    assert.deepEqual(client.balls, await ballsAfter(ctx.pool, 'demo', 1, { upTo: last }));
  }

  it('lets only a few read at once, and serves memory clients without waiting', async () => {
    const held = holdPageReads(ctx.pool, 97);
    const waiting = [];
    for (let i = 0; i < MAX_DATABASE_REPLAYS * 3; i += 1) waiting.push(await ctx.watch(old));
    await sleep(100);
    assert.equal(held.reads, MAX_DATABASE_REPLAYS);

    const covered = await ctx.watch(`matchId=demo&since=${last - 5}`);
    const fresh = await ctx.watch();
    await until(() => ctx.has(covered, last) && ctx.has(fresh, last));
    assert.ok(waiting.every((client) => client.messages.length === 0));

    held.open();
    for (const client of waiting) await assertComplete(client);
    held.restore();
  });

  it('gives up the place of a client that leaves while waiting', async () => {
    const held = holdPageReads(ctx.pool, 97);
    const clients = [];
    for (let i = 0; i < MAX_DATABASE_REPLAYS + 3; i += 1) clients.push(await ctx.watch(old));
    await until(() => held.reads === MAX_DATABASE_REPLAYS);
    const size = ctx.live.size();
    const gone = clients.splice(MAX_DATABASE_REPLAYS, 2); // the first two waiting
    for (const client of gone) client.ws.terminate();
    await until(() => ctx.live.size() === size - 2);

    held.open();
    for (const client of clients) await assertComplete(client);
    // Pages are read only up to where memory begins, and none for those who left.
    const pages = Math.ceil((ctx.recent.firstSeq() - 2) / 97);
    assert.equal(held.reads, clients.length * pages);
    held.restore();
  });

  it('puts finished matches in the same queue', async () => {
    const held = holdPageReads(ctx.pool, 97);
    const slow = [];
    for (let i = 0; i < MAX_DATABASE_REPLAYS; i += 1) slow.push(await ctx.watch(old));
    await until(() => held.reads === MAX_DATABASE_REPLAYS);
    const finished = await ctx.watch('matchId=demo-2');
    await sleep(100);
    assert.equal(finished.messages.length, 0);
    held.open();
    await until(() => finished.messages.at(-1)?.type === 'score');
    held.restore();
  });

  it('frees the slots after a database error', async () => {
    const log = mock.method(console, 'error', () => {});
    const realQuery = ctx.pool.query.bind(ctx.pool);
    const query = mock.method(ctx.pool, 'query', async (sql, values) => {
      if (sql.includes('LIMIT $4') && values[3] === 97) throw new Error('database is down');
      return realQuery(sql, values);
    });
    for (let i = 0; i < MAX_DATABASE_REPLAYS * 2; i += 1) {
      const client = await ctx.watch(old);
      await until(() => client.closeCode !== null);
    }
    query.mock.restore();
    log.mock.restore();
    await assertComplete(await ctx.watch(old));
  });
});

describe('a client that stops reading during a replay', () => {
  let ctx;
  after(() => ctx?.close());

  it('is cut off, and its slot goes to the next client', async () => {
    // A high buffer limit, so only the page time limit can cut it off.
    ctx = await startLive({ pageSize: 100, pageTimeoutMs: 1500, maxBuffered: 1e9 });
    // Huge balls, so a page cannot hide in the operating system's buffers.
    await ctx.pool.query(`UPDATE balls SET commentary = repeat('x', 200000) WHERE seq <= 101`);
    const stuck = [];
    for (let i = 0; i < MAX_DATABASE_REPLAYS; i += 1) {
      const client = await ctx.watch('matchId=demo&since=1');
      client.ws.pause();
      stuck.push(client);
    }
    const next = await ctx.watch('matchId=demo&since=1');
    const last = ctx.recent.lastSeq();
    await sleep(500);
    assert.equal(next.messages.length, 0, 'all slots are taken');
    await until(() => ctx.has(next, last));
    assertSeqs(next.balls, 2, last);
    await until(() => ctx.live.size() === 1);
  });
});
