import assert from 'node:assert/strict';
import { findTeam } from '../src/domain/teams.js';

// Checks one innings against the laws of cricket. It keeps its own count of
// everything on purpose, instead of reusing the simulator's code.
export function checkInnings(balls, { target = null } = {}) {
  const batting = findTeam(balls[0].battingTeam);
  const bowling = findTeam(balls[0].bowlingTeam);
  assert.notEqual(batting.name, bowling.name);

  let [striker, nonStriker] = batting.players;
  let next = 2;
  let legal = 0;
  let wickets = 0;
  let runs = 0;
  let overBowler = null;
  let previousBowler = null;
  let currentOver = 0;
  const overs = {};
  const over = () => wickets === 10 || legal === 120 || (target !== null && runs >= target);

  for (const ball of balls) {
    assert.ok(!over(), 'a ball was bowled after the innings ended');
    assert.equal(ball.battingTeam, batting.name);
    assert.equal(ball.bowlingTeam, bowling.name);
    assert.equal(ball.over, Math.floor(legal / 6) + 1);
    assert.equal(ball.ball, (legal % 6) + 1);
    assert.equal(ball.batter, striker);
    assert.equal(ball.nonStriker, nonStriker);

    if (ball.over !== currentOver) {
      currentOver = ball.over;
      previousBowler = overBowler;
      overBowler = ball.bowler;
      assert.notEqual(overBowler, previousBowler, 'two overs in a row');
      assert.ok(bowling.players.includes(overBowler));
      overs[overBowler] = (overs[overBowler] ?? 0) + 1;
      assert.ok(overs[overBowler] <= 4, 'more than 4 overs');
    }
    assert.equal(ball.bowler, overBowler);

    const { extraType, batterRuns, extras, wicket } = ball;
    assert.equal(ball.runs, batterRuns + extras);
    assert.equal(ball.legal, extraType !== 'wide' && extraType !== 'noball');
    if (extraType === null) assert.equal(extras, 0);
    if (extraType === 'noball') assert.equal(extras, 1);
    if (extraType === 'wide') assert.ok(extras >= 1 && batterRuns === 0);
    if (extraType === 'bye' || extraType === 'legbye') assert.ok(extras >= 1 && batterRuns === 0);

    if (wicket) {
      assert.ok(['bowled', 'caught', 'lbw', 'stumped', 'runout'].includes(wicket.kind));
      if (extraType === 'wide') assert.ok(['stumped', 'runout'].includes(wicket.kind));
      if (extraType === 'noball' || extraType === 'bye' || extraType === 'legbye') {
        assert.equal(wicket.kind, 'runout');
      }
      if (wicket.kind !== 'runout') {
        assert.equal(wicket.playerOut, striker);
        assert.equal(batterRuns, 0);
      }
      assert.ok([striker, nonStriker].includes(wicket.playerOut));
    }

    runs += ball.runs;
    const ran = extraType === 'wide' ? extras - 1 : batterRuns || (extraType === 'noball' ? 0 : extras);
    if (ran % 2 === 1) [striker, nonStriker] = [nonStriker, striker];
    if (wicket) {
      wickets += 1;
      const incoming = batting.players[next++];
      if (wicket.playerOut === striker) striker = incoming;
      else nonStriker = incoming;
    }
    if (ball.legal) {
      legal += 1;
      if (legal % 6 === 0) [striker, nonStriker] = [nonStriker, striker];
    }
  }
  assert.ok(over(), 'the innings stopped too early');
  return { runs, wickets, legal };
}
