import { createApp } from './app.js';
import { ensureAdmin } from './auth/admin.js';
import { loadConfig } from './config.js';
import { applySchema } from './db/applySchema.js';
import { createPool } from './db/pool.js';
import { createEngine } from './sim/engine.js';
import { createLoop } from './sim/loop.js';

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  await applySchema(pool);
  await ensureAdmin(pool, config);

  const engine = createEngine({ pool });
  await engine.setUp(); // on an empty database, this creates the past games
  const loop = createLoop({ engine, config, intervalMs: config.ballIntervalMs });

  const app = createApp({ config, pool, engine });
  const server = app.listen(config.port, (err) => {
    if (err) fail(err); // for example, the port is already in use
    else {
      console.log(`Server listening on port ${server.address().port}`);
      loop.start();
    }
  });

  // Render sends SIGTERM before stopping the server (Ctrl+C sends SIGINT).
  // Stop bowling, finish the requests in progress, then close the database
  // connections.
  let stopping = false;
  function shutDown() {
    if (stopping) return;
    stopping = true;
    console.log('Shutting down');
    const loopStopped = loop.stop(); // frees the lock for the next server
    server.close(async () => {
      await loopStopped;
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
