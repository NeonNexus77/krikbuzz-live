import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyBall, startInnings } from '../src/domain/inningsState.js';
import { inningsScorecard, matchScorecard, oversText, runRate } from '../src/domain/scorecard.js';
import { simulateInnings } from '../src/domain/simulateInnings.js';
import { TEAMS } from '../src/domain/teams.js';
import { seededRandom } from './seeded.js';

// Writes balls by hand. Over and ball numbers are filled in from the legal
// balls before each one; anything else can be given.
function writeBalls(list, innings = 1) {
  let legal = 0;
  return list.map((details) => {
    const ball = {
      innings,
      over: Math.floor(legal / 6) + 1,
      ball: (legal % 6) + 1,
      battingTeam: innings === 1 ? 'Reds' : 'Blues',
      bowlingTeam: innings === 1 ? 'Blues' : 'Reds',
      batter: 'A',
      nonStriker: 'B',
      bowler: 'X',
      batterRuns: 0,
      extras: 0,
      extraType: null,
      wicket: null,
      ...details,
    };
    ball.runs = ball.batterRuns + ball.extras;
    ball.legal = ball.extraType !== 'wide' && ball.extraType !== 'noball';
    if (ball.legal) legal += 1;
    return ball;
  });
}

const times = (count, details = {}) => Array.from({ length: count }, () => ({ ...details }));
const wide = { extraType: 'wide', extras: 1 };

