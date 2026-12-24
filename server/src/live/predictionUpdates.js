import { anySettled, bucketTotals } from '../db/predictionStore.js';
import { bucketOf, overJustEnded } from '../domain/predictions.js';
import { MATCH_ID } from '../sim/engine.js';

const LIVE_BOARD_SIZE = 10;

// Tells live fans about predictions: the picks when an over starts, and the
// result and leaderboard when it ends. It listens to "recent", after the live
// server, so the ball itself has always been sent first.
export function createPredictionUpdates({ pool, recent, live, leaderboard }) {
  let queue = Promise.resolve(); // one message at a time keeps them in order

  // The ball never waits for this, and a failure is only logged.
  function later(work) {
    queue = queue
      .then(work)
      .catch((err) => console.error('Could not send prediction update:', err.message));
  }

  recent.onBall((ball) => {
    // Looked at now, while the newest ball in memory is still this one.
    const balls = recent.ballsOfRound(ball.round);
    const { round, innings, over } = ball;
    const overBalls = balls.filter((b) => b.innings === innings && b.over === over);

    if (overBalls.length === 1) {
      later(async () => {
        const totals = await bucketTotals(pool, MATCH_ID, round, innings, over);
        live.broadcast({ type: 'predictions', round, innings, over, totals });
      });
    }

    if (overJustEnded(balls)) {
      const runs = overBalls.reduce((sum, b) => sum + b.runs, 0);
      later(() => {
        live.broadcast({ type: 'over_result', round, innings, over, runs, bucket: bucketOf(runs) });
      });
      later(async () => {
        if (!(await anySettled(pool, MATCH_ID, round, innings, over))) return;
        const rows = await leaderboard.top();
        live.broadcast({ type: 'leaderboard', leaderboard: rows.slice(0, LIVE_BOARD_SIZE) });
      });
    }
  });

  // Resolves when every message queued so far has been dealt with.
  return { settled: () => queue };
}
