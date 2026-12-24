import { rowToBall } from '../domain/ball.js';

// Saves simulated balls, numbering them firstSeq, firstSeq + 1, and so on.
// One query for any number of balls, so creating the history is quick.
// Returns the saved balls. The database sends back only what it filled in
// itself, not the whole row we just sent it.
export async function insertBalls(db, { matchId, round, innings, firstSeq, balls }) {
  const rows = balls.map((ball, index) => ({
    match_id: matchId,
    seq: firstSeq + index,
    round,
    innings,
    over_number: ball.over,
    ball_number: ball.ball,
    batting_team: ball.battingTeam,
    bowling_team: ball.bowlingTeam,
    batter: ball.batter,
    non_striker: ball.nonStriker,
    bowler: ball.bowler,
    batter_runs: ball.batterRuns,
    extras: ball.extras,
    extra_type: ball.extraType,
    runs: ball.runs,
    wicket: ball.wicket,
    legal: ball.legal,
    commentary: ball.commentary ?? null,
    commentary_by: ball.commentaryBy ?? null,
  }));
  const columns = Object.keys(rows[0]).join(', ');
  const saved = await db.query(
    `INSERT INTO balls (${columns})
     SELECT ${columns} FROM jsonb_populate_recordset(NULL::balls, $1::jsonb)
     RETURNING seq, created_at`,
    [JSON.stringify(rows)],
  );
  const filledIn = new Map(saved.rows.map((row) => [row.seq, row]));
  return rows.map((row) => rowToBall({ ...row, ...filledIn.get(row.seq) }));
}

// The balls of one game in order, after "since" and up to "upTo".
export async function ballsOfRound(db, matchId, round, { since = 0, upTo = null } = {}) {
  const { rows } = await db.query(
    `SELECT * FROM balls
     WHERE match_id = $1 AND round = $2 AND seq > $3::bigint
       AND ($4::bigint IS NULL OR seq <= $4)
     ORDER BY seq`,
    [matchId, round, since, upTo],
  );
  return rows.map(rowToBall);
}

// Every stored ball after "since", across games. "upTo" and "limit" let a long
// replay stop at a known ball and read one page at a time.
export async function ballsAfter(db, matchId, since, { upTo = null, limit = null } = {}) {
  const { rows } = await db.query(
    `SELECT * FROM balls
     WHERE match_id = $1 AND seq > $2::bigint AND ($3::bigint IS NULL OR seq <= $3)
     ORDER BY seq LIMIT $4`, // LIMIT NULL means no limit
    [matchId, since, upTo, limit],
  );
  return rows.map(rowToBall);
}

// The previous and current game. One query, so a ball bowled meanwhile cannot
// leave a hole between the two.
export async function recentGamesBalls(db, matchId) {
  const { rows } = await db.query(
    `SELECT * FROM balls
     WHERE match_id = $1 AND round >= (SELECT round FROM matches WHERE id = $1) - 1
     ORDER BY seq`,
    [matchId],
  );
  return rows.map(rowToBall);
}
