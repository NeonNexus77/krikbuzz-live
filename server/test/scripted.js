// Writes the upcoming balls of a game by hand, so a test knows every run and
// wicket. The engine then bowls them as it would bowl simulated ones.

// Each over is a list of balls. A number is runs off the bat, 'W' is a wicket,
// 'wd' a wide and 'nb4' a no-ball hit for 4.
export function scriptBalls(battingTeam, bowlingTeam, overs) {
  return overs.flatMap((list, index) => {
    let legalSoFar = 0;
    return list.map((code) => {
      const extraType = code === 'wd' ? 'wide' : String(code).startsWith('nb') ? 'noball' : null;
      const batterRuns = typeof code === 'number' ? code : Number(String(code).slice(2) || 0);
      const extras = extraType ? 1 : 0;
      const ball = {
        over: index + 1,
        ball: legalSoFar + 1,
        battingTeam,
        bowlingTeam,
        batter: 'Striker',
        nonStriker: 'Partner',
        bowler: 'Bowler',
        batterRuns: code === 'W' ? 0 : batterRuns,
        extras,
        extraType,
        runs: (code === 'W' ? 0 : batterRuns) + extras,
        wicket: code === 'W' ? { kind: 'bowled', playerOut: 'Striker' } : null,
        legal: !extraType,
      };
      if (ball.legal) legalSoFar += 1;
      return ball;
    });
  });
}

// A whole game. Innings 1 makes 18 and is all out in over 4; innings 2 passes
// that in the middle of over 2.
export const FIRST_INNINGS = [
  ['wd', 4, 1, 0, 0, 0, 0], // 6 runs, one of them a wide
  [6, 4, 1, 0, 0, 0], // 11
  ['W', 'W', 'W', 'W', 'W', 'W'], // 0
  [1, 'W', 'W', 'W', 'W'], // 1, the tenth wicket
];
export const SECOND_INNINGS = [
  [6, 6, 0, 0, 0, 0], // 12
  [4, 'nb4'], // 9, target reached
];

// Replaces what the current game will bowl. Call before its first ball.
export async function scriptGame(pool, first = FIRST_INNINGS, second = SECOND_INNINGS) {
  const { rows } = await pool.query(
    `SELECT g.round, g.team1, g.team2 FROM games g JOIN matches m ON m.id = g.match_id
     WHERE g.round = m.round`,
  );
  const { round, team1, team2 } = rows[0];
  const games = [
    [1, scriptBalls(team1, team2, first)],
    [2, scriptBalls(team2, team1, second)],
  ];
  for (const [innings, balls] of games) {
    await pool.query(
      `INSERT INTO prepared_innings (match_id, round, innings, balls) VALUES ('demo', $1, $2, $3)
       ON CONFLICT (match_id, round, innings) DO UPDATE SET balls = EXCLUDED.balls`,
      [round, innings, JSON.stringify(balls)],
    );
  }
  return round;
}
