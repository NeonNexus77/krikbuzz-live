import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkLines, commentaryPrompt } from '../src/ai/commentaryRequest.js';
import { checkLine, refusal } from '../src/domain/checkLine.js';
import { checkSentence } from '../src/domain/checkSentence.js';
import { highlightFacts, inningsSummary } from '../src/domain/highlights.js';
import { commentaryFor, readyLine } from '../src/domain/readyLines.js';
import { simulateInnings } from '../src/domain/simulateInnings.js';
import { TEAMS } from '../src/domain/teams.js';
import { seededRandom } from './seeded.js';

// A ball of Neon Otters v Copper Comets. Velkar faces Solanke, Sunvani waits.
function ball(details = {}) {
  const made = {
    over: 4,
    ball: 2,
    battingTeam: 'Neon Otters',
    bowlingTeam: 'Copper Comets',
    batter: 'Arin Velkar',
    nonStriker: 'Bodhi Sunvani',
    bowler: 'Hriday Solanke',
    batterRuns: 0,
    extras: 0,
    extraType: null,
    wicket: null,
    ...details,
  };
  made.runs = made.batterRuns + made.extras;
  made.legal = !['wide', 'noball'].includes(made.extraType);
  return made;
}
const out = (kind, playerOut = 'Arin Velkar') => ({ wicket: { kind, playerOut } });

const DOT = ball();
const ONE = ball({ batterRuns: 1 });
const FOUR = ball({ batterRuns: 4 });
const SIX = ball({ batterRuns: 6 });
const WIDE = ball({ extraType: 'wide', extras: 1 });
const BYES = ball({ extraType: 'bye', extras: 4 });
const BOWLED = ball(out('bowled'));
const CAUGHT = ball(out('caught'));
const RUN_OUT = ball({ batterRuns: 1, ...out('runout', 'Bodhi Sunvani') });

describe('ready-made lines', () => {
  it('pass the check for thousands of simulated balls of every kind', () => {
    const random = seededRandom(4);
    const kinds = new Set();
    let count = 0;
    for (let game = 0; game < 600; game += 1) {
      const battingTeam = TEAMS[game % 6];
      const bowlingTeam = TEAMS[(game + 1 + (game % 5)) % 6];
      const target = game % 2 ? 1 + Math.floor(random() * 150) : null;
      for (const made of simulateInnings({ battingTeam, bowlingTeam, random, target })) {
        const line = readyLine(made);
        assert.ok(checkLine(line, made), `${line}\n${JSON.stringify(made)}`);
        assert.doesNotMatch(line, /\b1 (\w+ )?(runs|byes)\b|\b([02-9]|\d\d) (leg |extra )?(run|bye)\b/);
        const { extraType, wicket } = made;
        kinds.add([extraType, wicket?.kind, wicket && made.batter === wicket.playerOut].join());
        count += 1;
      }
    }
    assert.ok(count > 50_000);
    // Plain balls, every extra, every wicket, and run outs of either batter.
    for (const kind of ['bye,,', 'legbye,,', 'wide,,', 'noball,,', ',bowled,true', ',caught,true',
      ',lbw,true', ',stumped,true', ',runout,true', ',runout,false', 'wide,stumped,true',
      'wide,runout,false', 'noball,runout,true', 'bye,runout,false']) {
      assert.ok(kinds.has(kind), `no ball of kind ${kind}`);
    }
  });

  it('always give the same line for the same ball', () => {
    assert.equal(readyLine(FOUR), readyLine({ ...FOUR }));
    assert.match(readyLine(ball({ batterRuns: 2 })), /2 runs/);
  });

  it('are used when there is no AI line or it does not fit', () => {
    const good = 'Velkar smashes Solanke for six!';
    assert.deepEqual(commentaryFor(SIX, good), { commentary: good, commentaryBy: 'ai' });
    for (const line of [undefined, null, '', 'Velkar smashes Solanke for four!']) {
      assert.deepEqual(commentaryFor(SIX, line), { commentary: readyLine(SIX), commentaryBy: 'ready-made' });
    }
  });
});

