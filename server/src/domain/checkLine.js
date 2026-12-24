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
    'keeper|wicket ?keeper|fielders?|drives?|driven|drove|pull(s|ed)?|cuts?|sweeps?|swept|flick(s|ed)?',
    'slash(es|ed|ing)?|clip(s|ped|ping)?|work(s|ed|ing)?|push(es|ed|ing)?|guid(es?|ed|ing)',
    'tap(s|ped|ping)?|steer(s|ed|ing)?|whip(s|ped|ping)?|carv(es?|ed|ing)|swat(s|ted|ting)?',
    'paddl(es?|ed|ing)|tuck(s|ed|ing)?|dab(s|bed)?|chip(s|ped)?|drill(s|ed)?|straight',
    'loft(s|ed)?|scoop(s|ed)?|hooks?|glances?|punch(es|ed)?|nudge(s|d)?|slog(s|ged)?|yorker|bouncer',
    'full|short|length|seam|swing|spin(ner)?|pace(r)?|turn(s|ed|ing)?|slower|googly|edge(s|d)?|nick(s|ed)?',
    'off stump|off side|leg side|leg stump|middle|air|defend(s|ed|ing)?|defen[cs](e|ive)|block(s|ed)?|beats?|beaten|behind|ripper|jaffer',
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
    'collapse|all out|match|game|average|powerplay|maiden|get(s|ting)? going|off the mark',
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
export const whyRejected = (line, ball) => refusal(line, ball)?.why ?? null;

// The same, with the word that was wrong ('' if no single word was), so the AI
// can be told what to correct. null if the line fits.
export function refusal(line, ball) {
  if (!isPlainLine(line, MAX_LINE)) return { why: 'shape', word: '' };
  // Small letters, and "no-ball", "noball" and "no ball" all written one way.
  let text = line
    .toLowerCase()
    .replace(/[-–—]/g, ' ')
    .replace(/\bnoball/g, 'no ball')
    .replace(/\brunout/g, 'run out')
    .replace(/\s+/g, ' ');
  const name = wrongName(line, text, ball);
  if (name !== null) return { why: 'name', word: name };
  const number = wrongNumber(text, ball);
  if (number !== null) return { why: 'number', word: number };
  const event = wrongEvent(text, ball);
  if (event !== null) return { why: 'event', word: event };
  if (!rolesFit(text, ball)) return { why: 'role', word: '' };
  // A four does go to the rope.
  if (ball.batterRuns === 4) text = text.replace(/\bto the (ropes?|fence)\b/g, ' ');
  const invented = INVENTED.exec(text);
  return invented ? { why: 'invented detail', word: invented[0] } : null;
}

// Words that may have a capital letter in the middle of a sentence, as in
// "CRACKING BOUNDARY!" or "FOUR MORE!".
const SHOUTS = /^(four|six|out|wide|no|ball|bowled|caught|stumped|lbw|run|dot|wicket|gone|i|boundary|more|maximum|single|huge|massive|big|cracking|brilliant|magnificent|superb|what|a)$/;

// Only the batter, the bowler, whoever is out, and the two teams may be named.
// Returns a word that breaks this, or null.
function wrongName(line, text, ball) {
  const people = [ball.batter, ball.bowler, ball.wicket?.playerOut].filter(Boolean);
  const allowed = [...people, ball.battingTeam, ball.bowlingTeam];
  const allowedWords = new Set(allowed.flatMap((name) => name.toLowerCase().split(' ')));

  for (const word of text.match(/[a-z]+/g) ?? []) {
    if (NAMES.has(word) && !allowedWords.has(word)) return word;
  }
  // Someone we have never heard of: a capital letter inside a sentence.
  for (const match of line.matchAll(/[A-Za-z]+/g)) {
    const before = line.slice(0, match.index).trimEnd();
    const startsSentence = before === '' || /[.!?:;]$/.test(before);
    const word = match[0].toLowerCase();
    if (startsSentence || !/^[A-Z]/.test(match[0]) || word === 's') continue;
    if (!allowedWords.has(word) && !SHOUTS.test(word)) return match[0];
  }
  return null;
}

