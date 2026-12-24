import { topOfBoard } from '../db/predictionStore.js';
import { overJustEnded } from '../domain/predictions.js';
import { MATCH_ID } from '../sim/engine.js';

export const BOARD_SIZE = 100;

// Keeps the top of the leaderboard in memory. It can only change when an over
// ends, so it is read from the database again only after that. "recent" hears
// every ball, also the ones another server bowled.
export function createLeaderboard({ pool, recent }) {
  let cached = null; // a promise, so that requests arriving together share a query

  const forget = () => (cached = null);
  recent.onBall((ball) => {
    if (overJustEnded(recent.ballsOfRound(ball.round))) forget();
  });
  recent.onReset(forget); // we may have missed the end of an over

  async function top() {
    for (;;) {
      cached ??= topOfBoard(pool, MATCH_ID, BOARD_SIZE);
      const asked = cached;
      try {
        const rows = await asked;
        // If an over ended while we were reading, read again.
        if (asked === cached) return rows;
      } catch (err) {
        if (asked === cached) forget(); // try again next time
        throw err;
      }
    }
  }

  return { top };
}
