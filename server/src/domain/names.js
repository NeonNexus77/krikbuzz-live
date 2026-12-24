import { TEAMS } from './teams.js';

// Finding team and player names, and number words, in a sentence. Used to check
// what the AI wrote and to read fans' questions.

export const NUMBER_WORDS = {
  zero: 0, nought: 0, nil: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
};

// Every way of writing a name (in small letters) -> the full name. First names
// and surnames are never reused, so one word always means one player or team.
export const NAMES = new Map();
for (const { name, players } of TEAMS) {
  for (const full of [name, ...players]) {
    for (const form of [full, ...full.split(' ')]) NAMES.set(form.toLowerCase(), full);
  }
}

// Longer forms first, so "Arin Velkar" counts once and not as two names.
const PATTERN = new RegExp(
  `\\b(${[...NAMES.keys()].sort((a, b) => b.length - a.length).join('|')})\\b`,
  'gi',
);

// The full names mentioned, in the order they appear.
export function namesIn(text) {
  return [...text.matchAll(PATTERN)].map((match) => NAMES.get(match[0].toLowerCase()));
}

export const withoutNames = (text) => text.replace(PATTERN, ' ');

// What every AI sentence must be: one line of plain English, with no links or
// markup. Other scripts are refused, because our checks could not read them.
export function isPlainLine(text, maxLength) {
  return (
    typeof text === 'string' &&
    text.length >= 5 &&
    text.length <= maxLength &&
    /^[A-Za-z0-9 .,'’!?;:()\-–—]+$/.test(text) &&
    !/https?:|\bwww\b|\.(com|in|org|net|io)\b/i.test(text)
  );
}