describe('checking an AI line', () => {
  const GOOD = [
    [DOT, 'Solanke keeps Velkar quiet, a dot ball.'],
    [DOT, 'Velkar goes without a run this time.'],
    [DOT, 'Solanke bowls to Velkar, no run.'],
    [ONE, 'Velkar takes a single off Solanke.'],
    [ONE, 'Just 1 run for Arin Velkar.'],
    [FOUR, 'FOUR! Velkar finds the boundary off Hriday Solanke.'],
    [SIX, 'SIX! What a hit by Velkar, Solanke can only watch.'],
    [SIX, 'Velkar launches a maximum for the Neon Otters.'],
    [WIDE, "Solanke's wide gives the Otters 1 extra run."],
    [BYES, '4 byes as Solanke looks on.'],
    [BOWLED, 'Gone! Velkar is bowled, a wicket for the Copper Comets.'],
    [BOWLED, 'OUT! Velkar is bowled by Solanke.'],
    [CAUGHT, 'Gone! Velkar is caught, and Solanke strikes.'],
    [RUN_OUT, 'Run out! Sunvani is gone as they try for 1.'],
    [WIDE, 'Oh dear, Solanke strays wide and gives away a free run.'],
    [ONE, 'Quick single for Velkar, who keeps the scoreboard moving.'],
  ];
  const BAD = [
    // the wrong number or event
    [DOT, 'FOUR! Velkar finds the boundary.'],
    [DOT, 'Velkar hits that for four.'], // over 4 must not allow "four"
    [DOT, 'Velkar takes 4 from Solanke.'],
    [DOT, 'Velkar collects a single.'],
    [DOT, 'Velkar scores off Solanke.'],
    [ONE, 'Velkar takes a couple off Solanke.'],
    [ONE, 'A dot ball from Solanke to Velkar.'],
    [ONE, 'No run for Velkar off Solanke.'],
    [ONE, 'Velkar is gone!'],
    [FOUR, 'SIX! Velkar clears them all.'],
    [FOUR, 'Velkar gets 6 runs off Solanke.'],
    [SIX, 'Velkar picks up a double off Solanke.'],
    [SIX, 'That is twenty for Velkar off Solanke.'],
    [DOT, 'A wide from Solanke.'],
    [DOT, 'No-ball from Solanke.'],
    [FOUR, '4 byes off Solanke.'],
    [BYES, 'Velkar smashes 4 runs off Solanke.'],
    [BYES, '4 leg byes off Solanke.'],
    [WIDE, 'Velkar takes 1 run off Solanke.'],
    // wickets
    [DOT, 'Velkar is out!'],
    [BOWLED, 'Solanke beats Velkar all ends up.'],
    [BOWLED, 'Velkar is caught off Solanke.'],
    [BOWLED, 'Velkar is not out, says everyone.'],
    [BOWLED, 'Solanke is out, bowled by Velkar.'],
    [RUN_OUT, 'Run out! Velkar is gone.'],
    [RUN_OUT, 'Velkar is run out while Sunvani watches.'],
    [RUN_OUT, 'OUT! Solanke strikes and Sunvani is run out.'],
    // names
    [DOT, 'Mallick keeps quiet against Solanke.'],
    [DOT, 'Sunvani defends against Solanke.'], // the non-striker did nothing
    [DOT, 'Velkar faces Rennick.'],
    [DOT, 'Velkar faces the Monsoon Mantas attack.'],
    [DOT, 'Velkar blocks it like Kohli would.'],
    [DOT, 'Solanke faces a dot ball from Velkar.'],
    [ONE, 'Solanke takes a single off Velkar.'],
    [SIX, 'Velkar hits a six for the Copper Comets.'], // the wrong team
    // where in the over, and shots
    [DOT, 'Dot ball to finish the over from Solanke to Velkar.'],
    [DOT, 'Solanke starts with a tight dot ball to Velkar.'],
    [DOT, 'Solanke ends the over with a dot ball to Velkar.'],
    [DOT, 'A dot ball from Solanke to begin.'],
    [ONE, 'Velkar pushes for a single off Solanke.'],
    [ONE, 'A single pushed by Velkar.'],
    // the prompt's examples copied onto the wrong ball
    [ball({ extraType: 'legbye', extras: 1 }), 'Quick single for Velkar, who keeps the scoreboard moving.'],
    [ball({ extraType: 'wide', extras: 5 }), 'Oh dear, Solanke strays wide and gives away a free run.'],
    [DOT, 'Velkar has to walk.'],
    [BOWLED, 'Gone! Solanke has to walk, bowled!'],
    // invented details
    [DOT, 'Velkar defends solidly against Solanke.'],
    [DOT, 'Solanke beats Velkar.'],
    [FOUR, 'Velkar drives Solanke through the covers for four.'],
    [FOUR, 'Velkar pulls it to midwicket for four.'],
    [SIX, 'Velkar sends it over long-on for six.'],
    [SIX, 'The crowd goes wild as Velkar hits six.'],
    [SIX, 'Velkar hits his third six off Solanke.'],
    [SIX, 'Velkar brings up fifty with a six.'],
    [SIX, 'Velkar hits another six off Solanke.'],
    [SIX, 'A record six for Velkar.'],
    [DOT, 'A slip catch goes begging off Velkar.'],
    [DOT, 'Velkar nearly gets out to Solanke.'],
    [DOT, "Solanke doesn't give Velkar anything."],
    // shape
    [DOT, ''],
    [DOT, 'Dot'],
    [DOT, 'Velkar waits. '.repeat(20)],
    [DOT, 'Velkar waits.\nSolanke bowls.'],
    [DOT, '**Velkar** waits.'],
    [DOT, 'Velkar waits, see www.example.com'],
    [DOT, 'Velkar ने कोई रन नहीं लिया'],
    [DOT, 42],
  ];

  it('accepts true lines', () => {
    for (const [made, line] of GOOD) assert.ok(checkLine(line, made), line);
  });

  it('refuses wrong numbers, names, events and invented details', () => {
    for (const [made, line] of BAD) assert.ok(!checkLine(line, made), String(line));
  });

  it('refuses invented shots and ways of batting', () => {
    const lines = [
      'slashes Solanke away', 'works Solanke away', 'is clipped for a single', 'pushes it for one',
      'guides it for a single', 'taps a single', 'steers a single', 'whips a single', 'carves a single',
      'swats a single', 'paddles a single', 'tucks a single away', 'turns it away for one',
    ];
    for (const words of lines) assert.ok(!checkLine(`Velkar ${words} off Solanke.`, ONE), words);
    assert.ok(!checkLine('Solid defence from Velkar against Solanke.', DOT));
    assert.ok(!checkLine('Solanke traps Velkar with a dot ball.', DOT));
    assert.ok(!checkLine('OUT! Velkar is caught behind off Solanke.', CAUGHT));
  });

  it('accepts harmless true wordings', () => {
    assert.ok(checkLine('CRACKING BOUNDARY! Velkar hits Solanke to the fence.', FOUR));
    assert.ok(checkLine('FOUR MORE! Velkar smashes Solanke to the rope.', FOUR));
    assert.ok(!checkLine('SIX! Velkar smashes Solanke to the rope.', SIX));
    assert.ok(checkLine('A dot ball bowled by Solanke to Velkar.', DOT));
    assert.ok(checkLine('Velkar gets zero runs from Solanke.', DOT) === false); // "gets"
    assert.ok(checkLine('Solanke keeps Velkar to zero runs.', DOT));
    assert.ok(!checkLine('A dot ball and Velkar is bowled.', DOT));
  });

  it('does not give the batter the runs of a wide', () => {
    assert.ok(checkLine('Solanke strays wide and gives away a free run.', WIDE));
    assert.ok(!checkLine('A wide from Solanke gifts Velkar a run.', WIDE));
    assert.ok(!checkLine('Solanke bowls a wide, extra run to Velkar.', WIDE));
  });

  it('says which word was wrong', () => {
    assert.deepEqual(refusal('Velkar pushes Solanke for one.', ONE), { why: 'invented detail', word: 'pushes' });
    assert.deepEqual(refusal('Velkar takes two off Solanke.', ONE), { why: 'number', word: 'two' });
    assert.deepEqual(refusal('Velkar takes one off Morrow.', ONE), { why: 'name', word: 'morrow' });
    assert.deepEqual(refusal('Velkar is caught off Solanke.', DOT), { why: 'event', word: 'caught' });
    assert.equal(refusal('Velkar takes one off Solanke.', ONE), null);
  });

  it('does not mistake one word for another', () => {
    assert.ok(checkLine('Solanke bowls, Velkar is without a run.', DOT)); // bowls, without
    assert.ok(checkLine('Six! Velkar strikes it from the 4.2 ball.', SIX));
    assert.ok(!checkLine('A sixth ball six for Velkar.', SIX));
  });

  it('keeps the good lines of an answer and only counts the rest', () => {
    const answer = {
      lines: [
        { i: 0, line: 'Velkar waits against Solanke.' },
        { i: 1, line: 'Velkar hits a six!' },
        { i: 7, line: 'Velkar waits.' },
        null,
        { i: 'constructor', line: 'Velkar waits.' },
      ],
    };
    const { lines, reasons } = checkLines(answer, [DOT, ONE, DOT]);
    assert.deepEqual(lines, ['Velkar waits against Solanke.', null, null]);
    assert.deepEqual(reasons, { number: 1 });
    assert.deepEqual(checkLines({ lines: 'x' }, [DOT]).lines, [null]);
    assert.deepEqual(checkLines(null, [DOT]).lines, [null]);
  });

  it('sends the model only this innings, ball by ball', () => {
    const prompt = commentaryPrompt([DOT, RUN_OUT], highlightFacts([DOT, RUN_OUT]));
    assert.match(prompt, /Never say where the ball goes/);
    assert.match(prompt, /never write: start, begin/);
    const data = JSON.parse(prompt.split('BALLS: ')[1].split('\n')[0]);
    assert.deepEqual(data, [
      {
        i: 0,
        over: '4.2',
        batter: 'Arin Velkar',
        bowler: 'Hriday Solanke',
        happened: 'dot ball, no run',
        startWith: "the batter's surname",
      },
      {
        i: 1,
        over: '4.2',
        batter: 'Arin Velkar',
        bowler: 'Hriday Solanke',
        happened: 'WICKET: Bodhi Sunvani is out, run out; 1 run off the bat',
        startWith: "the bowler's surname",
      },
    ]);
  });
});

