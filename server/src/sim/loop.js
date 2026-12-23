import { setTimeout as delay } from 'node:timers/promises';
import { tryLoopLock } from './loopLock.js';

// Bowls a ball every intervalMs, for ever, on the one server holding the lock.
// retryMs is short so that when one server takes over from another during a
// deploy, the gap between balls stays under 3 seconds (2.5 s + 0.4 s at worst).
export function createLoop({ engine, config, intervalMs, retryMs = 400 }) {
  const stopper = new AbortController();
  const stopped = () => stopper.signal.aborted;
  let running = null;

  // A wait that stop() can cut short.
  const sleep = (ms) => delay(ms, undefined, { signal: stopper.signal }).catch(() => {});

  async function run() {
    while (!stopped()) {
      let lock = null;
      try {
        lock = await tryLoopLock(config);
        if (lock) await bowlWhileLocked(lock);
      } catch (err) {
        // Only the message: error details could contain upcoming balls.
        console.error('Match loop error:', err.message);
      } finally {
        await lock?.release();
      }
      if (!stopped()) await sleep(retryMs);
    }
  }

  async function bowlWhileLocked(lock) {
    // Keep the rhythm after a restart: one interval after the last ball.
    const since = await engine.msSinceLastBall();
    let due = Date.now() + Math.max(intervalMs - (since ?? 0), 0);

    while (!stopped()) {
      await sleep(due - Date.now());
      if (stopped()) return;
      // Throws if the lock is lost, which ends bowling until we get it back.
      await lock.check();
      // Waiting for the ball here means two balls never overlap.
      try {
        await engine.bowlNextBall();
      } catch (err) {
        console.error('Could not bowl:', err.message);
      }
      // Counting from the planned time stops small delays adding up. If we are
      // already late for the next ball (an outage), do not rush to catch up.
      due += intervalMs;
      if (due < Date.now()) due = Date.now() + intervalMs;
    }
  }

  return {
    start() {
      if (!running && !stopped()) running = run();
    },
    // Resolves when the ball in progress is done and the lock is released.
    async stop() {
      stopper.abort();
      await running;
    },
  };
}
