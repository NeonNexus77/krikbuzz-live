import { NAMES, NUMBER_WORDS, isPlainLine } from './names.js';
import { runsRan } from './rules.js';

// Does an AI commentary line fit its ball? The rule when in doubt: say no. A
// good line that is refused is only replaced by a ready-made one.

const MAX_LINE = 160;

// Details that are never in our ball data, so the AI could only invent them.
// Also words that compare, predict or turn a sentence into a "maybe".
const INVENTED = new RegExp(
  `\\b(${[
    // where the ball went and how it was played or bowled
    'covers?|point|mid ?wicket|mid ?on|mid ?off|mid|long|deep|square|fine|slips?|gully|third man',
    'keeper|wicket ?keeper|fielders?|drives?|driven|pull(s|ed)?|cuts?|sweeps?|swept|flick(s|ed)?',
    'loft(s|ed)?|scoop(s|ed)?|hooks?|glances?|punch(es|ed)?|nudge(s|d)?|slog(s|ged)?|yorker|bouncer',
    'full|short|length|seam|swing|spin(ner)?|pace(r)?|turn(s|ing)?|slower|googly|edge(s|d)?|nick(s|ed)?',
    'off stump|off side|leg side|leg stump|middle|air|defend(s|ed)?|block(s|ed)?|beats?|beaten',
    'leaves?|miss(es|ed)?|dives?|throws?|threw|gloves?|helmet|skipper',
    // the place, the crowd and the weather
    'sky|stands?|crowd|stadium|fans|roars?|cheers?|pitch|ground|ropes?|fence|roof',
    'weather|rain|dew|sun|night|evening|umpire|review|appeals?|drop(s|ped)?|free hit',
    // history, milestones and the state of the match
    'records?|milestone|career|season|tournament|history|historic|debut|captain|veteran|young|star',
    'first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|final|opening|form',
    'again|another|consecutive|streak|row|back to back|finally|still|yet|already|ever|earlier',
    'previous|before|twice|century|ton|hat ?trick|total|the score|target|chase|chasing|wins?',
    'winning|won|victory|defeat|leads?|trail|needs?|needed|required|rate|partnership|innings',
    'collapse|all out|match|game|average|powerplay|maiden',
    'push(es|ed|ing)?',
    // where in an over or spell the ball came
    'start(s|ed|ing)?|begin(s|ning)?|began|end(s|ed|ing)?|finish(es|ed|ing)?|complete(s|d)?',
    'conclude(s|d)?|close(s|d)?|closing|open(s|ed)?|wraps?|wrapped|spell|kicks? off|rounds? off',
    // maybe, nearly, not quite
    'almost|nearly|could|would|should|might|may|if|chance|close|surviv(es|ed)|safe',
  ].join('|')})\\b`,
);

const BATTING = /\b(hits?|hitting|smash(es|ed)?|crack(s|ed)?|launch(es|ed)?|clubs?|clubbed|blast(s|ed)?|thump(s|ed)?|slam(s|med)?|sends?|sent|finds?|found|scores?|scored|muscles?)\b/;
const GETTING = /\b(takes?|took|picks? up|picked up|collects?|collected|adds?|added|gets?|got|claims?|strikes?|struck)\b/;
const WICKET = /\b(out|wicket|gone|dismissed|dismissal|departs|departure|falls|fallen|walks?|breakthrough|removes|dismisses|bowled|caught|lbw|stumped)\b/;

export const checkLine = (line, ball) => whyRejected(line, ball) === null;

// The kind of check the line fails, or null if it fits.
export function whyRejected(line, ball) {
  if (!isPlainLine(line, MAX_LINE)) return 'shape';
  // Small letters, and "no-ball", "noball" and "no ball" all written one way.
  const text = line
    .toLowerCase()
    .replace(/[-–—]/g, ' ')
    .replace(/\bnoball/g, 'no ball')
    .replace(/\brunout/g, 'run out')
    .replace(/\s+/g, ' ');
  if (!namesFit(line, text, ball)) return 'name';
  if (!numbersFit(text, ball)) return 'number';
  if (!eventsFit(text, ball)) return 'event';
  if (!rolesFit(text, ball)) return 'role';
  return INVENTED.test(text) ? 'invented detail' : null;
}

// Words that may have a capital letter in the middle of a sentence.
const SHOUTS = /^(four|six|out|wide|no|ball|bowled|caught|stumped|lbw|run|dot|wicket|gone|i)$/;

// Only the batter, the bowler, whoever is out, and the two teams may be named.
function namesFit(line, text, ball) {
  const people = [ball.batter, ball.bowler, ball.wicket?.playerOut].filter(Boolean);
  const allowed = [...people, ball.battingTeam, ball.bowlingTeam];
  const allowedWords = new Set(allowed.flatMap((name) => name.toLowerCase().split(' ')));

  for (const word of text.match(/[a-z]+/g) ?? []) {
    if (NAMES.has(word) && !allowedWords.has(word)) return false;
  }
  // Someone we have never heard of: a capital letter inside a sentence.
  for (const match of line.matchAll(/[A-Za-z]+/g)) {
    const before = line.slice(0, match.index).trimEnd();
    const startsSentence = before === '' || /[.!?:;]$/.test(before);
    const word = match[0].toLowerCase();
    if (startsSentence || !/^[A-Z]/.test(match[0]) || word === 's') continue;
    if (!allowedWords.has(word) && !SHOUTS.test(word)) return false;
  }
  return true;
}

