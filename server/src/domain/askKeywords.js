import { NAMES, NUMBER_WORDS } from './names.js';
import { OVERS_PER_INNINGS } from './rules.js';
import { TEAMS } from './teams.js';
import { STATS } from './askStats.js';

// Step 1 of "Ask the match": find the stat from the words of the question, with
// no AI. It answers only if EVERY word is understood, so that "top scorer of
// IPL" or "what is Kohli's score" are never answered with our numbers.

const words = (text) => new Set(text.trim().split(/\s+/));

// Words that may appear in any question without changing what it asks.
const FILLER = words(`what whats is are the a an of in on at for so far now right currently please tell
  me who has have had how many much was were did do does this that match game today their they it
  there been by any number and s inning innings kya hai hain ka ki ke ne kaun kon kis kisne kitne
  kitna kitni batao bata abhi tak mein me ye yeh se hua hue raha rahe tha the so hey today`);

// Each rule: the stat, a pattern the question must contain, the other words it
// may use, and sometimes a pattern it must not contain. The first rule that fits
// wins, so the narrower ones come first.
const rule = (stat, pattern, allowed, never) => ({ stat, pattern, allowed: words(allowed), never });
// "who bowled Velkar" and "who hit a six" ask for a person, not for a count.
const WHO = /\b(who|which|kaun|kon|kisne)\b/;
const MOST = '(most|sabse zyada|sabse jyada|highest number of)';
const MOST_WORDS = 'most sabse zyada jyada highest number hit hits maare maara lagaye lagaya batter batsman player';

const PARTNERSHIP = '(partnerships?|sajhedari|saajhedari)';
const PREVIOUS = '(last|previous|pichle|pichhle)';

