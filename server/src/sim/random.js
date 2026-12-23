import { randomInt } from 'node:crypto';

const RANGE = 2 ** 47;

// A number from 0 (included) to 1 (not included) that nobody can guess.
// Math.random is predictable, and fans are predicting the outcome.
export function secureRandom() {
  return randomInt(RANGE) / RANGE;
}
