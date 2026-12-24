import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answerQuestion } from '../src/ai/answerQuestion.js';
import { questionFits } from '../src/ai/askPrompts.js';
import { keywordStat } from '../src/domain/askKeywords.js';
import { statSentence } from '../src/domain/askStats.js';
import { applyBall, startInnings } from '../src/domain/inningsState.js';
import { CANNOT } from '../src/domain/refusal.js';
import { matchScorecard } from '../src/domain/scorecard.js';
import { simulateInnings } from '../src/domain/simulateInnings.js';
import { findTeam } from '../src/domain/teams.js';
import { seededRandom } from './seeded.js';

const PLAYING = ['Neon Otters', 'Copper Comets'];
const [OTTERS, COMETS] = PLAYING.map(findTeam);

// One innings written by hand. Each over is [bowler, balls]. A ball is runs off
// the bat, 'W' (bowled), 'wd', 'nb' or 'lb' (one leg bye).
function play(innings, team, overs) {
  const state = startInnings(team);
  return overs.flatMap(([bowler, codes], index) =>
    codes.map((code) => {
      const extraType = { wd: 'wide', nb: 'noball', lb: 'legbye' }[code] ?? null;
      const batterRuns = typeof code === 'number' ? code : 0;
      const extras = extraType ? 1 : 0;
      const ball = {
        innings,
        over: index + 1,
        ball: (state.legalBalls % 6) + 1,
        battingTeam: team.name,
        bowlingTeam: PLAYING.find((name) => name !== team.name),
        batter: state.striker,
        nonStriker: state.nonStriker,
        bowler,
        batterRuns,
        extras,
        extraType,
        runs: batterRuns + extras,
        wicket: code === 'W' ? { kind: 'bowled', playerOut: state.striker } : null,
        legal: extraType !== 'wide' && extraType !== 'noball',
      };
      applyBall(state, ball);
      return ball;
    }),
  );
}

const say = (balls, stat, params = {}) =>
  statSentence({ stat, params }, { balls, teams: PLAYING, card: matchScorecard(balls) });

// Partnerships: 11 runs from 5 balls (ended by a wicket), then 6 from 7.
const FIRST_OVER = ['Hriday Solanke', [4, 0, 'wd', 6, 0, 'W', 0]];
const SECOND_OVER = ['Ekansh Morrow', [1, 'lb', 4, 0, 0, 0]];
const GAME = play(1, OTTERS, [FIRST_OVER, SECOND_OVER]);

