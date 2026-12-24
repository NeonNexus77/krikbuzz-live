import {
  BLOCKED_PHRASES,
  BLOCKED_WORDS,
  INNOCENT_WORDS,
  SUSPICIOUS_PHRASES,
  SUSPICIOUS_WORDS,
} from './badWords.js';

// Characters often typed instead of letters.
const LOOK_ALIKES = { '@': 'a', 0: 'o', 1: 'i', 3: 'e', $: 's' };

// Makes different spellings of a text look the same.
function simplify(text) {
  return (
    text
      // Splits "é" into "e" + accent, and turns styled letters into plain ones.
      .normalize('NFKD')
      // Latin accents and the Hindi dot below (ड़ becomes ड).
      .replace(/[\u0300-\u036f\u093c]/g, '')
      // Invisible characters, which can be hidden inside a word.
      .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
      .replace(/ँ/g, 'ं') // the two Hindi nasal marks are often swapped
      .toLowerCase()
  );
}

// Only inside words with letters, so that a score like "100" stays a number.
function replaceLookAlikes(word) {
  if (!/[a-z]/.test(word) && word !== '@' && word !== '$') return word;
  return word.replace(/[@013$]/g, (c) => LOOK_ALIKES[c]);
}

const isLatin = (word) => /^[a-z]+$/.test(word);

// A pattern for a word that also matches it stretched: "ass" gives "as{2,}",
// which matches "asssss" but not "as". English words may end with an extra "s".
// Two-letter words are not stretched: "mc" must not match "MCC".
function stretched(word) {
  if (word.length < 3) return word;
  const parts = word.match(/(.)\1*/gu).map((run) => {
    return run.length === 1 ? `${run}+` : `${run[0]}{${run.length},}`;
  });
  return parts.join('') + (isLatin(word) ? 's?' : '');
}

function buildList(wordText, phrases) {
  const words = simplify(wordText).trim().split(/\s+/);
  return {
    words,
    whole: words.map((word) => new RegExp(`^${stretched(word)}$`, 'u')),
    // Short words are left out here: "class" spelled out must not match "ass".
    atEdge: words
      .filter((word) => word.length >= 4)
      .map((word) => new RegExp(`^${stretched(word)}|${stretched(word)}$`, 'u')),
    phrases: phrases.map((phrase) => {
      const pattern = simplify(phrase).split(' ').map(stretched).join(' ');
      return new RegExp(`(^| )${pattern}( |$)`, 'u');
    }),
  };
}

const BLOCKED = buildList(BLOCKED_WORDS, BLOCKED_PHRASES);
const SUSPICIOUS = buildList(SUSPICIOUS_WORDS, SUSPICIOUS_PHRASES);

// Splits a simplified text into what has to be checked.
function readWords(text) {
  // A word is letters, marks and digits, plus the characters used to disguise.
  // Everything else (space, dot, comma, dash...) separates words.
  const words = (text.match(/[\p{L}\p{M}\p{N}@$*]+/gu) ?? [])
    .map((word) => replaceLookAlikes(word.replace(/^\*+|\*+$/g, '')))
    .filter((word) => word !== '' && !INNOCENT_WORDS.includes(word));

  // Three or more single letters in a row: "f u c k" or "f.u.c.k".
  const spelled = [];
  let letters = '';
  for (const word of [...words, '']) {
    if (/^[a-z]$/.test(word)) {
      letters += word;
    } else {
      if (letters.length >= 3) spelled.push(letters);
      letters = '';
    }
  }

  // Words broken by signs without a space: "fu.ck" or "f*u*c*k".
  const joined = text
    .split(/\s+/)
    .map((chunk) => chunk.split(/[._*-]+/).filter(Boolean))
    .filter((parts) => parts.length > 1)
    .map((parts) => replaceLookAlikes(parts.join('')));

  return { words, spelled, joined };
}

function found(list, { words, spelled, joined }) {
  const sentence = words.join(' ');
  return (
    [...words, ...spelled, ...joined].some((word) => list.whole.some((re) => re.test(word))) ||
    // In spelled out letters, other letters can stick to the front or the end.
    spelled.some((word) => list.atEdge.some((re) => re.test(word))) ||
    list.phrases.some((re) => re.test(sentence))
  );
}

// "f**k": each star may stand for any one letter.
function isMaskedBadWord(word) {
  if (!word.includes('*') || !/\p{L}/u.test(word)) return false;
  const letters = [...word];
  return [...BLOCKED.words, ...SUSPICIOUS.words].some((bad) => {
    const real = [...bad];
    return real.length === letters.length && letters.every((c, i) => c === '*' || c === real[i]);
  });
}

// Returns 'block', 'suspicious' or 'ok'. Only whole words count, so "class",
// "Scunthorpe" and "Dickwella" are fine.
export function checkWords(text) {
  const read = readWords(simplify(text));
  if (found(BLOCKED, read)) return 'block';
  if (found(SUSPICIOUS, read) || read.words.some(isMaskedBadWord)) return 'suspicious';
  return 'ok';
}
