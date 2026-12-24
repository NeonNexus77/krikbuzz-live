import { inningsJustEnded, overJustEnded } from '../../../server/src/domain/predictions.js';
import { matchScorecard } from '../../../server/src/domain/scorecard.js';

// The pure part of the live feed: what we know, and how each message from the
// server changes it. No network and no React, so it can be tested.

const CHAT_KEPT = 200;

// "match" is the answer of GET /api/matches/demo.
export function startState(match) {
  return {
    round: match.round,
    teams: match.teams,
    lastSeq: match.firstSeq - 1, // ask for this game from its first ball
    expectSeq: match.lastSeq, // the newest ball there was at that moment
    balls: [], // the current game only
    summaries: match.summaries,
    chat: [],
    picks: null, // how many fans picked what for the running over
    overResult: null,
    boardVersion: 0, // goes up when the leaderboard has changed
    settledVersion: 0, // goes up when an over has been scored
    gap: false, // true when a ball was skipped: reconnect from lastSeq
  };
}

// Has the replay caught up? Until then the balls would show an earlier score.
// A game with no ball yet is complete at once.
export function isComplete(state) {
  return state.lastSeq >= state.expectSeq;
}

// Applies a burst of messages and returns the new state, so that React is told
// once per burst and not once per ball.
export function applyMessages(state, messages) {
  const next = { ...state, balls: [...state.balls], gap: false };
  for (const message of messages) apply(next, message);
  return next;
}

function apply(state, message) {
  if (message.type === 'ball') addBall(state, message);
  else if (message.type === 'chat') {
    state.chat = [...state.chat, message.message].slice(-CHAT_KEPT);
  } else if (message.type === 'summary' && message.round === state.round) {
    const others = state.summaries.filter((s) => s.innings !== message.innings);
    state.summaries = [...others, message];
  } else if (message.type === 'predictions') state.picks = message;
  else if (message.type === 'over_result') {
    state.overResult = message;
    state.settledVersion += 1;
  } else if (message.type === 'leaderboard') state.boardVersion += 1;
}

function addBall(state, ball) {
  // Once one ball is missing, the ones after it wait for the replay.
  if (state.gap || ball.seq <= state.lastSeq) return; // we have it already
  if (ball.seq !== state.lastSeq + 1) {
    state.gap = true;
    return;
  }
  state.lastSeq = ball.seq;
  if (ball.round < state.round) return; // from a game that is over
  if (ball.round > state.round) {
    Object.assign(state, { round: ball.round, summaries: [], picks: null, overResult: null });
    state.balls = [];
  }
  if (state.balls.length === 0) state.teams = [ball.battingTeam, ball.bowlingTeam];
  state.balls.push(ball);
}

// After a long time away, the games in between are of no use, and old ones are
// deleted from the server. So jump to the start of the current game. Also takes
// the newest highlights, which have no replay.
export function catchUpWith(state, match) {
  if (match.round > state.round && match.firstSeq - 1 > state.lastSeq) {
    return { ...startState(match), chat: state.chat, boardVersion: state.boardVersion };
  }
  return match.round === state.round ? { ...state, summaries: match.summaries } : state;
}

export function socketAddress(page, since) {
  const protocol = page.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${page.host}/ws?matchId=demo&since=${since}`;
}

// About 0.5 s at first, doubling up to 10 s. The random part stops thousands of
// phones from returning at the same moment after a server restart.
export function reconnectDelay(attempt, random = Math.random) {
  const longest = Math.min(500 * 2 ** attempt, 10_000);
  return Math.round(longest / 2 + random() * (longest / 2));
}

function ballNews(ball) {
  if (ball.wicket) return `Wicket. ${ball.wicket.playerOut} is out.`;
  if (ball.batterRuns === 6) return `Six by ${ball.batter}.`;
  if (ball.batterRuns === 4) return `Four by ${ball.batter}.`;
  return null;
}

// The word to celebrate one ball with on screen, or null for an ordinary one.
export function cheerWord(ball) {
  if (ball.wicket) return 'WICKET';
  if (ball.batterRuns === 6) return 'SIX';
  return ball.batterRuns === 4 ? 'FOUR' : null;
}

// What a screen reader should hear about the change, or null for nothing.
// A single new ball can be worth news. Many at once are a replay, so only the
// score is told.
export function announcement(before, after) {
  const fresh = after.balls.filter((ball) => ball.seq > before.lastSeq);
  if (fresh.length === 0) return null;

  const card = matchScorecard(after.balls);
  const now = card.innings.at(-1);
  const score = `${now.battingTeam} ${now.runs} for ${now.wickets} after ${now.overs} overs.`;
  if (fresh.length > 2) return `Caught up. ${card.result ?? score}`;

  const news = fresh.map(ballNews).filter(Boolean);
  if (card.result) news.push(score, card.result);
  else if (inningsJustEnded(after.balls)) news.push(`Innings over. ${score} Target ${card.target}.`);
  else if (overJustEnded(after.balls)) news.push(`End of over. ${score}`);
  return news.join(' ') || null;
}
