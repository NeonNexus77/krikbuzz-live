import { closestNames, editDistance, isOrdinary } from './closestName.js';
import { namesIn } from './names.js';
import { playersOf } from './askKeywords.js';

// The AI that hears a question also says which player it thinks was meant. That
// is only a hint: it is used when the word written down also LOOKS or SOUNDS
// like that player, so "soil" can become Sahil but "Rohit" never becomes Harit.

const words = (text) => new Set(text.trim().split(/\s+/));

// Real cricketers whose names are near ours. Never taken for one of our players.
const REAL = words(`virat kohli rohit sharma dhoni sachin tendulkar bumrah shubman gill jadeja hardik
  pandya rishabh pant rahul ishan kishan ashwin shami siraj jaiswal yadav shreyas iyer kuldeep steve smith
  warner cummins root stokes kane williamson babar azam villiers gayle sanju samson gaikwad axar patel`);

export const isRealName = (word) => REAL.has(word.toLowerCase().replace(/['’]s$/, ''));

// How a name roughly sounds: its consonants. Spellings that sound alike are made
// one, and an "h" inside a word is hardly heard.
export function soundOf(word) {
  const sound = word
    .toLowerCase()
    .replaceAll('ph', 'f')
    .replaceAll('w', 'v')
    .replace(/[cq]/g, 'k')
    .replaceAll('z', 's')
    .replace(/(?!^)h/g, '')
    .replace(/(.)\1+/g, '$1');
  return sound[0] + sound.slice(1).replace(/[aeiouy]/g, '');
}

function soundsLike(heard, name) {
  if (heard.length < 3 || Math.abs(heard.length - name.length) > 2) return false;
  if (heard.length >= 4 && editDistance(heard, name) <= 1) return true;
  return soundOf(heard).length >= 2 && soundOf(heard) === soundOf(name);
}

// The one run of unknown words in the question, which should be the name.
export function unknownRun(question) {
  const runs = [];
  let run = null;
  for (const match of question.matchAll(/([\p{L}\p{M}\p{N}]+)(?:['’]s\b)?/gu)) {
    const word = match[1].toLowerCase();
    if (isOrdinary(word)) run = null;
    else if (run) Object.assign(run, { words: [...run.words, word], end: match.index + match[1].length });
    else runs.push((run = { words: [word], start: match.index, end: match.index + match[1].length }));
  }
  return runs.length === 1 ? runs[0] : null;
}

// Returns the question to answer: what was heard, or the same with the hinted
// player's full name in place of a word that sounds like it.
export function withHintedPlayer(heard, player, teams) {
  if (!playersOf(teams).includes(player) || namesIn(heard).length > 0) return heard;
  // If the spelling already points at one player, that decides it.
  const near = closestNames(heard, teams);
  if (near && !near.choices) return heard;
  if (near && !near.choices.includes(player)) return heard;

  const run = unknownRun(heard);
  if (!run || run.words.some((word) => REAL.has(word))) return heard;
  const said = run.words.join('');
  // Several words must be like the whole name: "Ishan Kishan" is not "Ishaan".
  const full = player.toLowerCase();
  const forms = [full.replace(' ', ''), ...(run.words.length === 1 ? full.split(' ') : [])];
  if (!forms.some((form) => soundsLike(said, form))) return heard;
  return heard.slice(0, run.start) + player + heard.slice(run.end);
}
