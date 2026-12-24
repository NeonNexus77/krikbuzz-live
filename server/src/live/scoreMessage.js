import { nextOver } from '../domain/predictions.js';
import { matchScorecard } from '../domain/scorecard.js';

// The short scorecard sent over the WebSocket, from all balls of one game.
// It has no "seq" field, so nobody can mistake it for a ball.
export function scoreMessage(balls) {
  const card = matchScorecard(balls);
  const now = card.innings.at(-1); // the innings being played
  return {
    type: 'score',
    round: balls[0].round,
    innings: card.innings.length,
    battingTeam: now.battingTeam,
    runs: now.runs,
    wickets: now.wickets,
    overs: now.overs,
    runRate: now.runRate,
    target: card.target,
    runsNeeded: card.runsNeeded,
    result: card.result,
    nextOver: nextOver(balls), // the first over fans can still predict
  };
}
