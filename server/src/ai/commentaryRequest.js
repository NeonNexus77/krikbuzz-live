import { whyRejected } from '../domain/checkLine.js';
import { checkHighlights, highlightFacts } from '../domain/highlights.js';

// The one request for an innings (a line for every ball and the three highlight
// sentences), and the checks on what comes back.

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// What happened on a ball, in plain words.
function happened(ball) {
  const { batterRuns, extras, extraType, wicket } = ball;
  const parts = [];
  if (wicket) {
    const kind = wicket.kind === 'runout' ? 'run out' : wicket.kind;
    parts.push(`WICKET: ${wicket.playerOut} is out, ${kind}`);
  }
  if (extraType === 'wide') parts.push(`wide, ${plural(extras, 'extra run')}`);
  if (extraType === 'noball') parts.push('no-ball, 1 extra run');
  if (extraType === 'bye') parts.push(plural(extras, 'bye'));
  if (extraType === 'legbye') parts.push(plural(extras, 'leg bye'));
  if (batterRuns) parts.push(`${plural(batterRuns, 'run')} off the bat`);
  return parts.join('; ') || 'dot ball, no run';
}

// The examples name real players; a line copied from them is still checked
// against its own ball, like any other.
const RULES = `You are a lively TV cricket commentator. The teams are invented.
For every ball in BALLS write one exciting sentence in English, 6 to 16 words, and give it the same "i".
Vary the sentences: do not start two lines in a row the same way, use many different verbs and moods, and let wickets, fours and sixes sound big. Sometimes use only the surname.
Good examples of style:
- six: "SIX! Velkar launches Ketkar for a massive maximum!"
- four: "Cracking boundary! Sunvani smashes four off Morrow."
- dot: "A dot ball, Ketkar keeps Velkar quiet."
- one run: "Quick single for Torvik, who keeps the scoreboard moving."
- wicket: "GONE! Morrow strikes and Sunvani has to walk, caught!"
- wide: "Oh dear, Ketkar strays wide and gives away a free run."
Use only the data of that ball. Name only its batter, bowler and the player who is out.
Never mention the type of shot or delivery, its direction, fielders, the crowd, the weather, other balls (no "another", "again", "finally"), history, milestones, the score, the target or the innings.
Never say where the ball goes, and never say an over starts or ends.
Also write "highlights": one sentence for each of the 3 sentences in FACTS, in the same order. Reword it only slightly, keep every name and number in the same order, and add nothing.
Use no markup and no emoji.`;

export function commentaryPrompt(balls, facts) {
  const data = balls.map((ball, i) => ({
    i,
    over: `${ball.over}.${ball.ball}`,
    batter: ball.batter,
    bowler: ball.bowler,
    happened: happened(ball),
  }));
  const sentences = facts.map((fact) => fact.sentence);
  return `${RULES}\n\nBALLS: ${JSON.stringify(data)}\n\nFACTS: ${JSON.stringify(sentences)}`;
}

export const COMMENTARY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    lines: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { i: { type: 'INTEGER' }, line: { type: 'STRING' } },
        required: ['i', 'line'],
      },
    },
    highlights: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['lines', 'highlights'],
};

// Asks each model in turn until one gives a usable answer. Returns { lines,
// highlights, reasons, answer }, or null if none did. A line or highlight that
// is refused is null.
export async function requestInnings(models, balls, options) {
  const facts = highlightFacts(balls);
  const prompt = commentaryPrompt(balls, facts);
  for (const ask of models) {
    if (options.signal?.aborted) break;
    const answer = await ask(prompt, COMMENTARY_SCHEMA, options);
    const { lines, reasons } = checkLines(answer, balls);
    if (!lines.some(Boolean)) continue; // this model failed: try the backup
    return { lines, highlights: checkHighlights(answer.highlights, facts), reasons, answer };
  }
  return null;
}

// Returns one entry per ball: the AI line if it fits, or else null. "reasons"
// counts why lines were refused.
export function checkLines(answer, balls) {
  const lines = balls.map(() => null);
  const reasons = {};
  for (const item of Array.isArray(answer?.lines) ? answer.lines : []) {
    if (!Number.isInteger(item?.i) || !balls[item.i]) continue;
    const ball = balls[item.i];
    const why = whyRejected(item.line, ball);
    if (why) reasons[why] = (reasons[why] ?? 0) + 1;
    else lines[item.i] = item.line;
  }
  return { lines, reasons };
}
