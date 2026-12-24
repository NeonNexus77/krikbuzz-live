import { keywordStat } from '../domain/askKeywords.js';
import { closestNames } from '../domain/closestName.js';
import { statSentence } from '../domain/askStats.js';
import { numbersIn } from '../domain/checkSentence.js';
import { namesIn } from '../domain/names.js';
import { matchScorecard } from '../domain/scorecard.js';
import { pickStat, reword, worthAsking } from './askPrompts.js';

// Has no numbers, so a refusal can never look like a fact.
export const REFUSAL =
  'Sorry, the data of this match cannot answer that. Try asking "What is the score?", ' +
  '"Who is the top scorer?" or "Who is batting now?"';

// "balls" are all balls of one game and "teams" its two teams. "mayUseAI" says
// whether this visitor may still use the AI; without it, stats still work.
export async function answerQuestion({ question, balls, teams, askModel, mayUseAI }) {
  const match = { balls, teams, card: matchScorecard(balls) };
  let allowed;
  const ai = () => (allowed ??= mayUseAI()); // asked once per question, if at all

  let asked = question;
  let picked = keywordStat(question, teams);
  // Not understood as written: perhaps a name is spelled a little wrong.
  const near = picked ? null : closestNames(question, teams);
  if (near?.choices) {
    // Two names fit: ask which, but only if the answer would then be known.
    if (keywordStat(near.question, teams)) {
      const [first, second] = near.choices;
      return { answer: `Did you mean ${first} or ${second}?`, stat: null, by: 'ready-made' };
    }
  } else if (near) {
    asked = near.question;
    picked = keywordStat(asked, teams);
  }
  if (!picked && worthAsking(asked) && ai()) {
    picked = await pickStat(askModel, asked, teams);
  }
  if (!picked) return { answer: REFUSAL, stat: null, by: 'ready-made' };

  const sentence = statSentence(picked, match);
  // A sentence without names or numbers, such as "No wicket yet", stays as it is.
  const worthRewording = namesIn(sentence).length > 0 || numbersIn(sentence).length > 0;
  const worded = worthRewording && ai() ? await reword(askModel, sentence) : null;
  return { answer: worded ?? sentence, stat: picked.stat, by: worded ? 'ai' : 'ready-made' };
}
