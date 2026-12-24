import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findTeam } from '../src/domain/teams.js';
import { mergeChat } from '../../web/src/chat/mergeChat.js';
import {
  announcement,
  applyMessages,
  catchUpWith,
  reconnectDelay,
  socketAddress,
  startState,
} from '../../web/src/live/liveState.js';
import { atCrease, chip, feedItems, hasStarted, lockInfo } from '../../web/src/live/overInfo.js';
import { parseRoute } from '../../web/src/useHashRoute.js';
import { scriptBalls } from './scripted.js';

// The pure logic of the website. None of this needs a database or a browser.

const TEAMS = ['Neon Otters', 'Copper Comets'];
const match = (changes) => ({ round: 4, teams: TEAMS, firstSeq: 101, summaries: [], ...changes });

// Messages as the server sends them, numbered from "seq".
const balls = (overs, { seq = 101, round = 4, innings = 1 } = {}) =>
  scriptBalls(...TEAMS, overs).map((ball, i) => ({
    ...ball,
    type: 'ball',
    seq: seq + i,
    round,
    innings,
  }));
const seqs = (state) => state.balls.map((ball) => ball.seq);

describe('the live feed in the browser', () => {
  it('asks for the current game from just before its first ball', () => {
    assert.equal(startState(match()).lastSeq, 100);
  });

  it('takes a burst in order and returns one new state', () => {
    const before = startState(match());
    const after = applyMessages(before, balls([[1, 2, 0, 4, 0, 1]]));
    assert.deepEqual(seqs(after), [101, 102, 103, 104, 105, 106]);
    assert.equal(after.lastSeq, 106);
    assert.equal(before.balls.length, 0); // the old state is untouched
  });

  it('ignores a ball it already has', () => {
    const all = balls([[1, 2, 3]]);
    const state = applyMessages(startState(match()), [all[0], all[1], all[0], all[1], all[2]]);
    assert.deepEqual(seqs(state), [101, 102, 103]);
  });

  it('notices a skipped ball, keeps the last good one and takes nothing after it', () => {
    const all = balls([[1, 2, 3, 4]]);
    const state = applyMessages(startState(match()), [all[0], all[2], all[3]]);
    assert.equal(state.gap, true);
    assert.equal(state.lastSeq, 101);
    const healed = applyMessages(state, all.slice(1));
    assert.deepEqual(seqs(healed), [101, 102, 103, 104]);
    assert.equal(healed.gap, false);
  });

  it('starts a clean game when a new round begins', () => {
    const summary = { type: 'summary', round: 4, innings: 1, highlights: [], by: 'ai' };
    let state = applyMessages(startState(match()), [...balls([[1, 1]]), summary]);
    assert.equal(state.summaries.length, 1);
    state = applyMessages(state, balls([[6]], { seq: 103, round: 5 }));
    assert.equal(state.round, 5);
    assert.deepEqual(seqs(state), [103]);
    assert.deepEqual(state.summaries, []);
  });

  it('jumps to the current game after a long absence', () => {
    const state = applyMessages(startState(match()), balls([[1, 1]]));
    const jumped = catchUpWith(state, match({ round: 9, firstSeq: 5000 }));
    assert.equal(jumped.round, 9);
    assert.equal(jumped.lastSeq, 4999);
    assert.deepEqual(jumped.balls, []);
    // Still the same game: nothing is thrown away.
    assert.deepEqual(seqs(catchUpWith(state, match())), [101, 102]);
  });

  it('builds the reconnect address from the last ball seen', () => {
    const page = { protocol: 'https:', host: 'example.com' };
    assert.equal(socketAddress(page, 57), 'wss://example.com/ws?matchId=demo&since=57');
    const local = { protocol: 'http:', host: 'localhost:3000' };
    assert.equal(socketAddress(local, 0), 'ws://localhost:3000/ws?matchId=demo&since=0');
  });

  it('waits longer each time, at random, up to 10 seconds', () => {
    assert.equal(reconnectDelay(0, () => 1), 500);
    assert.equal(reconnectDelay(0, () => 0), 250);
    assert.equal(reconnectDelay(3, () => 1), 4000);
    assert.equal(reconnectDelay(30, () => 1), 10_000);
  });

  it('announces boundaries, wickets and over ends, but not other balls', () => {
    const all = balls([[1, 4, 'W', 6, 0, 1]]);
    let state = startState(match());
    const news = all.map((ball) => {
      const before = state;
      state = applyMessages(state, [ball]);
      return announcement(before, state);
    });
    assert.equal(news[0], null);
    assert.match(news[1], /^Four by /);
    assert.match(news[2], /^Wicket\. /);
    assert.match(news[3], /^Six by /);
    assert.equal(news[4], null);
    assert.equal(news[5], 'End of over. Neon Otters 12 for 1 after 1.0 overs.');
  });

  it('gives only the score after a replay, never every ball', () => {
    const before = startState(match());
    const after = applyMessages(before, balls([[4, 4, 4, 4]]));
    assert.equal(announcement(before, after), 'Caught up. Neon Otters 16 for 0 after 0.4 overs.');
    assert.equal(announcement(after, applyMessages(after, balls([[4]]))), null); // nothing new
  });
});

