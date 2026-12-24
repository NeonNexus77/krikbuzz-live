import { EventEmitter } from 'node:events';
import { ballsOfRound, insertBalls } from '../db/ballStore.js';
import { scoreOver } from '../db/predictionStore.js';
import { withTransaction } from '../db/transaction.js';
import { commentaryFor } from '../domain/readyLines.js';
import { BALLS_PER_OVER } from '../domain/rules.js';
import { deleteOldGames, finishGame, playHistory, startGame } from './games.js';
import { isPrepared, loadPreparedBall, prepareInnings } from './preparedInnings.js';
import { secureRandom } from './random.js';
import { saveSummary } from './summary.js';

export const MATCH_ID = 'demo';
const HISTORY_GAMES = 3;

// Bowls the demo match, one ball at a time.
export function createEngine({ pool, random = secureRandom }) {
  const events = new EventEmitter();
  let queue = Promise.resolve();

  // Creates the demo match if the database is empty.
  function setUp() {
    return withTransaction(pool, (db) => lockMatch(db, random));
  }

  // The loop and the admin can both call this. Calls in this process take turns,
  // so listeners hear balls in seq order. Between processes, the row lock in
  // the transaction is what keeps seq correct.
  function bowlNextBall() {
    const result = queue.then(bowlAndAnnounce);
    queue = result.catch(() => {}); // one failure must not block the next call
    return result;
  }

  async function bowlAndAnnounce() {
    const ball = await withTransaction(pool, (db) => bowl(db, random));
    // Only now is the ball saved for certain. A failing listener must not make
    // it look as if the ball was not bowled.
    try {
      events.emit('ball', ball);
    } catch (err) {
      console.error('Ball listener failed:', err.message);
    }
    return ball;
  }

  // Milliseconds since the last ball, by the database's clock. Null if none.
  async function msSinceLastBall() {
    const { rows } = await pool.query(
      `SELECT EXTRACT(EPOCH FROM now() - created_at) * 1000 AS ms
       FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1`,
      [MATCH_ID],
    );
    return rows[0] ? Number(rows[0].ms) : null;
  }

  return {
    setUp,
    bowlNextBall,
    msSinceLastBall,
    onBall: (listener) => events.on('ball', listener),
  };
}

// Locks the match row until the transaction ends, so only one ball is bowled at
// a time. Creates the match first if it does not exist.
async function lockMatch(db, random) {
  const select = 'SELECT * FROM matches WHERE id = $1 FOR UPDATE';
  const found = await db.query(select, [MATCH_ID]);
  if (found.rows[0]) return found.rows[0];

  // If someone else is creating it right now, this waits and then does nothing.
  const created = await db.query(
    `INSERT INTO matches (id, round, innings, position, last_seq) VALUES ($1, 1, 1, 0, 0)
     ON CONFLICT DO NOTHING`,
    [MATCH_ID],
  );
  if (created.rowCount === 1) {
    const lastSeq = await playHistory(db, { matchId: MATCH_ID, games: HISTORY_GAMES, random });
    const round = HISTORY_GAMES + 1;
    await openGame(db, round, random);
    await db.query('UPDATE matches SET round = $2, last_seq = $3 WHERE id = $1', [
      MATCH_ID,
      round,
      lastSeq,
    ]);
  }
  return (await db.query(select, [MATCH_ID])).rows[0];
}

// Makes a game current: its first innings is ready and it is in the games table.
async function openGame(db, round, random) {
  const planned = await loadPreparedBall(db, MATCH_ID, round, 1, 0);
  const first =
    planned?.ball ??
    (await prepareInnings(db, { matchId: MATCH_ID, round, innings: 1, random }))[0];
  await startGame(db, MATCH_ID, round, [first.battingTeam, first.bowlingTeam]);
}

async function bowl(db, random) {
  const match = await lockMatch(db, random);
  let { round, innings, position } = match;
  const current = { matchId: MATCH_ID, round, innings, random };

  let prepared = await loadPreparedBall(db, MATCH_ID, round, innings, position);
  const wasMissing = !prepared;
  if (wasMissing) {
    const balls = await prepareInnings(db, current);
    prepared = { ball: balls[position], length: balls.length };
  }

  // Prepare the following innings as soon as this one begins. If this one had
  // to be remade, the following one may no longer fit it, so remake that too.
  const next = innings === 1 ? { round, innings: 2 } : { round: round + 1, innings: 1 };
  const nextIsNeeded =
    wasMissing ||
    (position === 0 && !(await isPrepared(db, MATCH_ID, next.round, next.innings)));
  if (nextIsNeeded) {
    await prepareInnings(db, { ...current, ...next });
  }

  // The line is saved in the ball itself. If the AI's is not there, a
  // ready-made one is used: bowling never waits.
  const [ball] = await insertBalls(db, {
    matchId: MATCH_ID,
    round,
    innings,
    firstSeq: match.last_seq + 1,
    balls: [{ ...prepared.ball, ...commentaryFor(prepared.ball, prepared.line) }],
  });
  position += 1;

  // Score the fans' predictions when this ball ended its over: the 6th legal
  // ball, or the last ball of the innings. Other balls cost no extra query.
  const inningsEnded = position === prepared.length;
  if (inningsEnded || (ball.legal && ball.ball === BALLS_PER_OVER)) {
    await scoreOver(db, { matchId: MATCH_ID, round, innings, over: ball.over, inningsEnded });
  }

  if (inningsEnded) {
    const bowled = await ballsOfRound(db, MATCH_ID, round);
    await saveSummary(db, { matchId: MATCH_ID, round, innings, balls: bowled });
    if (innings === 2) {
      await finishGame(db, MATCH_ID, round, bowled);
      await openGame(db, round + 1, random);
      await deleteOldGames(db, MATCH_ID, round);
    }
    ({ round, innings } = next);
    position = 0;
  }

  await db.query(
    'UPDATE matches SET round = $2, innings = $3, position = $4, last_seq = $5 WHERE id = $1',
    [MATCH_ID, round, innings, position, ball.seq],
  );
  return ball;
}