describe('innings highlights', () => {
  const balls = [FOUR, SIX, ball({ batterRuns: 1, bowler: 'Ekansh Morrow' }), BOWLED];
  const ready = [
    'Neon Otters scored 11 runs for 1 wicket in 0.4 overs.',
    'Arin Velkar scored 11 runs from 4 balls.',
    'Hriday Solanke took 1 wicket and conceded 10 runs.',
  ];

  it('are three sentences made by code', () => {
    assert.deepEqual(highlightFacts(balls).map((f) => f.sentence), ready);
    assert.equal(highlightFacts([FOUR, SIX])[2].sentence, 'Over 4 brought 10 runs.');
    assert.deepEqual(inningsSummary(1, balls, null), { innings: 1, highlights: ready, by: 'ready-made' });
  });

  it('take an AI wording only if it keeps its own names and numbers', () => {
    const ai = [
      'The Neon Otters made 11 runs for 1 wicket in 0.4 overs.',
      'Arin Velkar smashed 11 runs from 4 balls.',
      'Hriday Solanke claimed 1 wicket and conceded 10 runs.',
    ];
    assert.deepEqual(inningsSummary(2, balls, ai), {
      innings: 2,
      highlights: [ai[0], ai[1], ai[2]],
      by: 'ai',
    });
    const bad = [
      'Neon Otters made 11 runs for 1 wicket in 0.4 overs, a record.',
      'Arin Velkar scored 4 runs from 11 balls.', // swapped
      'Ekansh Morrow took 1 wicket and conceded 10 runs.', // wrong name
    ];
    assert.deepEqual(inningsSummary(1, balls, bad), { innings: 1, highlights: ready, by: 'ready-made' });
    assert.equal(inningsSummary(1, balls, [ai[0], 'x', 7]).by, 'mixed');
  });

  it('refuse changed meanings', () => {
    const fact = 'Arin Velkar scored 11 runs from 4 balls.';
    for (const wording of [
      'Arin Velkar did not score 11 runs from 4 balls.',
      'Arin Velkar scored 11 balls from 4 runs.',
      'Arin Velkar scored 11 runs from 4 balls, the most.',
      'Arin Velkar scored 11 runs from 4 balls to win.',
      'Arin Velkar conceded 11 runs from 4 balls.',
      'Arin Velkar scored eleven runs from four balls, two sixes.',
      'Velkar and Sunvani scored 11 runs from 4 balls.',
      'Arin Velkar scored 11 runs.',
    ]) {
      assert.ok(!checkSentence(wording, fact), wording);
    }
    assert.ok(checkSentence('Arin Velkar made eleven runs from four balls.', fact));
    assert.ok(!checkSentence('A wicket has fallen.', 'No wicket has fallen yet.'));
  });
});
