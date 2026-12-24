import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadGame, packGame, savedTime, storeGame, unpackGame } from '../../web/src/offline/savedGame.js';

// The last score kept in the browser for when there is no network.

const ball = {
  round: 4, innings: 1, battingTeam: 'Neon Otters', bowlingTeam: 'Copper Comets',
  batter: 'Arin Velkar', bowler: 'Hriday Solanke', runs: 1,
};
const state = {
  round: 4,
  teams: ['Neon Otters', 'Copper Comets'],
  balls: [ball],
  summaries: [],
  chat: [{ text: 'private words' }],
  picks: { totals: {} },
};
const fakeStorage = () => {
  const items = new Map();
  const store = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
  return Object.assign(() => store, { items });
};

describe('website: the saved score', () => {
  it('comes back as it was saved, without chat or picks', () => {
    const storage = fakeStorage();
    storeGame(state, 1000, storage);
    const got = loadGame(storage);
    assert.equal(got.savedAt, 1000);
    assert.deepEqual(got.state.balls, [ball]);
    assert.doesNotMatch([...storage.items.values()].join(), /private words|totals/);
  });

  it('ignores a wrong format, broken text and a mix of rounds', () => {
    const good = JSON.parse(packGame(state, 1000));
    for (const bad of [
      { ...good, format: 2 },
      { ...good, balls: [{ ...ball, round: 3 }] },
      { ...good, balls: [null] },
      { ...good, teams: ['Nobody', 'Neon Otters'] },
      { ...good, savedAt: 'today' },
      { ...good, summaries: [{}] },
    ]) {
      assert.equal(unpackGame(JSON.stringify(bad)), null, JSON.stringify(bad));
    }
    for (const text of ['{', 'null', '', null, undefined]) assert.equal(unpackGame(text), null);
  });

  it('does not save or read something far too large', () => {
    const huge = { ...state, balls: Array(5000).fill(ball) };
    assert.equal(packGame(huge, 1000), null);
    assert.equal(unpackGame(' '.repeat(600_000)), null);
  });

  it('carries on when storage is blocked or full', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    const full = () => ({ setItem: blocked, getItem: blocked });
    assert.doesNotThrow(() => storeGame(state, 1000, blocked));
    assert.doesNotThrow(() => storeGame(state, 1000, full));
    assert.equal(loadGame(blocked), null);
    assert.equal(loadGame(full), null);
    assert.equal(loadGame(), null); // here there is no localStorage at all
  });

  it('gives the date only when it was not today', () => {
    const now = new Date(2026, 11, 24, 20, 0).getTime();
    assert.match(savedTime(new Date(2026, 11, 24, 18, 42).getTime(), now), /^6:42\sPM$/);
    assert.match(savedTime(new Date(2026, 11, 23, 18, 42).getTime(), now), /^23 Dec, 6:42\sPM$/);
  });
});
