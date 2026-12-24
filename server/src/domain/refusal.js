import { keywordStat, playersOf } from './askKeywords.js';
import { closestNames } from './closestName.js';
import { isRealName, unknownRun } from './heardName.js';
import { NAMES } from './names.js';
import { findTeam } from './teams.js';

// What to say when a question cannot be answered: one short line that fits it.
// No AI is used, and if there is any doubt the last, general line is given.

export const CANNOT = "I can't answer that from this match's data.";
export const NO_PREDICTION = "I can't predict. I only know what has happened so far.";

const FUTURE =
  /\b(predict\w*|will|would|should|going to|gonna|likely|chance|odds|think|jeetega|jeetegi|jitega)\b/i;
const OTHER_MATCHES = /\b(world|cup|ipl|odi|t20is?|yesterday|history|ever|career|record|season|(19|20)\d\d)\b/i;
// Words that show a question is about a player.
const ABOUT_PLAYER =
  /\b(how (is|was|did|many|much)|runs?|wickets?|score[ds]?|out|doing|playing|batting|bowling|bowled|sixes|fours|strike ?rate|economy|taken|hit|faced)\b/i;
const LONGEST_NAME = 30;

export function refusalFor(question, teams) {
  if (FUTURE.test(question)) return NO_PREDICTION;
  if (OTHER_MATCHES.test(question)) return CANNOT;

  // The one run of words that no ordinary question has: probably a name.
  const run = unknownRun(question);
  if (!run) return CANNOT;

  const ours = NAMES.get(run.words.join(' '));
  if (ours) {
    if (teams.includes(ours) || playersOf(teams).includes(ours)) return CANNOT;
    return `${ours} ${findTeam(ours) ? 'are' : 'is'} not playing in this match.`;
  }

  // A name of ours spelled a little wrong: saying "not found" would be false.
  if (closestNames(question, teams)) return CANNOT;
  const before = question.slice(0, run.start);
  if (/\b(the|a|an)\s+$/i.test(before) || !ABOUT_PLAYER.test(question)) return CANNOT;
  // Would the question be understood with one of our players in that place?
  const player = playersOf(teams)[0];
  const asked = before + player + question.slice(run.end);
  if (!keywordStat(asked, teams)?.params.player) return CANNOT;

  // "onions Virat Kohli": only the real cricketer's name is said back.
  const said = question.slice(run.start, run.end);
  const real = said.split(/\s+/).filter(isRealName).join(' ');
  const name = real || said;
  return name.length > LONGEST_NAME ? CANNOT : `I can't find "${name}" in this match.`;
}
