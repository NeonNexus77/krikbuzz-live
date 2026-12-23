import { randomDelivery } from './delivery.js';
import { applyBall, inningsIsOver, startInnings } from './inningsState.js';
import { BALLS_PER_OVER, MAX_OVERS_PER_BOWLER } from './rules.js';
import { bowlersOf } from './teams.js';

// Decides a whole innings in advance and returns its balls in order.
// "bowled" are balls that already happened: they are kept and the innings
// carries on after them.
export function simulateInnings({ battingTeam, bowlingTeam, random, target = null, bowled = [] }) {
  const state = startInnings(battingTeam);
  const balls = [];

  for (const ball of bowled) {
    applyBall(state, ball);
    balls.push(ball);
  }

  while (!inningsIsOver(state, target)) {
    let outcome = randomDelivery(random);
    if (target !== null) outcome = stopAtTarget(outcome, target - state.runs);

    const over = Math.floor(state.legalBalls / BALLS_PER_OVER) + 1;
    const { wicketKind, nonStrikerOut, ...scoring } = outcome;
    const playerOut = nonStrikerOut ? state.nonStriker : state.striker;
    const ball = {
      over,
      ball: (state.legalBalls % BALLS_PER_OVER) + 1,
      battingTeam: battingTeam.name,
      bowlingTeam: bowlingTeam.name,
      batter: state.striker,
      nonStriker: state.nonStriker,
      bowler: over === state.bowlerOver ? state.bowler : chooseBowler(state, bowlingTeam, random),
      ...scoring,
      runs: scoring.batterRuns + scoring.extras,
      wicket: wicketKind ? { kind: wicketKind, playerOut } : null,
      legal: scoring.extraType !== 'wide' && scoring.extraType !== 'noball',
    };
    applyBall(state, ball);
    balls.push(ball);
  }
  return balls;
}

// Not the previous over's bowler, and nobody bowls more than 4 overs. With six
// bowlers (24 overs for 20) there is always at least one who is allowed.
function chooseBowler(state, bowlingTeam, random) {
  const allowed = bowlersOf(bowlingTeam).filter(
    (name) => name !== state.bowler && (state.oversByBowler[name] ?? 0) < MAX_OVERS_PER_BOWLER,
  );
  return allowed[Math.floor(random() * allowed.length)];
}

// The match ends the moment the target is reached, so the batters cannot run
// more than is needed, or be run out afterwards. A four or six still counts in full.
function stopAtTarget(outcome, needed) {
  const { extraType, batterRuns, extras } = outcome;
  if (batterRuns + extras < needed) return outcome;

  const result = { ...outcome };
  if (result.wicketKind === 'runout') result.wicketKind = null;
  if (extraType === 'bye' || extraType === 'legbye') {
    if (extras < 4) result.extras = needed;
  } else if (extraType === 'wide') {
    if (extras < 5) result.extras = needed;
  } else if (batterRuns < 4) {
    result.batterRuns = needed - extras; // extras is the no-ball run, or 0
  }
  return result;
}
