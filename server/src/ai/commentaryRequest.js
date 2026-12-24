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
// against its own ball, like any other. The banned words are the ones the
// checker refuses most often.
export const LINE_RULES = `You are a lively TV cricket commentator. The teams are invented.
For every ball in BALLS write one exciting sentence in English, 6 to 16 words, and give it the same "i".
Make the lines sound different from each other, and start each line with what its "startWith" says. Mostly use only surnames, and never write "the batter" or "the bowler". Never write "to" before the bowler's name. Let wickets, fours and sixes sound big.
Never write the same sentence pattern more than twice. The examples only show the style: do not keep copying them.
- six: "SIX! Velkar launches Ketkar for a massive maximum!" / "That is huge from Velkar, six off Ketkar!"
- four: "Cracking boundary! Sunvani smashes four off Morrow." / "Four more! Morrow is made to pay by Sunvani."
- dot: "A dot ball, Ketkar keeps Velkar quiet." / "Nothing doing for Sunvani as Duvane holds firm." / "Morrow gives nothing away to Torvik."
- one run: "Quick single for Torvik, who keeps the scoreboard moving." / "Just the one for Torvik against Morrow." / "Morrow to Torvik, and they settle for one."
- wicket: "GONE! Morrow strikes and Sunvani has to walk, caught!"
- wide: "Oh dear, Ketkar strays wide and gives away a free run."
Use only the data of that ball. Name only its batter, bowler and the player who is out.
Verbs for runs: takes, picks up, adds, collects. For a four or six also: hits, smashes, cracks, launches, blasts, thumps, slams.
You do not know how the ball was bowled or played, so never write: push, clip, slash, work, guide, tap, steer, whip, carve, swat, paddle, tuck, turn, nudge, punch, drive, cut, pull, sweep, flick, hook, loft, block, defend, beat, miss, edge.
Also never write: start, begin, open, end, finish, complete, wrap, close, again, another, once more, still, finally, not, cannot, denies.
For a dot ball never write "runs", "finds", "gets" or "traps".
Wides, no-balls, byes and leg byes are extras, not the batter's runs: never say a wide gives the batter a run.
Never say where the ball goes (no stands, crowd, gap or field), and never mention fielders, the weather, other balls, history, milestones, the score, the target, the innings or the match.
Use no markup and no emoji.`;

const HIGHLIGHT_RULE = `Also write "highlights": one sentence for each of the 3 sentences in FACTS, in the same order. Reword it only slightly, keep every name and number in the same order, and add nothing.`;

// Asked of the balls in turn: left to itself the model writes nearly every
// single and dot ball the same way.
const STARTS = [
  "the batter's surname",
  "the bowler's surname",
  'a short cry that suits this ball (no praise for the bowler after a wide, nothing "big" for 1 to 3 runs)',
  'what happened, such as "Just one", "A dot" or "Four"',
];

// The balls as the model sees them; "i" is the ball's place in the innings.
export const ballData = (ball, i) => ({
  i,
  over: `${ball.over}.${ball.ball}`,
  batter: ball.batter,
  bowler: ball.bowler,
  happened: happened(ball),
  startWith: STARTS[i % STARTS.length],
});

export function commentaryPrompt(balls, facts) {
  const data = JSON.stringify(balls.map(ballData));
  const sentences = facts.map((fact) => fact.sentence);
  return `${LINE_RULES}\n${HIGHLIGHT_RULE}\n\nBALLS: ${data}\n\nFACTS: ${JSON.stringify(sentences)}`;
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
// highlights, reasons, answer, ask }, or null if none did. A line or highlight
// that is refused is null. "ask" is the model that answered.
export async function requestInnings(models, balls, options) {
  const facts = highlightFacts(balls);
  const prompt = commentaryPrompt(balls, facts);
  for (const ask of models) {
    if (options.signal?.aborted) break;
    const answer = await ask(prompt, COMMENTARY_SCHEMA, options);
    const { lines, reasons } = checkLines(answer, balls);
    if (!lines.some(Boolean)) continue; // this model failed: try the backup
    const highlights = checkHighlights(answer.highlights, facts);
    return { lines, highlights, reasons, answer, ask };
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
