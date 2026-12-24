import { refusal } from '../domain/checkLine.js';
import { ballData, checkLines, COMMENTARY_SCHEMA, LINE_RULES } from './commentaryRequest.js';

// The second try: the balls whose line was refused or missing are sent once
// more, with what was wrong, and the new lines are checked the same way.

const PROBLEMS = {
  shape: () => 'it was not one plain English sentence of at most 160 characters',
  name: (word) => `"${word}" is not a name on this ball`,
  number: (word) => `"${word}" is not a number of runs on this ball`,
  event: (word) =>
    word ? `"${word}" does not fit what happened` : 'it did not say what happened (wicket or bye)',
  role: () => 'it gave the action to the wrong player',
  'invented detail': (word) => `"${word}" is banned: it is not in the data`,
};

function problemOf(line, ball) {
  if (typeof line !== 'string') return 'no line was given';
  const { why, word } = refusal(line, ball);
  return PROBLEMS[why](word);
}

export function correctionPrompt(balls, first) {
  const data = [];
  for (const [i, ball] of balls.entries()) {
    if (first.lines[i]) continue;
    const line = first.answer.lines?.find((item) => item?.i === i)?.line;
    data.push({ ...ballData(ball, i), refused: line, problem: problemOf(line, ball) });
  }
  return `${LINE_RULES}
These balls need a new line. "refused" is the line that was not accepted and "problem" says why.
Write a new, simple and safe sentence for each, without that mistake.

BALLS: ${JSON.stringify(data)}`;
}

const SCHEMA = {
  type: 'OBJECT',
  properties: { lines: COMMENTARY_SCHEMA.properties.lines },
  required: ['lines'],
};

// One request. Returns the first answer's lines with the corrected ones filled
// in (a line already accepted is never changed), and how many were corrected.
export async function correctLines(ask, balls, first, options) {
  const answer = await ask(correctionPrompt(balls, first), SCHEMA, options);
  const { lines: retried } = checkLines(answer, balls);
  const lines = first.lines.map((line, i) => line ?? retried[i]);
  const corrected = lines.filter(Boolean).length - first.lines.filter(Boolean).length;
  return { lines, corrected };
}
