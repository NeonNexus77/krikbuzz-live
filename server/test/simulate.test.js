import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { simulateInnings } from '../src/domain/simulateInnings.js';
import { pickTeams, TEAMS } from '../src/domain/teams.js';
import { secureRandom } from '../src/sim/random.js';
import { checkInnings } from './cricketRules.js';
import { seededRandom } from './seeded.js';

function play(seed, target = null) {
  const random = seededRandom(seed);
  const [battingTeam, bowlingTeam] = pickTeams(random);
  return simulateInnings({ battingTeam, bowlingTeam, random, target });
}

describe('teams', () => {
  it('has 4 to 6 teams of 11, with no first name or surname used twice', () => {
    assert.ok(TEAMS.length >= 4 && TEAMS.length <= 6);
    const words = [];
    for (const team of TEAMS) {
      assert.equal(team.players.length, 11);
      words.push(...team.players.flatMap((name) => name.split(' ')));
    }
    assert.equal(new Set(words).size, words.length);
  });

  it('picks two different teams', () => {
    const random = seededRandom(1);
    for (let i = 0; i < 500; i += 1) {
      const [first, second] = pickTeams(random);
      assert.ok(first && second && first !== second);
    }
  });

  it('gets real randomness from 0 up to 1', () => {
    for (let i = 0; i < 1000; i += 1) {
      const value = secureRandom();
      assert.ok(value >= 0 && value < 1);
    }
  });
});

describe('simulateInnings', () => {
  it('follows the laws of cricket in 1000 first innings, with realistic totals', () => {
    let runs = 0;
    let wickets = 0;
    const seen = new Set();
    for (let seed = 1; seed <= 1000; seed += 1) {
      const balls = play(seed);
      const total = checkInnings(balls);
      runs += total.runs;
      wickets += total.wickets;
      for (const ball of balls) {
        seen.add(ball.extraType ?? 'normal');
        if (ball.wicket) seen.add(ball.wicket.kind);
      }
    }
    assert.ok(runs / 1000 > 120 && runs / 1000 < 200, `average total ${runs / 1000}`);
    assert.ok(wickets / 1000 > 3 && wickets / 1000 < 9, `average wickets ${wickets / 1000}`);
    const all = ['normal', 'wide', 'noball', 'bye', 'legbye', 'bowled', 'caught', 'lbw', 'stumped', 'runout'];
    for (const thing of all) assert.ok(seen.has(thing), `never saw ${thing}`);
  });

  it('stops a chase as soon as the target is reached, without extra running', () => {
    let won = 0;
    for (let seed = 1; seed <= 1000; seed += 1) {
      const target = 1 + (seed % 200);
      const balls = play(seed, target);
      const total = checkInnings(balls, { target });
      if (total.runs < target) continue;
      won += 1;
      const last = balls.at(-1);
      const boundary = last.batterRuns >= 4 || last.extras >= 4;
      // Only a boundary (or the no-ball run) can carry the score past the target.
      if (!boundary) assert.ok(total.runs === target, `seed ${seed} overshot`);
      if (last.wicket) assert.fail('a wicket fell on the winning ball');
    }
    assert.ok(won > 200);
  });

  it('keeps balls already bowled and carries on after them', () => {
    const full = play(7);
    const [battingTeam, bowlingTeam] = [full[0].battingTeam, full[0].bowlingTeam].map((name) =>
      TEAMS.find((team) => team.name === name),
    );
    for (const cut of [0, 1, 6, 37, full.length - 1]) {
      const bowled = full.slice(0, cut);
      const balls = simulateInnings({ battingTeam, bowlingTeam, random: seededRandom(cut + 99), bowled });
      assert.deepEqual(balls.slice(0, cut), bowled);
      checkInnings(balls);
    }
  });
});
