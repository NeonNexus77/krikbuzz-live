// The only place a database row becomes a public ball object, so the REST API
// and the WebSocket always send exactly the same thing.
export function rowToBall(row) {
  return {
    type: 'ball',
    seq: row.seq,
    round: row.round,
    innings: row.innings,
    over: row.over_number,
    ball: row.ball_number,
    battingTeam: row.batting_team,
    bowlingTeam: row.bowling_team,
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    batterRuns: row.batter_runs,
    extras: row.extras,
    extraType: row.extra_type,
    runs: row.runs,
    wicket: row.wicket,
    legal: row.legal,
    commentary: row.commentary,
    commentaryBy: row.commentary_by ?? null,
    createdAt: row.created_at.toISOString(),
  };
}
