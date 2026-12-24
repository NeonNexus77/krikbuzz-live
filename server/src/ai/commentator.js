import { randomUUID } from 'node:crypto';
import { claimInnings, currentInnings, releaseInnings, saveLines } from '../db/commentaryStore.js';
import { MATCH_ID } from '../sim/engine.js';
import { requestInnings } from './commentaryRequest.js';

const LOOK_MS = 20_000;
const TIMEOUT_MS = 60_000;

// Writes the AI lines of upcoming balls in the background, one request per
// innings. Bowling never waits for it. Lines are SECRET until their ball: they
// are only saved, never sent or logged.
export function createCommentator({ pool, models, lookMs = LOOK_MS, timeoutMs = TIMEOUT_MS }) {
  const stopper = new AbortController();
  let timer = null;
  let looking = Promise.resolve();

  // Writes at most one innings: the one being played, or else the next one.
  async function lookOnce() {
    const match = await currentInnings(pool, MATCH_ID);
    if (!match) return;
    const { round, innings } = match;
    const next = innings === 1 ? { round, innings: 2 } : { round: round + 1, innings: 1 };
    for (const wanted of [{ round, innings }, next]) {
      const claim = { matchId: MATCH_ID, ...wanted, claimId: randomUUID() };
      const balls = await claimInnings(pool, claim);
      if (balls) return write(claim, balls);
    }
  }

  async function write(claim, balls) {
    const result = await requestInnings(models, balls, { timeoutMs, signal: stopper.signal });
    if (!result) {
      // Let it be tried again soon. A shutdown does not count as a try.
      await releaseInnings(pool, { ...claim, countTry: !stopper.signal.aborted });
      return;
    }
    const { lines, highlights } = result;
    await saveLines(pool, { ...claim, lines, highlights });
    // Only counts: the lines themselves would give away the future.
    const accepted = lines.filter(Boolean).length;
    console.log(
      `AI commentary: ${accepted} lines accepted, ${balls.length - accepted} rejected; ` +
        `${highlights.filter(Boolean).length} of 3 highlights accepted`,
    );
  }

  // The next look is planned only after this one ends, so they never overlap.
  function look() {
    looking = lookOnce()
      // Only the message: error details could contain upcoming balls.
      .catch((err) => console.error('Commentary writer failed:', err.message))
      .finally(() => {
        if (!stopper.signal.aborted) timer = setTimeout(look, lookMs);
      });
  }

  return {
    lookOnce,
    start: look,
    async stop() {
      stopper.abort(); // also stops a call to Google that is still running
      clearTimeout(timer);
      await looking;
    },
  };
}
