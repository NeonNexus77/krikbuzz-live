import { findTeam } from '../../../server/src/domain/teams.js';

// The last live score, kept on this device for when there is no network. Only
// what everybody can see: balls, teams and highlights. No login, chat or picks.

const KEY = 'krikbuzz-last-game';
const FORMAT = 1; // change it if the saved shape changes: old saves are ignored
const MAX_CHARS = 500_000; // a whole game is far smaller

// Returns the text to save, or null if it is too large to be right.
export function packGame({ round, teams, balls, summaries }, savedAt) {
  const text = JSON.stringify({ format: FORMAT, savedAt, round, teams, balls, summaries });
  return text.length <= MAX_CHARS ? text : null;
}

const isBall = (ball, round) =>
  ball?.round === round &&
  (ball.innings === 1 || ball.innings === 2) &&
  Boolean(findTeam(ball.battingTeam)) &&
  typeof ball.batter === 'string' &&
  typeof ball.bowler === 'string' &&
  Number.isFinite(ball.runs);

// Returns { savedAt, state } or null. Anything unexpected counts as nothing
// saved: a broken save must never break the page.
export function unpackGame(text) {
  if (typeof text !== 'string' || text.length > MAX_CHARS) return null;
  try {
    const { format, savedAt, round, teams, balls, summaries } = JSON.parse(text);
    const fine =
      format === FORMAT &&
      Number.isFinite(savedAt) &&
      Number.isInteger(round) &&
      teams.length === 2 &&
      teams.every(findTeam) &&
      balls.every((ball) => isBall(ball, round)) &&
      summaries.every((s) => Array.isArray(s.highlights));
    if (!fine) return null;
    return { savedAt, state: { round, teams, balls, summaries, chat: [], picks: null } };
  } catch {
    return null;
  }
}

// Storage can be blocked or full. Then there is simply no saved score.
export function loadGame(storage = () => localStorage) {
  try {
    return unpackGame(storage().getItem(KEY));
  } catch {
    return null;
  }
}

export function storeGame(state, savedAt, storage = () => localStorage) {
  const text = packGame(state, savedAt);
  if (!text) return;
  try {
    storage().setItem(KEY, text);
  } catch {
    // see above
  }
}

// "6:42 PM", with the date in front if that was not today.
export function savedTime(savedAt, now = Date.now()) {
  const then = new Date(savedAt);
  const time = then.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (then.toDateString() === new Date(now).toDateString()) return time;
  return `${then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
}
