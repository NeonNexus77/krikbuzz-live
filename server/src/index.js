import { createCommentator } from './ai/commentator.js';
import { createCommentaryModels, createFlashLiteLimit } from './ai/models.js';
import { createApp } from './app.js';
import { ensureAdmin } from './auth/admin.js';
import { createChatRoom } from './chat/chatRoom.js';
import { loadConfig } from './config.js';
import { applySchema } from './db/applySchema.js';
import { createPool } from './db/pool.js';
import { createLeaderboard } from './live/leaderboardCache.js';
import { createPredictionUpdates } from './live/predictionUpdates.js';
import { createRecentBalls } from './live/recentBalls.js';
import { createSummaryUpdates } from './live/summaryUpdates.js';
import { createEngine } from './sim/engine.js';
import { createLoop } from './sim/loop.js';
import { createLiveServer } from './ws/liveServer.js';

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  await applySchema(pool);
  await ensureAdmin(pool, config);

  const engine = createEngine({ pool });
  await engine.setUp(); // on an empty database, this creates the past games
  const loop = createLoop({ engine, config, intervalMs: config.ballIntervalMs });
  const recent = createRecentBalls({ pool, engine });
  await recent.start(); // load the recent balls before serving anyone

  const leaderboard = createLeaderboard({ pool, recent });
  const chat = createChatRoom({ pool });
  // One count a minute for gemini-3.1-flash-lite, for every job that uses it.
  const flashLite = createFlashLiteLimit();
  const app = createApp({ config, pool, engine, recent, leaderboard, chat, flashLite });
  const live = createLiveServer({ pool, recent, maxConnections: config.maxWsConnections });
  chat.onMessage((message) => live.broadcast({ type: 'chat', message }));
  console.log(`AI (chat check, commentary, Ask): ${config.geminiApiKey ? 'on' : 'off'}`);
  // After the live server, so that each ball is sent before what follows it.
  const updates = createPredictionUpdates({ pool, recent, live, leaderboard });
  const summaries = createSummaryUpdates({ recent, live });
  // Without a key there is nothing to write: every ball gets a ready-made line.
  const commentator =
    config.geminiApiKey &&
    createCommentator({
      pool,
      models: createCommentaryModels({ apiKey: config.geminiApiKey, flashLite }),
    });
  const server = app.listen(config.port, (err) => {
    if (err) fail(err); // for example, the port is already in use
    else {
      console.log(`Server listening on port ${server.address().port}`);
      loop.start();
      if (commentator) commentator.start();
    }
  });
  live.attach(server);

  // Render sends SIGTERM before stopping the server (Ctrl+C sends SIGINT).
  // Stop bowling, close the WebSockets, finish the requests in progress, then
  // close the database connections.
  let stopping = false;
  function shutDown() {
    if (stopping) return;
    stopping = true;
    console.log('Shutting down');
    const loopStopped = loop.stop(); // frees the lock for the next server
    const recentStopped = recent.stop();
    const commentatorStopped = commentator && commentator.stop();
    live.close(); // clients reconnect to the next server
    server.close(async () => {
      await Promise.all([loopStopped, recentStopped, commentatorStopped]);
      await updates.settled(); // it may still be reading the database
      await summaries.settled();
      await pool.end();
      process.exit(0);
    });
    // A stuck request must not keep the old server alive forever.
    setTimeout(() => process.exit(1), 10_000).unref();
  }
  process.on('SIGTERM', shutDown);
  process.on('SIGINT', shutDown);
}

function fail(err) {
  console.error('Could not start:', err.message);
  process.exit(1);
}

main().catch(fail);