describe('more stats: by hand', () => {
  it('counts dot balls', () => {
    assert.equal(say(GAME, 'dotBalls'), 'There have been 7 dot balls in this match.');
    assert.equal(say(GAME, 'dotBalls', { innings: 1 }), 'There have been 7 dot balls in the first innings.');
    assert.equal(
      say(GAME, 'dotBalls', { player: 'Hriday Solanke' }),
      'Hriday Solanke of Copper Comets has bowled 4 dot balls.',
    );
    assert.equal(
      say(GAME, 'dotBalls', { player: 'Arin Velkar' }),
      'Arin Velkar of Neon Otters has faced 3 dot balls.',
    );
    assert.equal(say(GAME, 'dotBalls', { player: 'Lokit Marado' }), 'Lokit Marado has not batted or bowled yet.');
    assert.equal(say(GAME, 'dotBalls', { team: 'Neon Otters' }), 'Neon Otters have faced 7 dot balls while batting.');
    assert.equal(say(GAME, 'dotBalls', { team: 'Copper Comets' }), 'Copper Comets have bowled 7 dot balls while bowling.');
    assert.equal(say(GAME, 'dotBalls', { innings: 2 }), 'That innings has not started yet.');
  });

  it('finds the biggest and the current partnership', () => {
    assert.equal(
      say(GAME, 'partnership'),
      'The biggest partnership so far is 11 runs from 5 balls, by Arin Velkar and Bodhi Sunvani for Neon Otters in the first innings.',
    );
    assert.equal(
      say(GAME, 'currentPartnership'),
      'The current partnership for Neon Otters is 6 runs from 7 balls, between Kavan Torvik and Bodhi Sunvani.',
    );
    assert.equal(
      say(GAME, 'currentPartnership', { team: 'Copper Comets' }),
      'Copper Comets are not batting now. That innings has not started yet.',
    );
    assert.equal(say(GAME, 'currentPartnership', { innings: 2 }), 'That innings has not started yet.');
  });

  it('handles no wicket, a tie, a new pair and an innings just started', () => {
    const noWicket = play(1, OTTERS, [['Hriday Solanke', [1, 2]]]);
    assert.match(say(noWicket, 'partnership'), /is 3 runs from 2 balls/);
    assert.match(say(noWicket, 'currentPartnership'), /is 3 runs from 2 balls/);

    const tie = play(1, OTTERS, [['Hriday Solanke', [4, 'W', 4]]]);
    assert.equal(
      say(tie, 'partnership'),
      'The biggest partnerships so far, with 4 runs each: Arin Velkar and Bodhi Sunvani for Neon Otters in the first innings, from 2 balls; ' +
        'Kavan Torvik and Bodhi Sunvani for Neon Otters in the first innings, from 1 ball.',
    );

    const newPair = play(1, OTTERS, [['Hriday Solanke', [4, 'W']]]);
    assert.match(say(newPair, 'currentPartnership'), /is 0 runs from 0 balls, between Kavan Torvik and Bodhi Sunvani/);

    const allOut = play(1, OTTERS, [['Hriday Solanke', Array(6).fill('W')], ['Ekansh Morrow', Array(4).fill('W')]]);
    assert.equal(say(allOut, 'partnership'), 'No partnership has scored a run yet.');
    assert.match(say(allOut, 'currentPartnership'), /innings break/);

    assert.match(say(allOut, 'currentPartnership', { innings: 1 }), /break\. No partnership has scored/);

    const started = [...allOut, ...play(2, COMETS, [['Tavish Kellor', [0]]])];
    assert.match(say(started, 'currentPartnership'), /for Copper Comets is 0 runs from 1 ball,/);
    assert.equal(say(started, 'lastOvers'), 'No over has been completed yet in the second innings.');
  });

  it('adds up the last overs, and says how many there were', () => {
    assert.equal(
      say(GAME, 'lastOvers'),
      'Only 2 overs have been completed in the first innings: in overs 1 to 2, Neon Otters scored 17 runs and lost 1 wicket.',
    );
    assert.equal(
      say(GAME, 'lastOvers', { last: 2 }),
      'In the last 2 completed overs of the first innings, overs 1 to 2, Neon Otters scored 17 runs and lost 1 wicket.',
    );
    assert.equal(
      say(GAME, 'lastOvers', { last: 1 }),
      'In the last completed over of the first innings, over 2, Neon Otters scored 6 runs and lost 0 wickets.',
    );
    // An over that is being bowled is not counted.
    const third = [...GAME, ...play(1, OTTERS, [FIRST_OVER, SECOND_OVER, ['Hriday Solanke', [6]]]).slice(-1)];
    assert.match(say(third, 'lastOvers', { last: 1 }), /over 2, Neon Otters scored 6 runs/);
  });
});

// A second, separate way of working out the same figures.
function expected(balls) {
  const partnerships = [];
  let runsBefore = 0;
  let facedBefore = 0;
  let runs = 0;
  let faced = 0;
  for (const ball of balls) {
    runs += ball.batterRuns + ball.extras;
    faced += ball.extraType === 'wide' ? 0 : 1;
    if (ball.wicket || ball === balls.at(-1)) {
      partnerships.push({ runs: runs - runsBefore, balls: faced - facedBefore });
      [runsBefore, facedBefore] = [runs, faced];
    }
  }
  const legal = balls.filter((b) => b.legal);
  return {
    dots: legal.length - legal.filter((b) => b.batterRuns + b.extras > 0).length,
    best: Math.max(...partnerships.map((p) => p.runs)),
    partnerships,
    current: balls.at(-1).wicket ? { runs: 0, balls: 0 } : partnerships.at(-1),
  };
}

function expectedOvers(balls, last, isOver) {
  const legal = balls.filter((b) => b.legal).length;
  const completed = isOver ? balls.at(-1).over : Math.floor(legal / 6);
  const inside = balls.filter((b) => b.over <= completed && b.over > completed - last);
  return {
    completed,
    runs: inside.reduce((total, b) => total + b.batterRuns + b.extras, 0),
    wickets: inside.filter((b) => b.wicket).length,
  };
}

