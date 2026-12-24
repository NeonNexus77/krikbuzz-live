import { ballsOfRound } from '../db/ballStore.js';
import { simulateInnings } from '../domain/simulateInnings.js';
import { findTeam, pickTeams } from '../domain/teams.js';

// Innings that are decided but not yet bowled. SECRET: see schema.sql.

// Most callers need one ball, not the whole innings. An innings is about 35 KB,
// and fetching it for every ball would use up the database's free data transfer.
// Returns the ball at "position" (0 is the first), its AI line if there is one,
// and how many balls there are, or null if the innings is not prepared.
export async function loadPreparedBall(db, matchId, round, innings, position) {
  const { rows } = await db.query(
    `SELECT balls -> $4::int AS ball, lines -> $4::int AS line, jsonb_array_length(balls) AS length
     FROM prepared_innings WHERE match_id = $1 AND round = $2 AND innings = $3`,
    [matchId, round, innings, position],
  );
  return rows[0] ?? null;
}

export async function isPrepared(db, matchId, round, innings) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM prepared_innings WHERE match_id = $1 AND round = $2 AND innings = $3',
    [matchId, round, innings],
  );
  return rowCount === 1;
}

// All the balls of a prepared innings, or null if there is none.
export async function loadPrepared(db, matchId, round, innings) {
  const { rows } = await db.query(
    'SELECT balls FROM prepared_innings WHERE match_id = $1 AND round = $2 AND innings = $3',
    [matchId, round, innings],
  );
  return rows[0]?.balls ?? null;
}

// Simulates an innings, saves it and returns its balls. Balls of it that were
// already bowled are kept, so a lost innings can be remade half way through.
export async function prepareInnings(db, { matchId, round, innings, random }) {
  const [battingTeam, bowlingTeam] = await teamsFor(db, matchId, round, innings, random);
  const stored = await ballsOfRound(db, matchId, round);

  let target = null;
  if (innings === 2) {
    // While innings 1 is being bowled, only its prepared balls have the total.
    const first =
      (await loadPrepared(db, matchId, round, 1)) ?? stored.filter((ball) => ball.innings === 1);
    target = first.reduce((runs, ball) => runs + ball.runs, 0) + 1;
  }

  const balls = simulateInnings({
    battingTeam,
    bowlingTeam,
    random,
    target,
    bowled: stored.filter((ball) => ball.innings === innings),
  });
  await db.query(
    `INSERT INTO prepared_innings (match_id, round, innings, balls) VALUES ($1, $2, $3, $4)
     ON CONFLICT (match_id, round, innings) DO UPDATE SET balls = EXCLUDED.balls,
       -- New balls: the old lines, and any answer still on its way, must go.
       lines = NULL, highlights = NULL, claim_id = NULL, claimed_at = NULL, ai_tries = 0`,
    [matchId, round, innings, JSON.stringify(balls)],
  );
  return balls;
}

// The teams of a game that exists, or two new ones for the next game.
async function teamsFor(db, matchId, round, innings, random) {
  const { rows } = await db.query(
    'SELECT team1, team2 FROM games WHERE match_id = $1 AND round = $2',
    [matchId, round],
  );
  let teams = rows[0] && [findTeam(rows[0].team1), findTeam(rows[0].team2)];
  if (!teams) {
    const planned = await loadPreparedBall(db, matchId, round, 1, 0);
    teams = planned
      ? [findTeam(planned.ball.battingTeam), findTeam(planned.ball.bowlingTeam)]
      : pickTeams(random);
  }
  return innings === 1 ? teams : [teams[1], teams[0]];
}
