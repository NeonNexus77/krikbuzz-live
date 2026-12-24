import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { createChatRoom } from '../src/chat/chatRoom.js';
import { createRecentBalls } from '../src/live/recentBalls.js';
import { createEngine } from '../src/sim/engine.js';
import { createLiveServer } from '../src/ws/liveServer.js';
import { JWT_SECRET, listen, openTestDatabase } from './helpers.js';
import { seededRandom } from './seeded.js';

// Waits until "done" is true, but not for ever.
export async function until(done, ms = 10_000) {
  const limit = Date.now() + ms;
  while (!(await done())) {
    assert.ok(Date.now() < limit, 'timed out');
    await sleep(5);
  }
}

// The app, the memory and the WebSocket on a fresh test database.
// "recentEngine" lets a test announce balls of its own. "appOptions" replaces
// parts of the app, such as the AI.
export async function startLive({ recentEngine, pollMs = 200, appOptions, ...options } = {}) {
  const pool = await openTestDatabase();
  const engine = createEngine({ pool, random: seededRandom(21) });
  await engine.setUp();
  const recent = createRecentBalls({ pool, engine: recentEngine ?? engine, pollMs });
  await recent.start();
  const config = { jwtSecret: JWT_SECRET, trustProxy: 0 };
  const chat = createChatRoom({ pool });
  const app = await listen(createApp({ config, pool, engine, recent, chat, ...appOptions }));
  const live = createLiveServer({ pool, recent, ...options });
  chat.onMessage((message) => live.broadcast({ type: 'chat', message })); // as in index.js
  live.attach(app.server);
  const watchers = [];

  const wsUrl = (query) => `${app.baseUrl.replace('http', 'ws')}/ws?${query}`;

  return {
    pool,
    engine,
    recent,
    app,
    live,
    wsUrl,
    // A client that keeps every message it gets.
    async watch(query = 'matchId=demo', wsOptions) {
      const ws = new WebSocket(wsUrl(query), wsOptions);
      const client = { ws, messages: [], balls: [], closeCode: null };
      ws.on('message', (data) => {
        const message = JSON.parse(data);
        client.messages.push(message);
        if (message.type === 'ball') client.balls.push(message);
      });
      ws.on('close', (code) => (client.closeCode = code));
      ws.on('error', () => {});
      watchers.push(ws);
      await once(ws, 'open');
      return client;
    },
    // Has this client received the ball "seq" and the score after it?
    has: (client, seq) => client.balls.at(-1)?.seq >= seq && client.messages.at(-1).type === 'score',
    async bowl(count) {
      let ball;
      for (let i = 0; i < count; i += 1) ball = await engine.bowlNextBall();
      return ball;
    },
    async close() {
      for (const ws of watchers) ws.terminate();
      live.close();
      await recent.stop();
      await app.close();
      await pool.end();
    },
  };
}

export function assertSeqs(balls, first, last) {
  assert.deepEqual(
    balls.map((ball) => ball.seq),
    Array.from({ length: last - first + 1 }, (_, i) => first + i),
  );
}