describe('more stats: seeded simulated games', () => {
  it('agree with a separate calculation, at many moments of 40 games', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = seededRandom(seed);
      const first = simulateInnings({ battingTeam: OTTERS, bowlingTeam: COMETS, random });
      const target = first.reduce((total, b) => total + b.runs, 0) + 1;
      const second = simulateInnings({ battingTeam: COMETS, bowlingTeam: OTTERS, random, target });

      for (const [innings, list] of [[1, first], [2, second]]) {
        const all = list.map((ball) => ({ ...ball, innings }));
        const before = innings === 1 ? [] : first.map((ball) => ({ ...ball, innings: 1 }));
        for (let size = 1; size <= all.length; size += 1 + (size % 7)) {
          const balls = all.slice(0, size);
          const match = [...before, ...balls];
          const isOver = size === all.length;
          const want = expected(balls);
          const where = `seed ${seed}, innings ${innings}, ball ${size}`;
          const params = { innings };

          assert.match(say(match, 'dotBalls', params), new RegExp(` ${want.dots} dot balls?`), where);
          if (want.best > 0) {
            const text = say(match, 'partnership', params);
            assert.match(text, new RegExp(`(is|with) ${want.best} runs?`), where);
            const best = want.partnerships.filter((p) => p.runs === want.best);
            const said = [...text.matchAll(/from (\d+) balls?/g)].map((m) => Number(m[1]));
            assert.deepEqual(said, best.map((p) => p.balls), where);
          }
          if (!isOver) {
            const text = say(match, 'currentPartnership');
            const found = /is (\d+) runs? from (\d+) balls?/.exec(text);
            assert.deepEqual([Number(found[1]), Number(found[2])], [want.current.runs, want.current.balls], where);
          }
          for (const last of [1, 5]) {
            const overs = expectedOvers(balls, last, isOver);
            const text = say(match, 'lastOvers', { last, innings });
            if (overs.completed === 0) assert.match(text, /^No over/, where);
            else {
              const found = /scored (\d+) runs? and lost (\d+) wickets?/.exec(text);
              assert.deepEqual([Number(found[1]), Number(found[2])], [overs.runs, overs.wickets], where);
            }
          }
        }
      }
    }
  });
});

describe('more stats: the words of the question', () => {
  const picked = (question) => keywordStat(question, PLAYING);

  it('understands English and Hinglish', () => {
    for (const [question, stat, params = {}] of [
      ['How many dot balls?', 'dotBalls'],
      ['kitne dot ball hue', 'dotBalls'],
      ['dots by Morrow', 'dotBalls', { player: 'Ekansh Morrow' }],
      ['Morrow ne kitne dot ball dale', 'dotBalls', { player: 'Ekansh Morrow' }],
      ['dot balls faced by Otters', 'dotBalls', { team: 'Neon Otters' }],
      ['dot balls in the second innings', 'dotBalls', { innings: 2 }],
      ['biggest partnership', 'partnership'],
      ['What is the highest stand?', 'partnership'],
      ['sabse badi partnership', 'partnership'],
      ['which is the biggest partnership for Comets', 'partnership', { team: 'Copper Comets' }],
      ['current partnership', 'currentPartnership'],
      ['partnership kitni hai', 'currentPartnership'],
      ['runs in the last 5 overs', 'lastOvers', { last: 5 }],
      ['runs in the last five overs', 'lastOvers', { last: 5 }],
      ['pichle 5 over mein kitne run bane', 'lastOvers', { last: 5 }],
      ['wickets in the last 3 overs', 'lastOvers', { last: 3 }],
      ['how many runs in the last overs', 'lastOvers'],
      ['score in last 2 overs of innings 1', 'lastOvers', { last: 2, innings: 1 }],
      // As before.
      ['runs in the last over', 'lastOver'],
      ['pichle over mein kitne run', 'lastOver'],
    ]) {
      assert.deepEqual(picked(question), { stat, params }, question);
    }
    for (const question of ['runs in the last 25 overs', 'last 0 overs', 'top scorer in the last 5 overs']) {
      assert.equal(picked(question), null, question);
    }
  });

  it('gives the model no way to drop or invent a number of overs', () => {
    const question = 'what did they get in the last 3 overs';
    assert.equal(questionFits(question, { last: 3 }), true);
    assert.equal(questionFits(question, {}), false);
    assert.equal(questionFits(question, { last: 5 }), false);
    assert.equal(questionFits('how did they finish', { last: 3 }), false);
  });

  it('never reports a cricket word as a missing name', async () => {
    const ask = (question) =>
      answerQuestion({ question, balls: GAME, teams: PLAYING, askModel: async () => null, mayUseAI: () => true });
    const words = `maiden maidens powerplay powerplays averages boundaries yorkers catches stumpings
      hat-trick hat-tricks centuries fifties tosses umpire captain keeper dots partnerships stands`;
    for (const word of words.split(/\s+/)) {
      for (const question of [`How many ${word}?`, `how many ${word} has Velkar taken`]) {
        const { answer } = await ask(question);
        assert.doesNotMatch(answer, /I can't find|not playing/, question);
      }
    }
    assert.equal((await ask('How many maidens?')).answer, CANNOT);
    // A real cricketer's name is still refused.
    for (const question of ['Kohli dot balls', 'how many dot balls has Virat Kohli bowled']) {
      const got = await ask(question);
      assert.equal(got.stat, null, question);
      assert.match(got.answer, /I can't/, question);
    }
  });
});
