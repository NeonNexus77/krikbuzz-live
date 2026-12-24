import { checkLine } from './checkLine.js';
import { runsRan } from './rules.js';

// Commentary written by code, used when there is no good AI line.

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Picked by over and ball, so the same ball always gets the same line.
const choose = (ball, lines) => lines[(ball.over + ball.ball) % lines.length];

function wicketLine(ball) {
  const { batter, bowler, extraType, extras, batterRuns, runs, wicket } = ball;
  if (wicket.kind === 'runout') {
    const start = choose(ball, [
      `Run out! ${wicket.playerOut} is gone with ${bowler} bowling.`,
      `OUT! ${wicket.playerOut} is run out, with ${bowler} bowling.`,
    ]);
    if (extraType === 'wide') return `${start} It is a wide too: ${plural(extras, 'extra run')}.`;
    if (extraType === 'noball') return `${start} It is a no-ball too: ${plural(runs, 'run')} in all.`;
    if (extraType === 'bye') return `${start} There is also ${plural(extras, 'bye')}.`;
    if (extraType === 'legbye') return `${start} There is also ${plural(extras, 'leg bye')}.`;
    return batterRuns ? `${start} ${batter} adds ${plural(batterRuns, 'run')}.` : start;
  }
  const lines = {
    bowled: [`OUT! ${batter} is bowled by ${bowler}.`, `Wicket! ${batter} is bowled, a breakthrough for ${bowler}.`],
    caught: [`OUT! ${batter} is caught off ${bowler}.`, `Wicket! ${batter} is caught, a breakthrough for ${bowler}.`],
    lbw: [`OUT! ${batter} is lbw to ${bowler}.`, `Wicket! ${batter} is trapped lbw, a breakthrough for ${bowler}.`],
    stumped: [`OUT! ${batter} is stumped off ${bowler}.`, `Wicket! ${batter} is stumped, a breakthrough for ${bowler}.`],
  };
  const line = choose(ball, lines[wicket.kind]);
  return extraType === 'wide' ? `${line} It is a wide too: ${plural(extras, 'extra run')}.` : line;
}

export function readyLine(ball) {
  const { batter, bowler, batterRuns, extras, extraType, wicket } = ball;
  if (wicket) return wicketLine(ball);
  if (extraType === 'wide') {
    return choose(ball, [
      `Wide from ${bowler} to ${batter}: ${plural(extras, 'extra run')}.`,
      `${bowler} bowls a wide, worth ${plural(extras, 'run')}.`,
    ]);
  }
  if (extraType === 'bye' || extraType === 'legbye') {
    const word = extraType === 'bye' ? 'bye' : 'leg bye';
    return choose(ball, [
      `${plural(extras, word)} as ${bowler} bowls to ${batter}.`,
      `${bowler} to ${batter}, and it goes down as ${plural(extras, word)}.`,
    ]);
  }
  if (extraType === 'noball') {
    if (batterRuns === 0) return `No-ball from ${bowler} to ${batter}: 1 extra run.`;
    if (batterRuns === 4) return `No-ball from ${bowler}, and ${batter} hits it for four.`;
    if (batterRuns === 6) return `No-ball from ${bowler}, and ${batter} hits it for six.`;
    return `No-ball from ${bowler}, and ${batter} adds ${plural(batterRuns, 'run')} off the bat.`;
  }

  const lines = {
    0: [`Dot ball from ${bowler} to ${batter}.`, `${bowler} to ${batter}, no run.`, `${batter} faces ${bowler}, and it is a dot ball.`],
    1: [`${batter} takes a single off ${bowler}.`, `1 run for ${batter} off ${bowler}.`, `${bowler} to ${batter}, and that is 1 run.`],
    4: [`FOUR! ${batter} finds the boundary off ${bowler}.`, `${batter} hits ${bowler} for four.`, `4 runs to ${batter} off ${bowler}.`],
    6: [`SIX! ${batter} sends ${bowler} the distance.`, `${batter} hits ${bowler} for six.`, `A maximum for ${batter} off ${bowler}.`],
  }[batterRuns];
  if (lines) return choose(ball, lines);

  const ran = plural(runsRan(ball), 'run');
  return choose(ball, [
    `${batter} picks up ${ran} off ${bowler}.`,
    `${bowler} to ${batter}, and that is ${ran}.`,
    `${batter} adds ${ran} off ${bowler}.`,
  ]);
}

// What is saved with a ball. The AI line is checked once more here, so a line
// can never be attached to a ball it does not fit.
export function commentaryFor(ball, aiLine) {
  return aiLine && checkLine(aiLine, ball)
    ? { commentary: aiLine, commentaryBy: 'ai' }
    : { commentary: readyLine(ball), commentaryBy: 'ready-made' };
}