describe('over and prediction details', () => {
  it('counts the balls until picks lock', () => {
    assert.equal(lockInfo([]).text, 'Locks with the first ball');
    assert.equal(lockInfo(balls([[1]])).text, 'Locks in 5 balls');
    assert.equal(lockInfo(balls([['wd', 1, 1, 1, 1, 1]])).text, 'Locks in 1 ball');
    const ended = lockInfo(balls([[0, 0, 0, 0, 0, 0]]));
    assert.deepEqual([ended.over, ended.text], [2, 'Locks with the next ball']);
    const lastOver = lockInfo(balls(Array.from({ length: 20 }, () => [1])));
    assert.deepEqual([lastOver.innings, lastOver.text], [2, 'Locks when the chase starts']);
  });

  it('knows when an over has started', () => {
    const state = { round: 4, balls: balls([[0, 0, 0, 0, 0, 0]]) };
    const over = (changes) => ({ round: 4, innings: 1, over: 2, ...changes });
    assert.equal(hasStarted(state, over()), false);
    assert.equal(hasStarted({ round: 4, balls: balls([[0], [1]]) }, over()), true);
    assert.equal(hasStarted(state, over({ innings: 2, over: 1 })), false);
    assert.equal(hasStarted(state, over({ round: 3 })), true); // from an old game
    assert.equal(hasStarted({ round: 4, balls: [] }, over({ over: 1 })), false);
  });

  it('writes extras and wickets on the chips in letters', () => {
    const texts = balls([['wd', 'nb', 'W', 4, 0]]).map((ball) => chip(ball).text);
    assert.deepEqual(texts, ['wd', 'nb', 'W', '4', '0']);
  });

  it('knows who is on strike after a single and at the end of an over', () => {
    const [first, second] = findTeam('Neon Otters').players;
    const single = atCrease(balls([[1]]));
    assert.deepEqual([single.striker, single.nonStriker], [second, first]);
    const dots = atCrease(balls([[0, 0, 0, 0, 0, 0]]));
    assert.deepEqual([dots.striker, dots.nonStriker], [second, first]);
  });

  it('lists the feed newest first with a line after each finished over', () => {
    const items = feedItems(balls([[1, 1, 1, 1, 1, 1], [4]]));
    assert.deepEqual(items.map((item) => item.type), ['ball', 'over', ...Array(6).fill('ball')]);
    assert.deepEqual([items[1].over, items[1].runs, items[1].score], [1, 6, 'Neon Otters 6/0']);
  });
});

describe('chat merging and addresses', () => {
  it('shows each message once, in id order', () => {
    const m = (id) => ({ id, text: String(id) });
    const merged = mergeChat([m(1), m(3)], [m(4), m(3)], [m(2)]);
    assert.deepEqual(merged.map((x) => x.id), [1, 2, 3, 4]);
  });

  it('reads the hash address', () => {
    assert.deepEqual(parseRoute(''), { screen: 'matches' });
    assert.deepEqual(parseRoute('#/match/demo'), { screen: 'live', tab: 'live' });
    assert.deepEqual(parseRoute('#/match/demo/chat'), { screen: 'live', tab: 'chat' });
    assert.deepEqual(parseRoute('#/match/demo-12'), { screen: 'finished', id: 'demo-12' });
    assert.equal(parseRoute('#/match/other').screen, 'missing');
    assert.equal(parseRoute('#/match/demo/x').screen, 'missing');
  });
});
