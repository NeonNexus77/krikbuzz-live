import { BALLS_PER_OVER, OVERS_PER_INNINGS } from './rules.js';
import { matchScorecard } from './scorecard.js';

// The rules of the prediction game. Nothing here touches the database.

export const BUCKETS = ['0-5', '6-10', '11+']; // in order, so neighbours are 1 apart
export const CORRECT_POINTS = 10;
const NEAR_POINTS = 3;

// The bucket of an over's runs. Runs include all extras.
export function bucketOf(runs) {
  if (runs <= 5) return '0-5';
  return runs <= 10 ? '6-10' : '11+';
}

export function pointsFor(picked, actual) {
  const distance = Math.abs(BUCKETS.indexOf(picked) - BUCKETS.indexOf(actual));
  if (distance === 0) return CORRECT_POINTS;
  return distance === 1 ? NEAR_POINTS : 0;
}

// Did the newest ball end its over: the 6th legal ball, or the end of the
// innings? "balls" are all balls of one game up to that ball.
export function overJustEnded(balls) {
  const last = balls.at(-1);
  if (last.legal && last.ball === BALLS_PER_OVER) return true;
  return inningsJustEnded(balls);
}

// Did the newest ball end its innings? "balls" are all balls of one game.
export function inningsJustEnded(balls) {
  const card = matchScorecard(balls);
  if (balls.at(-1).innings === 1) return card.target !== null;
  return card.result !== null;
}

// The first over that can still be predicted, or null if this game has none
// left. It uses only balls already bowled, so it gives no hint of the future.
export function nextOver(balls) {
  const card = matchScorecard(balls);
  if (card.result) return null;
  if (balls.length === 0) return { innings: 1, over: 1 };

  const { innings, over } = balls.at(-1);
  const firstInningsEnded = innings === 1 && card.target !== null;
  if (!firstInningsEnded && over < OVERS_PER_INNINGS) return { innings, over: over + 1 };
  return innings === 1 ? { innings: 2, over: 1 } : null;
}
