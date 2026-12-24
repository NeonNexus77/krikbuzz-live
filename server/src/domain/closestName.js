import { KNOWN_WORDS } from './askKeywords.js';
import { NAMES, NUMBER_WORDS } from './names.js';
import { TEAMS } from './teams.js';

// Our names are invented, so speech recognition (and typing) often spells them
// a little wrong. This finds the closest name among the players and teams of
// THIS match. It only changes names; every number still comes from the balls.

const list = (text) => text.trim().split(/\s+/);

// Cricket words, also ones we have no figures for. Without this list, "maiden"
// would be answered with: I can't find "maiden" in this match.
const CRICKET = `dot dots maiden maidens partnership partnerships stand stands sajhedari saajhedari
  powerplay powerplays power play plays death middle economy economies average averages strike rate boundary boundaries
  yorker yorkers bouncer bouncers full toss googly spin spinner spinners pace pacer pacers seamer
  swing delivery deliveries catch catches caught stumping stumpings stumped lbw bowled run out
  review drs appeal free hit hat trick tricks hattrick hattricks century centuries hundreds half fifty fifties
  duck ducks toss tosses stump stumps wicketkeepers umpire umpires captain captains keeper keepers wicketkeeper fielder fielders
  batter batters batsman batsmen bowler bowlers allrounder sixer sixers chauka chakka pitch`;

// Words of ordinary questions. They are never read as a name.
const COMMON = new Set([
  ...KNOWN_WORDS,
  ...Object.keys(NUMBER_WORDS),
  ...list(CRICKET),
  ...list(`runs run over overs chase chasing target four fours six sixes wicket wickets ball balls
    who what whats where when why how which other others another man main very more most than then
    there here their them his her he she him you your we our can could will would should please
    tell give show name any so and hey is am i not no yes or but if from with about like
    kya kaun bhai yaar team teams player players match score captain world cup ipl year last next
    first second third fourth fifth sixth seventh eighth ninth tenth yesterday tomorrow today
    history ever career record season predict chance odds think going gonna likely`),
]);

export const isOrdinary = (word) => COMMON.has(word) || /\d/.test(word);

// How many letters may be wrong. Short names have to be exact.
const allowed = (length) => (length <= 5 ? 0 : length <= 7 ? 1 : 2);

// The number of letters to add, remove or change to turn one word into another.
export function editDistance(a, b) {
  let above = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const change = above[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      row.push(Math.min(change, above[j] + 1, row[j - 1] + 1));
    }
    above = row;
  }
  return above[b.length];
}

const joined = (text) => text.toLowerCase().replaceAll(' ', '');

// Full names, first names and surnames of both teams and their players.
function formsOf(teams) {
  return TEAMS.filter((t) => teams.includes(t.name))
    .flatMap((t) => [t.name, ...t.players])
    .flatMap((full) => [full, ...full.split(' ')].map((form) => ({ full, form: joined(form) })));
}

// The closest names to a few words, best first: [{ full, distance, length }].
function closest(words, forms) {
  const heard = words.join('');
  // A word that is exactly someone else's name is never taken for another.
  const others = (full) => words.some((w) => NAMES.has(w) && !full.toLowerCase().split(' ').includes(w));
  const best = new Map();
  for (const { full, form } of forms) {
    if (Math.abs(form.length - heard.length) > 3 || others(full)) continue;
    const distance = editDistance(heard, form);
    if (!best.has(full) || distance < best.get(full).distance) {
      best.set(full, { full, distance, length: form.length });
    }
  }
  return [...best.values()].sort((a, b) => a.distance - b.distance);
}

// Returns null if there is nothing to correct. Otherwise { question, choices }:
// the question with full correct names, and, if two names fit one place about
// equally well, those two in "choices" (the question then holds the first).
export function closestNames(question, teams) {
  const forms = formsOf(teams);
  const found = [...question.matchAll(/([\p{L}\p{M}\p{N}]+)(?:['’]s\b)?/gu)].map((match) => ({
    word: match[1].toLowerCase(),
    start: match.index,
    end: match.index + match[1].length,
  }));
  const fixes = [];
  let choices = null;
  for (let i = 0; i < found.length; i += 1) {
    // Three words first: a name can be heard in pieces, such as "van dekar".
    for (let size = 3; size >= 1; size -= 1) {
      const part = found.slice(i, i + size);
      const words = part.map((p) => p.word);
      if (part.length < size || words.every(isOrdinary)) continue;
      const [first, ...others] = closest(words, forms);
      if (!first || first.distance > allowed(first.length)) continue;
      // An ordinary word belongs to a name only if the pieces spell it exactly,
      // as in "Varad kar".
      if (first.distance > 0 && words.some(isOrdinary)) continue;

      // Anything but a name written the normal way is put right.
      if (first.distance > 0 || !NAMES.has(words.join(' '))) {
        // An unknown word beside it is probably the rest of someone else's
        // name ("Ishan Kishan"), so then nothing is guessed at all.
        const beside = [found[i - 1], found[i + size]].filter(Boolean);
        if (beside.some(({ word }) => !isOrdinary(word) && !NAMES.has(word))) return null;
        // Other names that are nearly as close, and close for their length.
        const rivals = others.filter(
          (o) => o.distance <= first.distance + 1 && o.distance <= Math.floor(o.length / 3),
        );
        if (rivals.length > 0) {
          // Three names, or two unclear places: too unsure to ask plainly.
          if (choices || rivals.length > 1) return null;
          choices = [first.full, rivals[0].full];
        }
        fixes.push({ start: part[0].start, end: part.at(-1).end, name: first.full });
      }
      i += size - 1;
      break;
    }
  }
  if (fixes.length === 0) return null;

  let fixed = question;
  for (const { start, end, name } of fixes.reverse()) {
    fixed = fixed.slice(0, start) + name + fixed.slice(end);
  }
  return { question: fixed, choices };
}
