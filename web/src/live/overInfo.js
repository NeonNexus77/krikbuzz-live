import { applyBall, startInnings } from '../../../server/src/domain/inningsState.js';
import { nextOver } from '../../../server/src/domain/predictions.js';
import { BALLS_PER_OVER } from '../../../server/src/domain/rules.js';
import { findTeam } from '../../../server/src/domain/teams.js';

// Small calculations from the balls for the scoreboard, feed and predictions.

// The balls of the newest over (also after it has ended, until the next starts).
export function thisOver(balls) {
  const last = balls.at(-1);
  if (!last) return [];
  return balls.filter((b) => b.innings === last.innings && b.over === last.over);
}

// The text on a ball's chip, so colour is never the only sign.
export function chip(ball) {
  if (ball.wicket) return { text: 'W', kind: 'wicket', label: 'wicket' };
  const extra = { wide: 'wd', noball: 'nb', bye: 'b', legbye: 'lb' }[ball.extraType];
  if (extra) {
    const words = { wd: 'wide', nb: 'no-ball', b: 'bye', lb: 'leg bye' }[extra];
    const single = (extra === 'wd' || extra === 'nb') && ball.runs === 1;
    return {
      text: single ? extra : `${ball.runs}${extra}`,
      kind: 'extra',
      label: `${words}, ${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`,
    };
  }
  const boundary = ball.batterRuns === 4 || ball.batterRuns === 6;
  return {
    text: String(ball.runs),
    kind: boundary ? 'boundary' : 'runs',
    label: `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`,
  };
}

// Who is batting now, worked out by the same rules the simulator uses.
export function atCrease(balls) {
  const last = balls.at(-1);
  if (!last) return null;
  const state = startInnings(findTeam(last.battingTeam));
  for (const ball of balls) if (ball.innings === last.innings) applyBall(state, ball);
  return { striker: state.striker, nonStriker: state.nonStriker, bowler: last.bowler };
}

// What the fan is told about when picks for the next over close.
export function lockInfo(balls) {
  const next = nextOver(balls);
  if (!next) return null;
  const last = balls.at(-1);
  if (!last) return { ...next, text: 'Locks with the first ball' };
  if (next.innings !== last.innings) return { ...next, text: 'Locks when the chase starts' };

  const left = BALLS_PER_OVER - thisOver(balls).filter((b) => b.legal).length;
  const text = left === 0 ? 'Locks with the next ball' : `Locks in ${left} ${left === 1 ? 'ball' : 'balls'}`;
  return { ...next, left, text };
}

// Has this over of this game had its first ball?
export function hasStarted({ round, balls }, over) {
  if (round !== over.round) return true; // a new game has begun since
  const last = balls.at(-1);
  if (!last) return false;
  if (last.innings !== over.innings) return last.innings > over.innings;
  return last.over >= over.over;
}

// The ball-by-ball feed, newest first, with a line after each finished over.
export function feedItems(balls) {
  const items = [];
  let runs = 0;
  let wickets = 0;
  let overRuns = 0;
  let innings = 0;

  balls.forEach((ball, i) => {
    if (ball.innings !== innings) {
      innings = ball.innings;
      runs = wickets = overRuns = 0;
    }
    runs += ball.runs;
    overRuns += ball.runs;
    if (ball.wicket) wickets += 1;
    items.push({ type: 'ball', key: ball.seq, ball });

    const next = balls[i + 1];
    const sixth = ball.legal && ball.ball === BALLS_PER_OVER;
    if (sixth || (next && next.innings !== ball.innings)) {
      const score = `${ball.battingTeam} ${runs}/${wickets}`;
      items.push({ type: 'over', key: `over-${ball.seq}`, over: ball.over, runs: overRuns, score });
      overRuns = 0;
    }
  });
  return items.reverse();
}
