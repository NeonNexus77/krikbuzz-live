import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findTeam } from '../src/domain/teams.js';
import { chatView, mergeChat } from '../../web/src/chat/mergeChat.js';
import {
  announcement,
  applyMessages,
  catchUpWith,
  cheerWord,
  isComplete,
  reconnectDelay,
  socketAddress,
  startState,
} from '../../web/src/live/liveState.js';
import { atCrease, chip, feedItems, lockedOver, openOver, pickState, runsPerOver, stillOpen } from '../../web/src/live/overInfo.js';
import { parseRoute } from '../../web/src/useHashRoute.js';
import { isGoodWav } from '../src/domain/wav.js';
import { googlePaused, pauseGoogle } from '../../web/src/voice/fallback.js';
import { createSilenceCheck } from '../../web/src/voice/silence.js';
import { wavFile } from '../../web/src/voice/wav.js';
import { chooseVoice } from '../../web/src/voice/speak.js';
import { errorText, heardText, SPOKEN_LIMIT } from '../../web/src/voice/voiceText.js';
import { scriptBalls } from './scripted.js';

// The pure logic of the website. None of this needs a database or a browser.

const TEAMS = ['Neon Otters', 'Copper Comets'];
const match = (changes) => ({
  round: 4,
  teams: TEAMS,
  firstSeq: 101,
  lastSeq: 100,
  summaries: [],
  ...changes,
});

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

  it('is not ready to show until the replay has reached the newest ball', () => {
    let state = startState(match({ lastSeq: 103 }));
    assert.equal(isComplete(state), false);
    state = applyMessages(state, balls([[1, 2]]));
    assert.equal(isComplete(state), false);
    state = applyMessages(state, balls([[4]], { seq: 103 }));
    assert.equal(isComplete(state), true);
    state = applyMessages(state, balls([[6]], { seq: 104 })); // newer ones too
    assert.equal(isComplete(state), true);
  });

  it('shows a game with no ball yet at once', () => {
    assert.equal(isComplete(startState(match())), true); // lastSeq is firstSeq - 1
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
  const open = (overs, innings) => openOver(balls(overs, { innings }));
  const dots = [0, 0, 0, 0, 0, 0];
  const overs = (count, last) => [...Array.from({ length: count }, () => [1]), last];

  it('opens the over after the one being bowled, and says when it locks', () => {
    assert.equal(open([]).text, 'Locks with the first ball');
    const running = open([[1]]);
    assert.deepEqual([running.over, running.urgent], [2, false]);
    assert.equal(running.text, 'Locks in 5 balls');
    assert.deepEqual(lockedOver(balls([[4, 1]])), {
      innings: 1, over: 1, running: true, runs: 5, bucket: '0-5',
    });
    assert.equal(lockedOver([]), null);
  });

  it('makes the last two balls urgent', () => {
    assert.equal(open([[1, 1, 1]]).urgent, false);
    assert.equal(open([[1, 1, 1, 1]]).urgent, true);
    assert.equal(open([['wd', 1, 1, 1, 1, 1]]).text, 'Locks in 1 ball');
    const ended = open([dots]);
    assert.deepEqual([ended.over, ended.urgent], [2, true]);
    assert.equal(ended.text, 'Locks with the next ball');
    assert.equal(lockedOver(balls([dots])).running, false);
  });

  it('names the chase, and offers nothing after its last over has begun', () => {
    const lastOfFirst = open(overs(19, [1]));
    assert.deepEqual([lastOfFirst.innings, lastOfFirst.over], [2, 1]);
    assert.equal(lastOfFirst.text, 'Locks when the chase starts');
    assert.equal(
      open(overs(19, dots)).text, // the innings break
      'Locks with its first ball',
    );
    const first = balls(overs(19, dots));
    const chase = (list) => [...first, ...balls(list, { innings: 2, seq: 126 })];
    assert.equal(openOver(chase([[1]])).text, 'Locks in 5 balls');
    assert.equal(openOver(chase(overs(19, [1]))), null);
  });

  it('never lets a pick move to a different over than the one that was tapped', () => {
    const state = (list, round = 4) => ({ round, balls: balls(list) });
    const target = { round: 4, innings: 1, over: 2 };
    assert.equal(stillOpen(state([[1]]), target), true);
    assert.equal(stillOpen(state([dots]), target), true);
    assert.equal(stillOpen(state([dots, [1]]), target), false); // it has started
    assert.equal(stillOpen(state([], 5), target), false); // a new game has begun
    assert.equal(stillOpen(state([], 4), { round: 4, innings: 1, over: 1 }), true);
    const chaseTarget = { round: 4, innings: 2, over: 18 };
    assert.equal(stillOpen(state([[1]]), chaseTarget), true);
    // The chase was won early: the game is over, so the pick is dropped.
    const firstInnings = balls([dots, ['W', 'W', 'W', 'W', 'W', 'W'], ['W', 'W', 'W', 'W']]);
    const chaseWon = [...firstInnings, ...balls([[6]], { innings: 2, seq: 117 })];
    assert.equal(stillOpen({ round: 4, balls: chaseWon }, chaseTarget), false);
  });

  it('says in a word where each picked over stands', () => {
    const played = balls([dots, [4, 4]]);
    const state = (over, changes) =>
      pickState({ innings: 1, over, bucket: '6-10', status: 'open', ...changes }, played);
    assert.equal(state(3), 'Next');
    assert.equal(state(2), 'Live');
    assert.equal(state(1, { status: 'scored', points: 10 }), '10 pts');
    assert.equal(state(1, { status: 'scored', points: 0 }), '0 pts');
    assert.equal(state(1), 'Waiting');
    assert.equal(state(5), 'Later');
    assert.equal(state(20, { status: 'void' }), 'Not bowled');
  });

  it('writes extras and wickets on the chips in letters', () => {
    const texts = balls([['wd', 'nb', 'W', 4, 0]]).map((ball) => chip(ball).text);
    assert.deepEqual(texts, ['wd', 'nb', 'W', '4', '0']);
  });

  it('marks fours and sixes on the chips', () => {
    const kinds = balls([[4, 6, 1, 'W']]).map((ball) => chip(ball).kind);
    assert.deepEqual(kinds, ['four', 'six', 'runs', 'wicket']);
  });

  it('celebrates only a four, a six or a wicket', () => {
    const words = balls([[4, 6, 'W', 1, 'wd']]).map(cheerWord);
    assert.deepEqual(words, ['FOUR', 'SIX', 'WICKET', null, null]);
  });

  it('adds up every over for the chart, with extras and wickets', () => {
    const overs = runsPerOver(balls([['wd', 4, 'W', 'W', 0, 0, 0], [0, 0, 0, 0, 0, 0], [6]]));
    assert.equal(overs.length, 20);
    assert.deepEqual(overs[0], { over: 1, runs: 5, wickets: 2, bowled: true, running: false });
    assert.deepEqual(overs[1], { over: 2, runs: 0, wickets: 0, bowled: true, running: false });
    assert.deepEqual([overs[2].runs, overs[2].running], [6, true]);
    assert.equal(overs[3].bowled, false);
    assert.equal(runsPerOver(balls([[0, 0, 0, 0, 0, 0]]))[0].running, false); // it has ended
    assert.ok(runsPerOver([]).every((over) => !over.bowled));
  });

  it('charts only the innings being played', () => {
    const chase = [...balls([[6, 6]]), ...balls([[1]], { innings: 2, seq: 103 })];
    assert.equal(runsPerOver(chase)[0].runs, 1);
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

  const saved = (id, text, userId = 7) => ({ id, text, userId });
  const entry = (key, text, changes) => ({ key, text, userId: 7, after: 10, ...changes });
  const view = (changes) =>
    chatView({ history: [], live: [], sent: [], outbox: [], failed: [], ...changes });
  const waiting = (changes) => view(changes).waiting.map((e) => e.key);

  it('lists messages on their way after the saved ones, in the order typed', () => {
    const shown = view({ history: [saved(9, 'old')], outbox: [entry(1, 'one'), entry(2, 'two')] });
    assert.deepEqual(shown.messages.map((m) => m.text), ['old']);
    assert.deepEqual(shown.waiting.map((e) => e.text), ['one', 'two']);
  });

  it('never shows a message twice when the socket is faster than the answer', () => {
    const outbox = [entry(1, 'go'), entry(2, 'go')];
    assert.deepEqual(waiting({ outbox, live: [saved(11, 'go')] }), [2]);
    assert.deepEqual(waiting({ outbox, live: [saved(11, 'go'), saved(12, 'go')] }), []);
    // The first is answered: its message must not also hide the second.
    const answered = { outbox: [outbox[1]], sent: [saved(11, 'go')], live: [saved(11, 'go')] };
    assert.deepEqual(waiting(answered), [2]);
  });

  it('does not take an older or a stranger\'s message for ours', () => {
    const outbox = [entry(1, 'six!')];
    assert.deepEqual(waiting({ outbox, history: [saved(10, 'six!')] }), [1]);
    assert.deepEqual(waiting({ outbox, live: [saved(11, 'six!', 8)] }), [1]);
    // Sent before the history had loaded: only the socket counts.
    const early = [entry(1, 'six!', { after: null })];
    assert.deepEqual(waiting({ outbox: early, history: [saved(3, 'six!')] }), [1]);
    assert.deepEqual(waiting({ outbox: early, live: [saved(11, 'six!')] }), []);
  });

  it('drops "could not confirm" once the message turns up, but keeps a refusal', () => {
    const failed = [entry(1, 'a', { unsure: true }), entry(2, 'b', { unsure: false })];
    const shown = view({ failed, live: [saved(11, 'a'), saved(12, 'b')] });
    assert.deepEqual(shown.failed.map((e) => e.key), [2]);
    assert.deepEqual(shown.arrived.map((e) => e.key), [1]);
    assert.deepEqual(view({ failed }).failed.map((e) => e.key), [1, 2]);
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

describe('website: voice', () => {
  it('explains every error in plain words and keeps typing possible', () => {
    for (const [code, words] of [
      ['not-allowed', /Allow it/],
      ['no-speech', /did not hear/],
      ['audio-capture', /No working microphone/],
      ['network', /internet/],
      ['anything-else', /did not work/],
      [undefined, /did not work/],
    ]) {
      assert.match(errorText(code), words);
      assert.match(errorText(code), /You can always type/);
    }
  });

  it('joins the words heard and keeps them within the limit', () => {
    const results = (...texts) => texts.map((transcript) => [{ transcript }]);
    assert.equal(heardText(results('what is ', 'the score ')), 'what is the score');
    assert.equal(heardText(results('a'.repeat(500))).length, SPOKEN_LIMIT);
  });

  it('chooses an Indian English voice if there is one', () => {
    const us = { lang: 'en-US' };
    const india = { lang: 'en_IN' };
    assert.equal(chooseVoice([us, india]), india);
    assert.equal(chooseVoice([us]), null);
    assert.equal(chooseVoice([]), null);
  });
});

describe('website: recording a question', () => {
  it('makes a WAV file the server accepts', () => {
    const file = Buffer.from(wavFile(new Float32Array(16_000).fill(2)));
    assert.ok(isGoodWav(file));
    assert.equal(file.length, 32_044);
    assert.equal(file.readInt16LE(44), 32_767); // too loud is cut, not wrapped
  });

  it('stops after a silence once something was said, or after 8 seconds', () => {
    const check = createSilenceCheck();
    assert.deepEqual(check(0.001, 100), { heard: false, stop: false });
    assert.deepEqual(check(0.001, 3000), { heard: false, stop: false }); // still waiting
    assert.deepEqual(check(0.2, 3100), { heard: true, stop: false });
    assert.equal(check(0.001, 4200).stop, false);
    assert.equal(check(0.001, 4300).stop, true);
    const long = createSilenceCheck();
    long(0.001, 0);
    assert.equal(long(0.2, 7900).stop, false);
    assert.equal(long(0.2, 8000).stop, true);
  });

  it('leaves Google alone for as long as the server said, else a minute', () => {
    pauseGoogle({}, 1000);
    assert.equal(googlePaused(60_000), true);
    assert.equal(googlePaused(61_000), false);
    pauseGoogle({ retryAfter: 3600 }, 1000);
    assert.equal(googlePaused(3_000_000), true);
  });
});
