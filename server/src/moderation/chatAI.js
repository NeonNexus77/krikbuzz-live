import { createDecisionCheck } from './decision.js';
import { createGemma } from './gemma.js';

// The AI of the chat check: the Decision model first, then Gemma if it gives no
// answer. (checkMessage.js has the word list before and after them.)
const TOTAL_MS = 3000; // the longest a message waits for both
const GEMMA_MS = 1800; // and the longest Gemma gets of it

// Returns ask(text), which gives 'ok', 'abuse' or null. "decisionUrl",
// "gemmaUrl" and "now" are for tests.
export function createChatAI({ apiKey, decisionUrl, gemmaUrl, now }) {
  const decision = createDecisionCheck({ apiKey, url: decisionUrl, now });
  const gemma = createGemma({ apiKey, url: gemmaUrl, now });

  return async function ask(text) {
    const started = Date.now();
    const answer = await decision(text);
    if (answer) return answer;
    const timeLeft = TOTAL_MS - (Date.now() - started);
    return timeLeft > 0 ? gemma(text, Math.min(GEMMA_MS, timeLeft)) : null;
  };
}
