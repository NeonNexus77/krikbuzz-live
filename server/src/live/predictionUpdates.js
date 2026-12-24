import { anySettled, bucketTotals } from '../db/predictionStore.js';
import { bucketOf, overJustEnded } from '../domain/predictions.js';
import { MATCH_ID } from '../sim/engine.js';

const LIVE_BOARD_SIZE = 10;

// Tells live fans about predictions: the picks when an over starts, and the
// result and leaderboard when it ends. It listens to "recent", after the live
// server, so the ball itself has always been sent first. A fan who connects in
// the middle of an over is also told its picks.
export function createPredictionUpdates({ pool, recent, live, leaderboard }) {
  let queue = Promise.resolve(); // one message at a time keeps them in order

  let running = null; // the over being bowled, or null between overs
  let totalsMessage = null; // the newest 'predictions' message

  const sameOver = (a, b) =>
    a.round === b.round && a.innings === b.innings && a.over === b.over;

  // The ball never waits for this, and a failure is only logged.
  function later(work) {
    queue = queue
      .then(work)
      .catch((err) => console.error('Could not send prediction update:', err.message));
  }

  // Only ever called for an over that has started: before that it is secret.
  function sendTotals({ round, innings, over }) {
    later(async () => {
      const totals = await bucketTotals(pool, MATCH_ID, round, innings, over);
      totalsMessage = { type: 'predictions', round, innings, over, totals };
      live.broadcast(totalsMessage);
    });
  }

  // The server may start, or its memory start again, in the middle of an over.
  function findRunningOver() {
    const balls = recent.ballsOfRound(recent.latestRound());
    running = null;
    if (balls.length === 0 || overJustEnded(balls)) return;
    const { round, innings, over } = balls.at(-1);
    running = { round, innings, over };
    sendTotals(running);
  }

  findRunningOver();
  recent.onReset(findRunningOver);
  // Nothing once the over has ended, even if the database was slow.
  live.welcomeWith(() =>
    running && totalsMessage && sameOver(running, totalsMessage) ? totalsMessage : null,
  );

  recent.onBall((ball) => {
    // Looked at now, while the newest ball in memory is still this one.
    const balls = recent.ballsOfRound(ball.round);
    const { round, innings, over } = ball;
    const overBalls = balls.filter((b) => b.innings === innings && b.over === over);

    const ended = overJustEnded(balls);
    running = ended ? null : { round, innings, over };

    if (overBalls.length === 1) sendTotals(ball);

    if (ended) {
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
