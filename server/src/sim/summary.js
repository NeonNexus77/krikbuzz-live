import { inningsSummary } from '../domain/highlights.js';

// Saves the highlights of an innings that has just ended. It runs inside the
// transaction of its last ball, and works from the balls actually bowled.
export async function saveSummary(db, { matchId, round, innings, balls }) {
  const { rows } = await db.query(
    `SELECT highlights FROM prepared_innings
     WHERE match_id = $1 AND round = $2 AND innings = $3`,
    [matchId, round, innings],
  );
  const summary = inningsSummary(
    innings,
    balls.filter((ball) => ball.innings === innings),
    rows[0]?.highlights,
  );
  await db.query(
    `UPDATE games SET summaries = COALESCE(summaries, '[]') || $3::jsonb
     WHERE match_id = $1 AND round = $2`,
    [matchId, round, JSON.stringify([summary])],
  );
}
