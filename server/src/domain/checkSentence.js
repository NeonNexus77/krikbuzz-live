import { NUMBER_WORDS, isPlainLine, namesIn, withoutNames } from './names.js';

// Checks an AI rewording of a fact (an innings highlight or an answer) against
// the sentence our code wrote. It must keep the same names and numbers in the
// same order, and add no new words except harmless ones.

const UNITS = /^(runs?|balls?|wickets?|overs?|fours?|six(es)?)$/;

// Words that add no fact. Words like "not", "won", "most", "out" or "need" are
// left out on purpose: the AI may use them only if our sentence does.
const HARMLESS = new Set(
  `a an the is are was were be been has have had so right now our at with from
  off for of in on and their his its this that it they he as to here there well nice great superb
  brilliant fine solid impressive terrific excellent handy cracking yes side team match game
  innings after which who while playing`.split(/\s+/),
);

// Verbs that mean the same, only when our sentence already uses one of them.
const SAME_MEANING = [
  ['scored', 'made', 'hit', 'smashed', 'notched', 'posted', 'put', 'up'],
  ['took', 'taken', 'claimed', 'picked', 'up', 'grabbed'],
  ['conceded', 'conceding', 'gave', 'given', 'away'],
  ['top', 'leading'],
  ['best', 'leading'],
];

// If our sentence has one of these, dropping it could turn the meaning around.
const MUST_KEEP = ['no', 'not', 'yet', 'won', 'tied', 'need', 'out', 'left', 'duck', 'required'];

const wordsIn = (text) => text.toLowerCase().match(/\d+(\.\d+)?|[a-z]+/g) ?? [];

// The numbers in order, each with the unit that follows it, such as "30 balls".
export function numbersIn(text) {
  const words = wordsIn(text);
  const numbers = [];
  for (let i = 0; i < words.length; i += 1) {
    const isWord = Object.hasOwn(NUMBER_WORDS, words[i]);
    if (!isWord && !/^\d/.test(words[i])) continue;
    const value = isWord ? NUMBER_WORDS[words[i]] : Number(words[i]);
    const unit = UNITS.test(words[i + 1] ?? '') ? words[i + 1] : '';
    numbers.push({ value, unit: unit.replace(/(es|s)$/, '') });
    if (unit) i += 1; // "3 sixes" is one number, not a 3 and a 6
  }
  return numbers;
}

export function checkSentence(sentence, ready) {
  if (!isPlainLine(sentence, 300)) return false;

  // The same names in the same order, so two players cannot be swapped.
  if (namesIn(sentence).join() !== namesIn(ready).join()) return false;

  // The same numbers in the same order, so runs and balls cannot be swapped.
  const expected = numbersIn(ready);
  const found = numbersIn(sentence);
  if (found.length !== expected.length) return false;
  const fits = found.every(
    ({ value, unit }, i) => value === expected[i].value && (!unit || unit === expected[i].unit),
  );
  if (!fits) return false;

  const readyWords = new Set(wordsIn(withoutNames(ready)));
  const words = wordsIn(withoutNames(sentence));
  const similar = SAME_MEANING.filter((group) => group.some((word) => readyWords.has(word))).flat();
  const known = (word) =>
    /^(\d|s$)/.test(word) || // numbers are checked above; "s" is from "Velkar's"
    Object.hasOwn(NUMBER_WORDS, word) ||
    readyWords.has(word) ||
    HARMLESS.has(word) ||
    similar.includes(word);
  return (
    words.every(known) &&
    MUST_KEEP.every((word) => !readyWords.has(word) || words.includes(word))
  );
}
