// The AI lines of prepared innings. SECRET: see schema.sql.
// Each query here touches one table only, so none of them can block a server
// that is starting (see the lock order in schema.sql).

const TRIES = 2;

export async function currentInnings(db, matchId) {
  const { rows } = await db.query('SELECT round, innings FROM matches WHERE id = $1', [matchId]);
  return rows[0] ?? null;
}

// Takes an innings that has no lines yet, so that only one server asks the AI
// about it. It is one UPDATE: of two servers, only one can get the row. A claim
// older than 3 minutes is from a server that died, and may be taken again.
// Returns the innings' balls, or null if there is nothing to do.
export async function claimInnings(db, { matchId, round, innings, claimId }) {
  const { rows } = await db.query(
    `UPDATE prepared_innings SET claim_id = $4, claimed_at = now(), ai_tries = ai_tries + 1
     WHERE match_id = $1 AND round = $2 AND innings = $3 AND lines IS NULL AND ai_tries < $5
       AND (claimed_at IS NULL OR claimed_at < now() - interval '3 minutes')
     RETURNING balls`,
    [matchId, round, innings, claimId, TRIES],
  );
  return rows[0]?.balls ?? null;
}

// Saves only if the claim is still ours. A remade innings has no claim, so an
// answer about its old balls is thrown away. Only says whether it was saved.
export async function saveLines(db, { matchId, round, innings, claimId, lines, highlights }) {
  const { rowCount } = await db.query(
    `UPDATE prepared_innings SET lines = $5, highlights = $6
     WHERE match_id = $1 AND round = $2 AND innings = $3 AND claim_id = $4`,
    [matchId, round, innings, claimId, JSON.stringify(lines), JSON.stringify(highlights)],
  );
  return rowCount === 1;
}

export async function releaseInnings(db, { matchId, round, innings, claimId, countTry }) {
  await db.query(
    `UPDATE prepared_innings SET claimed_at = NULL, ai_tries = ai_tries - $5
     WHERE match_id = $1 AND round = $2 AND innings = $3 AND claim_id = $4`,
    [matchId, round, innings, claimId, countTry ? 0 : 1],
  );
}
