import { checkWords } from './wordList.js';

// Decides whether a message may be shown. "by" says who decided, for the log.
export async function checkMessage(text, askAI) {
  const verdict = checkWords(text);
  // Clear abuse needs no second opinion.
  if (verdict === 'block') return { allowed: false, by: 'word list' };

  const answer = await askAI(text);
  if (answer) return { allowed: answer === 'ok', by: 'AI' };

  // No answer from the AI: unclear words are refused to be safe.
  return { allowed: verdict === 'ok', by: 'word list' };
}
