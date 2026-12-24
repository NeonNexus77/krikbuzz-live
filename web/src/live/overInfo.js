import { applyBall, startInnings } from '../../../server/src/domain/inningsState.js';
import { bucketOf, nextOver, overJustEnded } from '../../../server/src/domain/predictions.js';
import { BALLS_PER_OVER, OVERS_PER_INNINGS } from '../../../server/src/domain/rules.js';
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
  const boundary = { 4: 'four', 6: 'six' }[ball.batterRuns];
  return {
    text: String(ball.runs),
    kind: boundary ?? 'runs',
    label: `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`,
  };
}

// For the chart: every over of the innings being played, with its runs (extras
// too) and wickets. Overs not bowled yet are there as empty places.
export function runsPerOver(balls) {
  const innings = balls.at(-1)?.innings;
  const running = balls.length > 0 && !overJustEnded(balls) ? balls.at(-1).over : null;
  return Array.from({ length: OVERS_PER_INNINGS }, (_, i) => {
    const over = i + 1;
    const inOver = balls.filter((b) => b.innings === innings && b.over === over);
    return {
      over,
      runs: inOver.reduce((sum, b) => sum + b.runs, 0),
      wickets: inOver.filter((b) => b.wicket).length,
      bowled: inOver.length > 0,
      running: over === running,
    };
  });
}

// Who is batting now, worked out by the same rules the simulator uses.
export function atCrease(balls) {
  const last = balls.at(-1);
  if (!last) return null;
  const state = startInnings(findTeam(last.battingTeam));
  for (const ball of balls) if (ball.innings === last.innings) applyBall(state, ball);
  return { striker: state.striker, nonStriker: state.nonStriker, bowler: last.bowler };
}

// "over 4", or "over 4 of the chase" in the second innings.
export function overName({ innings, over }) {
  return innings === 2 ? `over ${over} of the chase` : `over ${over}`;
}

// The over the page can only show, never take picks for: the one being bowled,
// or between overs the one just finished. Null before the first ball.
export function lockedOver(balls) {
  const last = balls.at(-1);
  if (!last) return null;
  const runs = thisOver(balls).reduce((sum, b) => sum + b.runs, 0);
  const { innings, over } = last;
  return { innings, over, running: !overJustEnded(balls), runs, bucket: bucketOf(runs) };
}

// The over that is open for picks, and when it closes. Null if none is left.
export function openOver(balls) {
  const next = nextOver(balls);
  if (!next) return null;
  const locked = lockedOver(balls);
  // The heading names the over, so these lines can be short.
  const open = (text, urgent = false) => ({ ...next, text, urgent });

  if (!locked) return open('Locks with the first ball');
  if (next.innings !== locked.innings) {
    return open(locked.running ? 'Locks when the chase starts' : 'Locks with its first ball');
  }
  if (!locked.running) return open('Locks with the next ball', true);
  const left = BALLS_PER_OVER - thisOver(balls).filter((b) => b.legal).length;
  return open(`Locks in ${left} ${left === 1 ? 'ball' : 'balls'}`, left <= 2);
}

// May a pick for "target", tapped earlier, still be sent? The server is asked
// for an innings and an over only, so a pick held up by the login box must not
// land in a new game that has started since.
export function stillOpen({ round, balls }, target) {
  if (round !== target.round || !nextOver(balls)) return false;
  const last = balls.at(-1);
  if (!last) return true;
  if (last.innings !== target.innings) return last.innings < target.innings;
  return last.over < target.over;
}

// The last word of a row in the list of recent picks: where that over stands.
// "balls" are those of the pick's own game.
export function pickState(pick, balls) {
  if (pick.status === 'void') return 'Not bowled';
  if (pick.status === 'scored') return `${pick.points} pts`;

  const same = (o) => o && o.innings === pick.innings && o.over === pick.over;
  const locked = lockedOver(balls);
  if (same(locked) && locked.running) return 'Live';
  if (same(nextOver(balls))) return 'Next';
  const bowled = balls.some((b) => b.innings === pick.innings && b.over === pick.over);
  return bowled ? 'Waiting' : 'Later'; // the points are on their way, or a far over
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
