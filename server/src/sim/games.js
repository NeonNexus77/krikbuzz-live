import { ballsOfRound, insertBalls } from '../db/ballStore.js';
import { matchScorecard, shortScores } from '../domain/scorecard.js';
import { simulateInnings } from '../domain/simulateInnings.js';
import { commentaryFor } from '../domain/readyLines.js';
import { pickTeams } from '../domain/teams.js';

// Starting, finishing and deleting whole games. All run inside a transaction.

export const FINISHED_GAMES_KEPT = 20;

export async function startGame(db, matchId, round, [team1, team2]) {
  await db.query('INSERT INTO games (match_id, round, team1, team2) VALUES ($1, $2, $3, $4)', [
    matchId,
    round,
    team1,
    team2,
  ]);
}

// Saves the result, worked out from the stored balls of the game.
export async function finishGame(db, matchId, round, balls) {
  const card = matchScorecard(balls ?? (await ballsOfRound(db, matchId, round)));
  await db.query(
    `UPDATE games SET status = 'finished', result = $3, scores = $4
     WHERE match_id = $1 AND round = $2`,
    [matchId, round, card.result, JSON.stringify(shortScores(card))],
  );
}

// Keeps the database small: only the newest finished games stay.
export async function deleteOldGames(db, matchId, newestFinishedRound) {
  const oldest = newestFinishedRound - FINISHED_GAMES_KEPT;
  for (const table of ['games', 'balls', 'prepared_innings']) {
    await db.query(`DELETE FROM ${table} WHERE match_id = $1 AND round <= $2`, [matchId, oldest]);
  }
}

// Plays complete games at once, so a new server has a match list to show.
// Returns the last seq used.
export async function playHistory(db, { matchId, games, random }) {
  let lastSeq = 0;
  for (let round = 1; round <= games; round += 1) {
    const [team1, team2] = pickTeams(random);
    await startGame(db, matchId, round, [team1.name, team2.name]);

    let target = null;
    for (const innings of [1, 2]) {
      const [battingTeam, bowlingTeam] = innings === 1 ? [team1, team2] : [team2, team1];
      const balls = simulateInnings({ battingTeam, bowlingTeam, random, target });
      const spoken = balls.map((ball) => ({ ...ball, ...commentaryFor(ball) }));
      await insertBalls(db, { matchId, round, innings, firstSeq: lastSeq + 1, balls: spoken });
      lastSeq += balls.length;
      target = balls.reduce((runs, ball) => runs + ball.runs, 0) + 1;
    }
    await finishGame(db, matchId, round);
  }
  return lastSeq;
}
