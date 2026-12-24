import { finishedRound } from '../domain/requestValues.js';
import { MATCH_ID } from '../sim/engine.js';

// "demo" is the game being played; "demo-12" is finished game 12.
// Returns the row of the games table, or null for anything else.
export async function findGame(recent, id) {
  const games = await recent.games();
  if (id === MATCH_ID) {
    return games.find((game) => game.status === 'live') ?? null;
  }
  const round = finishedRound(MATCH_ID, id);
  return games.find((game) => game.round === round && game.status === 'finished') ?? null;
}
