import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createEngine } from '../src/sim/engine.js';
import { createLoop } from '../src/sim/loop.js';
import { openTestDatabase } from './helpers.js';

const config = { databaseUrl: process.env.TEST_DATABASE_URL, databaseSsl: false };

// Waits until "done" is true, but not for ever.
async function until(done) {
  const limit = Date.now() + 5000;
  while (!(await done())) {
    assert.ok(Date.now() < limit, 'timed out');
    await sleep(10);
  }
}

describe('match loop', () => {
  let pool;
  const loops = [];

  // A loop with its own engine, remembering the balls that engine bowled.
  function startLoop(engine = createEngine({ pool }), intervalMs = 20) {
    const balls = [];
    engine.onBall?.((ball) => balls.push(ball));
    const loop = createLoop({ engine, config, intervalMs, retryMs: 30 });
    loops.push(loop);
    loop.start();
    return { loop, balls };
  }

  before(async () => {
    pool = await openTestDatabase();
    await createEngine({ pool }).setUp();
  });
  after(async () => {
    await Promise.all(loops.map((loop) => loop.stop()));
    await pool?.end();
  });

  it('lets only one of two servers bowl, and the other takes over when it stops', async () => {
    const first = startLoop();
    await until(() => first.balls.length >= 3);
    const second = startLoop();
    await sleep(200);
    assert.equal(second.balls.length, 0);

    await first.loop.stop();
    const count = first.balls.length;
    await until(() => second.balls.length >= 3);
    assert.equal(first.balls.length, count);
    assert.equal(second.balls[0].seq, first.balls.at(-1).seq + 1);
    await second.loop.stop();
  });

  it('gets the lock again after the lock connection is dropped', async () => {
    const server = startLoop();
    await until(() => server.balls.length >= 2);
    const log = mock.method(console, 'error', () => {});
    const killed = await pool.query(
      // Only in the test database: a local server has a lock of its own.
      `SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory'
       AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    );
    assert.equal(killed.rowCount, 1);
    const count = server.balls.length;
    await until(() => server.balls.length >= count + 3);
    log.mock.restore();
    assert.ok(log.mock.callCount() > 0);
    await server.loop.stop();
  });

  it('keeps trying after an error, never overlaps, and does not rush to catch up', async () => {
    const starts = [];
    let busy = false;
    const slowEngine = {
      msSinceLastBall: async () => null,
      async bowlNextBall() {
        assert.equal(busy, false, 'two balls at once');
        busy = true;
        starts.push(Date.now());
        if (starts.length === 2) await sleep(250); // a long outage
        busy = false;
        if (starts.length === 1) throw new Error('database is down');
      },
    };
    const log = mock.method(console, 'error', () => {});
    const server = startLoop(slowEngine, 50);
    await until(() => starts.length >= 6);
    await server.loop.stop();
    log.mock.restore();
    assert.equal(log.mock.callCount(), 1);
    for (let i = 3; i < 6; i += 1) {
      assert.ok(starts[i] - starts[i - 1] >= 30, `burst: ${starts[i] - starts[i - 1]} ms`);
    }
  });
});