const RULES = [
  rule('dotBalls', /\bdots?\b/,
    'dot dots ball balls bowled bowl bowling by total faced played dala dale daale daali dali phenke khele', WHO),
  rule('partnership',
    new RegExp(`^(?=.*\\b(biggest|best|highest|largest|top|sabse badi|sabse bada)\\b)(?=.*\\b(${PARTNERSHIP}|stand)\\b)`),
    'biggest best highest largest top sabse badi bada partnership partnerships stand sajhedari saajhedari run runs which between kiski kinke'),
  rule('currentPartnership', new RegExp(`\\b${PARTNERSHIP}\\b|\\bcurrent stand\\b`),
    'current partnership sajhedari saajhedari stand going on run runs balls between batting chal rahi'),
  rule('lastOvers', new RegExp(`\\b${PREVIOUS} overs\\b`),
    'last previous pichle pichhle overs runs run wickets wicket came scored made bane bana aaye fell fall gire gaye lost how score'),
  rule('strikeRate', /strike ?rate/, 'strike rate strikerate'),
  rule('economy', /economy/, 'economy rate'),
  rule('ducks', /\bducks?\b/, 'duck ducks out for batter batters batsman batsmen'),
  rule('fifties', /\bfifties\b/, 'fifties scored score scorer batter batters batsman batsmen made'),
  rule('biggestOver', /\b(biggest|best|most expensive|highest scoring|costliest) over\b|most runs in (an|one|a) over/,
    'biggest best most expensive highest scoring costliest over one runs run which'),
  rule('mostFours', new RegExp(`${MOST} (fours|chauke|chaukke)`), `fours chauke chaukke ${MOST_WORDS}`),
  rule('mostSixes', new RegExp(`${MOST} (sixes|chakke|chhakke)`), `sixes chakke chhakke ${MOST_WORDS}`),
  rule('bestBowler', /best (bowler|bowling)|most wickets|top (wicket ?taker|bowler)|highest wicket ?taker|(sabse zyada|sabse jyada) wickets?/,
    'best bowler bowling most wickets wicket top taker wickettaker highest sabse zyada jyada taken took liye liya which'),
  rule('topScorer', /top (run )?scorer|top scored|most runs|highest (run )?(scorer|score)|(sabse zyada|sabse jyada) runs?|best (batter|batsman)/,
    'top scorer scored score scores run runs most highest sabse zyada jyada banaye banaya best batter batsman which made'),
  rule('runRate', /run ?rate|required rate|\brrr\b|\bcrr\b/, 'run runrate rate required needed current rrr crr'),
  rule('lastWicket', /(last|aakhri) wicket|last out|who (got|was|is) out|kaun out/,
    'last wicket out got fell fall aakhri gira'),
  rule('lastOver', /(last|previous|pichle|pichhle) over/, 'last previous pichle pichhle over runs run came scored made bane'),
  rule('oversLeft', /(overs?|balls?) (are |is )?(left|remaining|bache|baki|baaki)|(bache|baki|baaki) (overs?|balls?)/,
    'overs over balls ball left remaining bache bachi baki baaki'),
  rule('score', /overs? (have |has |are )?(passed|done|gone|bowled|completed|finished)/,
    'overs over passed done gone bowled completed finished score'),
  rule('overRuns', /./, 'over runs run scored score came happened bane made went conceded'),
  rule('playerBowling', /bowl|wicket|figures|overs|concede|\bdid give\b|\bgave\b|\bgiven\b/,
    'bowl bowling bowled wickets wicket take taken took overs concede conceded runs run figures give gave given get got liye how', WHO),
  rule('playerBatting', /./,
    `runs run score scored batting balls face faced fours sixes hit made banaye banaya out get got performance
    doing performing performed perform going kaisa khel make makes making smash smashed bat batted play
    playing played still dismissed boundary boundaries about show`),
  rule('target', /target|\bneed(s|ed)?\b|required|chahiye|chahie|\bchas(e|ing)\b|lakshya|how many more/,
    'target need needs needed required chahiye chahie chase chasing runs run win to balls ball more get score lakshya jeetne liye team'),
  rule('extras', /\bextras?\b|\bwides?\b|\bno ?balls?\b|\bbyes?\b/,
    'extras extra wides wide no balls ball noballs noball byes bye leg given bowled runs run'),
  rule('totalFours', /\bfours\b|chauke|chaukke/, 'fours chauke chaukke total hit lage lagaye maare', WHO),
  rule('totalSixes', /\bsixes\b|chakke|chhakke/, 'sixes chakke chhakke total hit lage lagaye maare', WHO),
  rule('batting', /batting|on strike|at the crease|striker|batsmen? now|batters? now/,
    'batting bat batter batters batsman batsmen striker strike crease team kar which'),
  rule('bowling', /bowling|current bowler|bowler now/, 'bowling bowler bowls current kar which'),
  rule('result', /\bwho won\b|result|winner|winning|\bwon\b|ahead|jeet raha|\bjeeta\b|\bjeeti\b|who win\b/,
    'won win winner winning result ahead jeeta jeeti jeet raha rahi team which'),
  rule('teams', /teams?.*\b(playing|play|khel)|who (is|are) playing|which teams|kaun.*khel/,
    'teams team playing play khel vs which between'),
  rule('wickets', /wickets?\b/, 'wickets wicket fallen fell lost down gire gira gaye gone out total'),
  rule('score', /\bscore(board|card)?\b|how many runs|kitne runs?|kitna runs?/,
    'score scoreboard scorecard runs run banaye banaya make made scored team current total'),
];

// Every word the keyword step knows.
export const KNOWN_WORDS = new Set([...FILLER, ...RULES.flatMap((r) => [...r.allowed])]);

const ORDINALS = `first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth
  thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth`.split(/\s+/);

const LAST_OVERS = new RegExp(
  `\\b(?:last|previous|pichle|pichhle) (\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')}) overs?\\b`,
  'g',
);

const isTeam = (name) => TEAMS.some((team) => team.name === name);

