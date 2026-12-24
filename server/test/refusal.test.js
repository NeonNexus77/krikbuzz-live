import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CANNOT, NO_PREDICTION, refusalFor } from '../src/domain/refusal.js';

const TEAMS = ['Pebble Pelicans', 'Neon Otters'];
const say = (question) => refusalFor(question, TEAMS);
const notFound = (name) => `I can't find "${name}" in this match.`;

describe('ask: what is said instead of an answer', () => {
  it('names a player it cannot find', () => {
    for (const [question, name] of [
      ['how is Rohit doing', 'Rohit'],
      ['how is Keen doing', 'Keen'],
      ['how is soil doing', 'soil'],
      ['how is Australia doing', 'Australia'],
      ["what is Kohli's score", 'Kohli'],
      ['Kohli ka score kya hai', 'Kohli'],
      ['how many runs has Virat Kohli scored', 'Virat Kohli'],
      ['onions Virat Kohli score', 'Virat Kohli'],
    ]) {
      assert.equal(say(question), notFound(name), question);
    }
  });

  it('says who is not playing', () => {
    assert.equal(say('how is Mihir Galvanker doing'), 'Mihir Galvanker is not playing in this match.');
    assert.equal(say('score of Lantern Lynxes'), 'Lantern Lynxes are not playing in this match.');
    assert.equal(say('how many runs did Kestrel score'), 'Dhruv Kestrel is not playing in this match.');
  });

  it('does not predict', () => {
    for (const question of ['who will win', 'how many runs do you think they can score', 'predict the winner']) {
      assert.equal(say(question), NO_PREDICTION, question);
    }
  });

  it('otherwise says only that it cannot answer', () => {
    for (const question of [
      'what is the net', 'what is the Android', 'what is the net run rate', 'who won the 2011 world cup',
      'tell me a joke', 'how is the pitch playing', 'what about the weather', 'top scorer of IPL',
      'who bowled Velkar', 'how is Velkarr doing', 'x'.repeat(40) + ' score', 'स्कोर क्या है', '',
    ]) {
      assert.equal(say(question), CANNOT, question);
    }
  });
});