describe('scorecard', () => {
  it('writes overs and run rate in cricket notation', () => {
    assert.equal(oversText(0), '0.0');
    assert.equal(oversText(87), '14.3');
    assert.equal(oversText(120), '20.0');
    assert.equal(runRate(0, 0), 0);
    assert.equal(runRate(10, 9), 6.67);
  });

  it('counts wides, byes, leg byes, no-balls and a run out correctly', () => {
    const card = inningsScorecard(
      writeBalls([
        { batterRuns: 4 },
        { extraType: 'wide', extras: 5 }, // a wide that ran away for four
        { extraType: 'noball', extras: 1, batterRuns: 6 },
        { extraType: 'bye', extras: 2 },
        { extraType: 'legbye', extras: 1 },
        { batter: 'B', nonStriker: 'A', batterRuns: 1, wicket: { kind: 'runout', playerOut: 'A' } },
        { batter: 'C', nonStriker: 'B', wicket: { kind: 'caught', playerOut: 'C' } },
      ]),
    );
    assert.equal(card.runs, 20);
    assert.equal(card.wickets, 2);
    assert.equal(card.legalBalls, 5);
    assert.equal(card.overs, '0.5');
    assert.equal(card.runRate, 24);
    assert.deepEqual(card.extras, { wide: 5, noball: 1, bye: 2, legbye: 1, total: 9 });
    const [a, b, c] = card.batters;
    // The wide is not a ball faced; the no-ball is.
    assert.deepEqual([a.runs, a.balls, a.fours, a.sixes, a.howOut], [10, 4, 1, 1, 'run out']);
    assert.deepEqual([b.runs, b.balls, b.out, b.howOut], [1, 1, false, 'not out']);
    assert.deepEqual([c.runs, c.balls, c.howOut], [0, 1, 'caught, b X']);
    // No byes or leg byes against the bowler, and the run out is not his wicket.
    const [x] = card.bowlers;
    assert.deepEqual([x.overs, x.runs, x.wickets], ['0.5', 17, 1]);
  });

  it('ends an innings all out in the middle of an over, and sets the target', () => {
    const outs = 'CDEFGHIJKL'.split('').map((name) => ({
      batter: name,
      wicket: { kind: 'bowled', playerOut: name },
    }));
    const card = matchScorecard(writeBalls([{ batterRuns: 6 }, ...outs]));
    assert.equal(card.innings[0].wickets, 10);
    assert.equal(card.innings[0].overs, '1.5');
    assert.equal(card.target, 7);
    assert.equal(card.runsNeeded, 7);
    assert.equal(card.result, null);
  });

  it('has no target until the first innings ends', () => {
    const card = matchScorecard(writeBalls(times(3, { batterRuns: 1 })));
    assert.equal(card.target, null);
    assert.equal(card.runsNeeded, null);
  });

  const first = writeBalls([{ batterRuns: 4 }, { batterRuns: 6 }, ...times(118)]); // 10 runs

  it('gives the win by wickets when the target is reached in the middle of an over', () => {
    const chase = writeBalls([{ batterRuns: 6 }, { ...wide }, { batterRuns: 4 }], 2);
    const card = matchScorecard([...first, ...chase]);
    assert.equal(card.target, 11);
    assert.equal(card.runsNeeded, 0);
    assert.equal(card.innings[1].overs, '0.2');
    assert.equal(card.result, 'Blues won by 10 wickets');
  });

  it('shows runs needed during the chase', () => {
    const card = matchScorecard([...first, ...writeBalls([{ batterRuns: 4 }], 2)]);
    assert.equal(card.runsNeeded, 7);
    assert.equal(card.result, null);
  });

  it('gives the win by runs, or a tie, when the chase falls short', () => {
    const short = writeBalls([{ batterRuns: 6 }, ...times(119)], 2);
    assert.equal(matchScorecard([...first, ...short]).result, 'Reds won by 4 runs');
    const level = writeBalls([{ batterRuns: 6 }, { batterRuns: 4 }, ...times(118)], 2);
    assert.equal(matchScorecard([...first, ...level]).result, 'Match tied');
    const oneShort = writeBalls([{ batterRuns: 6 }, { batterRuns: 3 }, ...times(118)], 2);
    assert.equal(matchScorecard([...first, ...oneShort]).result, 'Reds won by 1 run');
  });

  it('adds up to the sum of the balls in simulated innings', () => {
    const [battingTeam, bowlingTeam] = TEAMS;
    for (let seed = 1; seed <= 200; seed += 1) {
      const balls = simulateInnings({ battingTeam, bowlingTeam, random: seededRandom(seed) });
      const card = inningsScorecard(balls);
      const sum = (list, key) => list.reduce((total, item) => total + item[key], 0);
      assert.equal(card.runs, sum(balls, 'runs'));
      assert.equal(card.runs, sum(card.batters, 'runs') + card.extras.total);
      assert.equal(card.runs, sum(card.bowlers, 'runs') + card.extras.bye + card.extras.legbye);
      assert.equal(card.legalBalls, sum(card.bowlers, 'legalBalls'));
      assert.equal(sum(card.batters, 'balls'), balls.filter((b) => b.extraType !== 'wide').length);
      const runOuts = balls.filter((b) => b.wicket?.kind === 'runout').length;
      assert.equal(sum(card.bowlers, 'wickets'), card.wickets - runOuts);
      assert.equal(card.batters.filter((b) => b.out).length, card.wickets);
    }
  });
});

describe('strike rotation', () => {
  const [team] = TEAMS;
  const [one, two, three] = team.players;
  const state = () => startInnings(team);
  const bowl = (current, details) => {
    const [ball] = writeBalls([details]);
    applyBall(current, { ...ball, over: Math.floor(current.legalBalls / 6) + 1 });
  };

  it('swaps on odd runs and again at the end of the over', () => {
    const current = state();
    bowl(current, { batterRuns: 1 });
    assert.equal(current.striker, two);
    for (let i = 0; i < 4; i += 1) bowl(current, {});
    bowl(current, {}); // sixth legal ball
    assert.equal(current.striker, one);
  });

  it('does not count a wide towards the over', () => {
    const current = state();
    for (let i = 0; i < 5; i += 1) bowl(current, {});
    bowl(current, wide);
    assert.equal(current.striker, one);
    assert.equal(current.legalBalls, 5);
  });

  it('sends the new batter to the end of the one who is out', () => {
    const current = state();
    bowl(current, { wicket: { kind: 'runout', playerOut: two } });
    assert.deepEqual([current.striker, current.nonStriker], [one, three]);
  });
});
