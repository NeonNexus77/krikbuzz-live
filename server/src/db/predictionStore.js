import { BUCKETS, CORRECT_POINTS, bucketOf, pointsFor } from '../domain/predictions.js';
import { withTransaction } from './transaction.js';

function rowToPrediction(row) {
  return {
    id: row.id,
    round: row.round,
    innings: row.innings,
    over: row.over_number,
    bucket: row.bucket,
    status: row.status,
    points: row.points,
    createdAt: row.created_at.toISOString(),
  };
}

// Saves a fan's pick for an over of the current game, if that over has not
// started. Returns { prediction } or { error: 'notFound' | 'started' | 'duplicate' }.
export function savePrediction(pool, { userId, matchId, innings, over, bucket }) {
  return withTransaction(pool, async (db) => {
    // FOR SHARE clashes with the FOR UPDATE that every ball takes, so no ball
    // can be bowled until we are done. Other predictions can run beside us.
    const found = await db.query(
      'SELECT round, innings, position FROM matches WHERE id = $1 FOR SHARE',
      [matchId],
    );
    const match = found.rows[0];
    if (!match) return { error: 'notFound' };
    if (innings < match.innings) return { error: 'started' };

    // This must be a separate query, after the lock. A query sees the database
    // as it was when the query began, which is before any waiting for the lock.
    // One combined query could miss the ball we had just waited for.
    // A wide has an over number too, so it also starts the over.
    if (innings === match.innings) {
      const bowled = await db.query(
        `SELECT max(over_number) AS over FROM balls
         WHERE match_id = $1 AND round = $2 AND innings = $3`,
        [matchId, match.round, innings],
      );
      if (over <= bowled.rows[0].over) return { error: 'started' };
    }

    // The unique rule decides about a second pick, even if both arrive at once.
    const saved = await db.query(
      `INSERT INTO predictions (user_id, match_id, round, innings, over_number, bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, match_id, round, innings, over_number) DO NOTHING
       RETURNING *`,
      [userId, matchId, match.round, innings, over, bucket],
    );
    if (saved.rowCount === 0) return { error: 'duplicate' };
    return { prediction: rowToPrediction(saved.rows[0]) };
  });
}

// Called inside the transaction of the ball that ended an over, so the ball and
// its points are saved together or not at all. The "open" condition means no
// prediction can ever be scored twice.
export async function scoreOver(db, { matchId, round, innings, over, inningsEnded }) {
  const total = await db.query(
    `SELECT sum(runs)::int AS runs FROM balls
     WHERE match_id = $1 AND round = $2 AND innings = $3 AND over_number = $4`,
    [matchId, round, innings, over],
  );
  const actual = bucketOf(total.rows[0].runs);
  await db.query(
    `UPDATE predictions
     SET status = 'scored',
         points = CASE bucket WHEN '0-5' THEN $5::int WHEN '6-10' THEN $6::int ELSE $7::int END
     WHERE match_id = $1 AND round = $2 AND innings = $3 AND over_number = $4
       AND status = 'open'`,
    [matchId, round, innings, over, ...BUCKETS.map((picked) => pointsFor(picked, actual))],
  );

  // Whatever is still open in an innings that has ended will never be bowled.
  // When innings 2 ends, this leaves nothing of the game open.
  if (inningsEnded) {
    await db.query(
      `UPDATE predictions SET status = 'void'
       WHERE match_id = $1 AND round = $2 AND innings <= $3 AND status = 'open'`,
      [matchId, round, innings],
    );
  }
}

// One fan's own picks in one game, newest first.
export async function predictionsOfUser(db, userId, matchId, round) {
  const { rows } = await db.query(
    `SELECT * FROM predictions WHERE user_id = $1 AND match_id = $2 AND round = $3
     ORDER BY id DESC`,
    [userId, matchId, round],
  );
  return rows.map(rowToPrediction);
}

// How many fans picked each bucket for an over. Only call once it has started:
// before that the totals are secret.
export async function bucketTotals(db, matchId, round, innings, over) {
  const { rows } = await db.query(
    `SELECT bucket, count(*)::int AS count FROM predictions
     WHERE match_id = $1 AND round = $2 AND innings = $3 AND over_number = $4
     GROUP BY bucket`,
    [matchId, round, innings, over],
  );
  const totals = Object.fromEntries(BUCKETS.map((bucket) => [bucket, 0]));
  for (const row of rows) totals[row.bucket] = row.count;
  return totals;
}

// Was anything of this over (or of the overs after it) scored or voided?
export async function anySettled(db, matchId, round, innings, over) {
  const { rows } = await db.query(
    `SELECT EXISTS (
       SELECT 1 FROM predictions
       WHERE match_id = $1 AND round = $2 AND innings = $3 AND over_number >= $4
         AND status <> 'open'
     ) AS found`,
    [matchId, round, innings, over],
  );
  return rows[0].found;
}

// Points added up over all games. Equal points and correct picks share a rank.
// users comes first in FROM so that a starting server cannot deadlock with us.
const BOARD = `
  WITH totals AS (
    SELECT u.id AS user_id, u.name,
           sum(p.points)::int AS points,
           (count(*) FILTER (WHERE p.points = ${CORRECT_POINTS}))::int AS correct,
           count(*)::int AS predictions
    FROM users u JOIN predictions p ON p.user_id = u.id
    WHERE p.match_id = $1 AND p.status = 'scored'
    GROUP BY u.id
  ), board AS (
    SELECT (rank() OVER (ORDER BY points DESC, correct DESC))::int AS rank, totals.*
    FROM totals
  )
  SELECT rank, user_id AS "userId", name, points, correct, predictions FROM board`;

export async function topOfBoard(db, matchId, limit) {
  const { rows } = await db.query(`${BOARD} ORDER BY rank, user_id LIMIT $2`, [matchId, limit]);
  return rows;
}

// One fan's row, even far below the top. Null if nothing of theirs is scored.
export async function boardRow(db, matchId, userId) {
  const { rows } = await db.query(`${BOARD} WHERE user_id = $2`, [matchId, userId]);
  return rows[0] ?? null;
}