// Every number, in digits or words, must be one of this ball's runs. The over
// number does not count: in over 4, "four" is still wrong for a dot ball.
function numbersFit(text, ball) {
  const { batterRuns, extras, runs } = ball;
  const own = [batterRuns, extras, runs];
  const byes = ball.extraType === 'bye' || ball.extraType === 'legbye';
  if (/\d[a-z]/.test(text)) return false; // "4th", "6s"

  const found = text.match(/\d+(\.\d+)?|\b[a-z]+\b/g) ?? [];
  for (const [index, word] of found.entries()) {
    if (word === `${ball.over}.${ball.ball}`) continue;
    let value;
    if (/^\d/.test(word)) value = Number(word);
    else if (word === 'fours') value = 4;
    else if (word === 'sixes') value = 6;
    else if (Object.hasOwn(NUMBER_WORDS, word)) value = NUMBER_WORDS[word];
    else continue;
    if (!own.includes(value)) return false;
    // "a four" or "a six" says more than the number: it was hit there.
    const counted = found[index + 1] === 'runs' && value === runs;
    const reached = batterRuns === value || (byes && extras === value);
    if ((value === 4 || value === 6) && !counted && !reached) return false;
  }
  return true;
}

// Nothing may be claimed that did not happen.
function eventsFit(text, ball) {
  const { batterRuns, extras, runs, extraType, wicket } = ball;
  const ran = runsRan(ball);
  const kind = wicket?.kind;
  const byes = extraType === 'bye' || extraType === 'legbye';
  const bowlersWicket = Boolean(wicket) && kind !== 'runout';
  let rest = text;

  // True if the words are in the line. They are then taken out, so that the
  // "ball" of "no ball" or the "run" of "run out" is not judged again.
  const says = (words) => {
    const before = rest;
    rest = rest.replace(new RegExp(words.source, 'g'), ' ');
    return rest !== before;
  };
  const claims = [
    [/\brun out\b/, kind === 'runout'],
    [/\bno ball(s)?\b/, extraType === 'noball'],
    [/\b(no runs?|without a run|nothing|scoreless)\b/, runs === 0],
    [/\bleg byes?\b/, extraType === 'legbye'],
    [/\bleg before\b/, kind === 'lbw'],
    [/\bbyes?\b/, extraType === 'bye'],
    [/\bwides?\b/, extraType === 'wide'],
    [/\bextras?\b/, extras > 0],
    [/\bdot\b/, runs === 0],
    [/\bboundar(y|ies)\b/, batterRuns === 4 || batterRuns === 6 || (byes && extras === 4)],
    [/\bmaximum\b/, batterRuns === 6],
    [/\bsingle\b/, ran === 1 && extraType !== 'wide'],
    [/\b(couple|double|brace|pair)\b/, ran === 2 && extraType !== 'wide'],
    [/\b(caught|catch(es)?)\b/, kind === 'caught'],
    [/\b(lbw|trapped|plumb)\b/, kind === 'lbw'],
    [/\b(stumped|stumping)\b/, kind === 'stumped'],
    [/\bstumps?\b/, kind === 'bowled' || kind === 'stumped'],
    [/\bbowled\b/, kind === 'bowled'],
  ];
  for (const [words, happened] of claims) {
    if (says(words) && !happened) return false;
  }
  // "not", "no" and "n't" can turn any true sentence into a false one.
  if (/\b(not|no|never|nor|neither|none|cannot)\b|n['’]t\b/.test(rest)) return false;
  if (/\bruns?\b/.test(rest) && runs === 0) return false;
  // "a free run" is one run, not the five of a long wide.
  if (/\ban? (\w+ )?run\b/.test(rest) && runs !== 1 && batterRuns !== 1) return false;
  // Byes are not the batter's runs, so the line must say what they were.
  if (byes && !/\bbyes?\b/.test(text)) return false;
  if (BATTING.test(rest) && batterRuns === 0) return false;
  if (GETTING.test(rest) && !(batterRuns > 0 || byes || bowlersWicket)) return false;

  const saysWicket = WICKET.test(text);
  return wicket ? saysWicket : !saysWicket;
}

// The right person must do the right thing.
function rolesFit(text, ball) {
  const { batter, bowler, wicket } = ball;
  const any = (name) => `(?:${[name, ...name.split(' ')].join('|')})`.toLowerCase();
  const has = (pattern) => new RegExp(`\\b${pattern}\\b`).test(text);
  const batting = any(batter);
  const bowling = any(bowler);

  if (has(`${batting} (bowls|delivers|concedes|sends down)`)) return false;
  if (has(`(wide|no ball|delivery|bowled|caught|stumped) (from |by |off )?${batting}`)) return false;
  if (has(`${bowling} (faces|hits|smashes|scores|takes a single|picks up|finds)`)) return false;
  if (has(`(?<!lbw )to ${bowling}`)) return false; // "lbw to" the bowler is right
  if (!wicket) return !has(`(for|of) (the )?${any(ball.bowlingTeam)}`);

  // A run out is not the bowler's doing.
  if (wicket.kind === 'runout' && /\b(strikes|removes|dismisses|claims|takes|gets)\b/.test(text)) {
    return false;
  }
  const out = any(wicket.playerOut);
  // The non-striker can only be run out, and then the line must name him.
  if (wicket.playerOut !== batter && !has(out)) return false;
  for (const name of [batter, bowler].filter((n) => n !== wicket.playerOut)) {
    const other = any(name);
    const goes = 'out|gone|run out|dismissed|bowled|caught|lbw|stumped|departs|falls|walks?|trapped';
    if (has(`${other} (is |was |has been |has to |gets |got )?(${goes})`)) return false;
    if (has(`(removes|dismisses|traps|stumps|wicket of|loses?) ${other}`)) return false;
  }
  return true;
}