// Takes the names, over number and innings number out of a question.
export function readQuestion(question) {
  const found = { players: new Set(), teams: new Set(), over: null, innings: null, last: null };
  let text = question
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[-–—]/g, ' ')
    .replace(/\b4s\b/g, 'fours')
    .replace(/\b6s\b/g, 'sixes')
    .replace(/\b(50s|half centur(y|ies))\b/g, 'fifties')
    .replace(/\b(can|could) you\b/g, ' ');

  // Two words first, so "neon otters" is one name.
  for (const form of [...NAMES.keys()].sort((a, b) => b.length - a.length)) {
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${form}(?![\\p{L}\\p{N}])`, 'gu'), () => {
      const name = NAMES.get(form);
      found[isTeam(name) ? 'teams' : 'players'].add(name);
      return ' ';
    });
  }

  // Replaces a phrase such as "over 5" with "left" and remembers its number.
  const take = (pattern, key, value, left = ' ') => {
    text = text.replace(pattern, (...match) => {
      found[key] = value(match);
      return left;
    });
  };
  // "last 5 overs" and "pichle five over".
  take(LAST_OVERS, 'last', (m) => NUMBER_WORDS[m[1]] ?? Number(m[1]), ' last overs ');
  take(/\b(first|1st|pehl[ie]) innings?\b|\binnings? (1|one)\b/g, 'innings', () => 1);
  take(/\b(second|2nd|d[uo]osr[ie]|dusr[ie]) innings?\b|\binnings? (2|two)\b/g, 'innings', () => 2);
  take(/\bover (?:number |no\.? )?(\d{1,2})\b/g, 'over', (m) => Number(m[1]), ' over ');
  take(/\b(\d{1,2}) ?(?:st|nd|rd|th|ve|vein|wein) over\b/g, 'over', (m) => Number(m[1]), ' over ');
  take(new RegExp(`\\b(${ORDINALS.join('|')}) over\\b`, 'g'), 'over', (m) => ORDINALS.indexOf(m[1]) + 1, ' over ');

  found.words = text.match(/[\p{L}\p{M}\p{N}.]*[\p{L}\p{M}\p{N}]/gu) ?? [];
  return found;
}

// Numbers still left in the question, in digits or words.
export function numbersLeft(found) {
  return found.words.flatMap((word) => {
    if (/^\d+(\.\d+)?$/.test(word)) return [Number(word)];
    return Object.hasOwn(NUMBER_WORDS, word) ? [NUMBER_WORDS[word]] : [];
  });
}

// The players of the two teams of this game.
export const playersOf = (teams) =>
  TEAMS.filter((t) => teams.includes(t.name)).flatMap((t) => t.players);

// "Is this the first or second innings?" has both numbers in it, so it is
// recognised as a whole sentence and in no other way.
const WHICH_INNINGS =
  /^\s*(?:(?:is (?:this|it) |this is )?(?:the )?(?:first|1st) (?:innings? )?or (?:the )?(?:second|2nd) innings?|which innings?(?: is (?:it|this|going on)| are we in)?(?: now)?|(?:abhi )?(?:kaunsi|konsi|kaun si) innings?(?: hai| chal rahi hai)?)[\s?.!]*$/i;

// Returns { stat, params }, or null if the question is not fully understood.
export function keywordStat(question, teams) {
  if (WHICH_INNINGS.test(question)) return { stat: 'innings', params: {} };
  const found = matchRules(question, teams);
  if (found) return found;
  // "How many ends" and "how many rounds" are how "how many runs" is often heard.
  const asRuns = question.replace(/\bhow many (ends|rounds)\b/i, 'how many runs');
  return asRuns === question ? null : matchRules(asRuns, teams);
}

function matchRules(question, teams) {
  const found = readQuestion(question);
  const [player, ...morePlayers] = found.players;
  const [team, ...moreTeams] = found.teams;
  if (morePlayers.length || moreTeams.length) return null;
  if (player && !playersOf(teams).includes(player)) return null;
  if (team && !teams.includes(team)) return null;
  const isOver = (number) => number === null || (number >= 1 && number <= OVERS_PER_INNINGS);
  if (!isOver(found.over) || !isOver(found.last)) return null;

  const values = { player, team, over: found.over, innings: found.innings, last: found.last };
  const given = Object.entries(values).filter(([, value]) => value);
  const params = Object.fromEntries(given);
  const text = found.words.join(' ');

  for (const { stat, pattern, allowed, never } of RULES) {
    const { uses, needs } = STATS.find((s) => s.id === stat);
    const fits =
      pattern.test(text) &&
      !never?.test(text) &&
      needs.every((key) => key in params) &&
      given.every(([key]) => uses.includes(key)) &&
      found.words.every((word) => FILLER.has(word) || allowed.has(word));
    if (fits) return { stat, params };
  }
  return null;
}
