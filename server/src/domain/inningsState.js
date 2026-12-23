import { BALLS_PER_INNINGS, BALLS_PER_OVER, MAX_WICKETS, runsRan } from './rules.js';

// Who is where at this moment of an innings. The state changes only through
// applyBall, so an innings can also be continued from balls already bowled.
export function startInnings(battingTeam) {
  return {
    battingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    striker: battingTeam.players[0],
    nonStriker: battingTeam.players[1],
    nextBatter: 2, // position in the batting order
    bowler: null,
    bowlerOver: 0, // the over that "bowler" is bowling
    oversByBowler: {},
  };
}

export function applyBall(state, ball) {
  state.runs += ball.runs;
  if (ball.over !== state.bowlerOver) {
    state.bowler = ball.bowler;
    state.bowlerOver = ball.over;
    state.oversByBowler[ball.bowler] = (state.oversByBowler[ball.bowler] ?? 0) + 1;
  }

  if (runsRan(ball) % 2 === 1) swapEnds(state);

  // The new batter goes to the end of whoever is out.
  if (ball.wicket) {
    state.wickets += 1;
    const incoming = state.battingTeam.players[state.nextBatter] ?? null;
    state.nextBatter += 1;
    if (ball.wicket.playerOut === state.striker) state.striker = incoming;
    else state.nonStriker = incoming;
  }

  // A wide or no-ball does not count towards the over.
  if (ball.legal) {
    state.legalBalls += 1;
    if (state.legalBalls % BALLS_PER_OVER === 0) swapEnds(state);
  }
}

function swapEnds(state) {
  [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
}

// target is null in the first innings.
export function inningsIsOver({ runs, wickets, legalBalls }, target) {
  return (
    wickets >= MAX_WICKETS ||
    legalBalls >= BALLS_PER_INNINGS ||
    (target !== null && runs >= target)
  );
}