// Every number, in digits or words, must be one of this ball's runs. The over
// number does not count: in over 4, "four" is still wrong for a dot ball.
// Returns a number that breaks this, or null.
function wrongNumber(text, ball) {
  const { batterRuns, extras, runs } = ball;
  const own = [batterRuns, extras, runs];
  const byes = ball.extraType === 'bye' || ball.extraType === 'legbye';
  const ordinal = /\d+[a-z]+/.exec(text); // "4th", "6s"
  if (ordinal) return ordinal[0];

  const found = text.match(/\d+(\.\d+)?|\b[a-z]+\b/g) ?? [];
  for (const [index, word] of found.entries()) {
    if (word === `${ball.over}.${ball.ball}`) continue;
    let value;
    if (/^\d/.test(word)) value = Number(word);
    else if (word === 'fours') value = 4;
    else if (word === 'sixes') value = 6;
    else if (Object.hasOwn(NUMBER_WORDS, word)) value = NUMBER_WORDS[word];
    else continue;
    if (!own.includes(value)) return word;
    // "a four" or "a six" says more than the number: it was hit there.
    const counted = found[index + 1] === 'runs' && value === runs;
    const reached = batterRuns === value || (byes && extras === value);
    if ((value === 4 || value === 6) && !counted && !reached) return word;
  }
  return null;
}

// Nothing may be claimed that did not happen. Returns the words that claim
// it ('' if something that must be said is missing), or null.
function wrongEvent(text, ball) {
  const { batterRuns, extras, runs, extraType, wicket } = ball;
  const ran = runsRan(ball);
  const kind = wicket?.kind;
  const byes = extraType === 'bye' || extraType === 'legbye';
  const bowlersWicket = Boolean(wicket) && kind !== 'runout';
  // "a dot ball bowled by Morrow" is about the delivery, not a wicket.
  const delivery = `\\b(ball|delivery|dot|wide) bowled (?=(by|from) (${ball.bowler.toLowerCase().replace(' ', '|')})\\b)`;
  const said = text.replace(new RegExp(delivery, 'g'), '$1 ');
  let rest = said;

  // The words, if they are in the line. They are then taken out, so that the
  // "ball" of "no ball" or the "run" of "run out" is not judged again.
  const says = (words) => {
    const found = words.exec(rest)?.[0];
    rest = rest.replace(new RegExp(words.source, 'g'), ' ');
    return found;
  };
  const claims = [
    [/\brun out\b/, kind === 'runout'],
    [/\bno ball(s)?\b/, extraType === 'noball'],
    [/\b(no runs?|zero runs?|without a run|nothing|scoreless)\b/, runs === 0],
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
    [/\b(lbw|traps?|trapped|plumb)\b/, kind === 'lbw'],
    [/\b(stumped|stumping)\b/, kind === 'stumped'],
    [/\bstumps?\b/, kind === 'bowled' || kind === 'stumped'],
    [/\bbowled\b/, kind === 'bowled'],
  ];
  for (const [words, happened] of claims) {
    const found = says(words);
    if (found && !happened) return found;
  }
  // The first match of a pattern in what is left, if it is not allowed.
  const bad = (pattern, allowed) => (allowed ? undefined : pattern.exec(rest)?.[0]);
  const wrong =
    // "not", "no" and "n't" can turn any true sentence into a false one.
    bad(/\b(not|no|never|nor|neither|none|cannot)\b|n['’]t\b/, false) ??
    bad(/\bruns?\b/, runs !== 0) ??
    // "a free run" is one run, not the five of a long wide.
    bad(/\ban? (\w+ )?run\b/, runs === 1 || batterRuns === 1) ??
    bad(BATTING, batterRuns !== 0) ??
    bad(GETTING, batterRuns > 0 || byes || bowlersWicket);
  if (wrong !== undefined) return wrong;
  // Byes are not the batter's runs, so the line must say what they were.
  if (byes && !/\bbyes?\b/.test(said)) return '';

  const saysWicket = WICKET.exec(said)?.[0];
  if (wicket) return saysWicket ? null : '';
  return saysWicket ?? null;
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
  // A wide is not the batter's run.
  if (ball.extraType === 'wide' && !wicket) {
    const given = '(gives|giving|gifts|gifting|awards|awarding|offers|offering|hands|handing)';
    if (has(`${given} ${batting}`) || has(`(run|runs) (to|for) ${batting}`)) return false;
  }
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
