import { EventEmitter } from 'node:events';
import { ballsAfter, recentGamesBalls } from '../db/ballStore.js';
import { loadGames } from '../db/gameStore.js';
import { inningsJustEnded } from '../domain/predictions.js';
import { MATCH_ID } from '../sim/engine.js';

const POLL_MS = 5_000; // more often would use up the free data limits

// A copy of the previous and current demo game, in seq order with no gaps.
// It saves the database from sending the same balls to every visitor. The
// database stays the truth: only balls already saved there get in here.
// Emits 'ball' for every new ball, in order and only once.
export function createRecentBalls({ pool, engine, pollMs = POLL_MS }) {
  const events = new EventEmitter();
  let balls = [];
  let last = 0; // seq of the newest ball we have
  let ready = false;
  let stopped = false;
  let timer = null;
  let gamesPromise = null; // the cached games table
  let reading = Promise.resolve(); // database reads take turns
  let polling = Promise.resolve();

  // The fast path: a ball bowled by this process. It reaches us at once.
  engine.onBall((ball) => {
    if (!ready || stopped) return;
    // A gap means another server bowled: read the missing balls first.
    if (ball.seq > last + 1) catchUp().catch(logError);
    else add(ball);
  });

  async function start() {
    stopped = false;
    balls = await recentGamesBalls(pool, MATCH_ID);
    last = balls.at(-1)?.seq ?? 0;
    ready = true;
    schedulePoll();
  }

  // During a deploy the other server bowls, and engine.onBall cannot hear it.
  // So we also ask the database for the newest seq: one number, not the balls.
  // The next check is planned only after this one ends, so they never overlap.
  function schedulePoll() {
    if (stopped) return;
    timer = setTimeout(() => {
      polling = checkDatabase().catch(logError).finally(schedulePoll);
    }, pollMs);
  }

  async function checkDatabase() {
    if ((await databaseLastSeq()) > last) await catchUp();
  }

  async function databaseLastSeq() {
    // MATCH_ID is our own constant. Writing it into the text keeps this query,
    // which runs day and night, as small as possible.
    const { rows } = await pool.query(`SELECT last_seq FROM matches WHERE id = '${MATCH_ID}'`);
    return rows[0]?.last_seq ?? 0;
  }

  function catchUp() {
    const result = reading.then(readMissing);
    reading = result.catch(() => {}); // one failure must not block the next read
    return result;
  }

  async function readMissing() {
    const missing = await ballsAfter(pool, MATCH_ID, last);
    // Old games are deleted. If we were away for hours, the next ball no longer
    // exists, so we start again and tell the listeners.
    if (missing.length > 0 && missing[0].seq > last + 1) {
      balls = await recentGamesBalls(pool, MATCH_ID);
      last = balls.at(-1)?.seq ?? 0;
      gamesPromise = null;
      events.emit('reset');
      return;
    }
    missing.forEach(add);
  }

  // Takes a ball only if it is exactly the next one. This one line is why a
  // ball is never announced twice or out of order.
  function add(ball) {
    if (ball.seq !== last + 1) return;
    const newRound = balls.length > 0 && ball.round !== balls.at(-1).round;
    balls.push(ball);
    last = ball.seq;

    // The database starts the next game in the same step as the last ball of
    // this one, so from now on only this game counts as "previous".
    const inningsEnded = inningsJustEnded(ballsOfRound(ball.round));
    if (inningsEnded && ball.innings === 2) balls = ballsOfRound(ball.round);
    else if (newRound) balls = balls.filter((b) => b.round >= ball.round - 1);
    // The games table changed: an innings got its summary, or a game started.
    if (inningsEnded || newRound) gamesPromise = null;

    try {
      events.emit('ball', ball);
    } catch (err) {
      console.error('Live listener failed:', err.message);
    }
  }

  function ballsOfRound(round) {
    return balls.filter((ball) => ball.round === round);
  }

  // The seq of the oldest ball we hold.
  function firstSeq() {
    return balls[0]?.seq ?? last + 1;
  }

  // Our balls after "since". There are no gaps, so the position can be counted.
  function after(since) {
    return balls.slice(Math.max(since - firstSeq() + 1, 0));
  }

  // Is every ball after "since" here?
  function covers(since) {
    return since >= firstSeq() - 1;
  }

  // The games table, read again only after an innings has ended.
  async function games() {
    for (;;) {
      gamesPromise ??= loadGames(pool, MATCH_ID);
      const asked = gamesPromise;
      try {
        const rows = await asked;
        // If an innings ended while we were reading, read again.
        if (asked === gamesPromise) return rows;
      } catch (err) {
        if (asked === gamesPromise) gamesPromise = null; // try again next time
        throw err;
      }
    }
  }

  async function stop() {
    stopped = true;
    clearTimeout(timer);
    await Promise.all([polling, reading]);
  }

  return {
    start,
    stop,
    games,
    after,
    covers,
    firstSeq,
    ballsOfRound,
    databaseLastSeq,
    lastSeq: () => last,
    latestRound: () => balls.at(-1)?.round ?? null,
    onBall: (listener) => events.on('ball', listener),
    onReset: (listener) => events.on('reset', listener),
  };
}

function logError(err) {
  console.error('Could not read new balls:', err.message);
}
