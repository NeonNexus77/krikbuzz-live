// All stored games of a match, newest first. There are at most 21 of them.
export async function loadGames(db, matchId) {
  const { rows } = await db.query('SELECT * FROM games WHERE match_id = $1 ORDER BY round DESC', [
    matchId,
  ]);
  return rows;
}
