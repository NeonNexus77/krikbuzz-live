import { callGoogle, modelUrl } from './callGoogle.js';
import { createCallLimit } from './callLimit.js';

// Which model does which job, and how often. All in one place.
// A higher temperature makes commentary more varied. Ask keeps the default.
// Each job may make 10 calls a minute and has its own share of the day.
const COMMENTARY = { model: 'gemini-3.5-flash-lite', perDay: 480, temperature: 1.1 };
// The backup, Ask, voice and the chat check's backup use the same Google model.
// Its 500 a day are split between them: 120 + 200 + 100 + 60. Its 15 a minute
// are for all four together: see createFlashLiteLimit.
const BACKUP = { model: 'gemini-3.1-flash-lite', perDay: 120, temperature: 1.1 };
const ASK = { model: 'gemini-3.1-flash-lite', perDay: 200 };
// Turns spoken questions into text: no creativity wanted.
const VOICE = { model: 'gemini-3.1-flash-lite', perDay: 100, temperature: 0 };
// Asked only when Gemma gives no answer about a chat message.
export const CHAT_BACKUP = { model: 'gemini-3.1-flash-lite', perDay: 60 };
export const PER_MINUTE = 10;
const FLASH_LITE_PER_MINUTE = 14; // one under Google's limit
const TIMEOUT_MS = 10_000; // callers usually give their own

// The answer must be a JSON object. Even with a schema it may not be.
function readObject(text) {
  const answer = JSON.parse(text);
  return typeof answer === 'object' ? answer : null;
}

// The one count a minute for gemini-3.1-flash-lite. Make one for the whole app
// and give it to every job on that model as "flashLite".
export const createFlashLiteLimit = (now) =>
  createCallLimit({ perMinute: FLASH_LITE_PER_MINUTE, perDay: Infinity, now });

// Returns ask(prompt, schema, options), which gives the model's answer as an
// object, or null. Without a key it never calls.
function createModel({ model, perDay, temperature }, { apiKey, url = modelUrl(model), now, flashLite }) {
  const shared = model === 'gemini-3.1-flash-lite' ? flashLite : undefined;
  const takeTurn = createCallLimit({ perMinute: PER_MINUTE, perDay, now, shared });

  async function ask(prompt, schema, { timeoutMs = TIMEOUT_MS, signal, parts } = {}) {
    if (!apiKey || !takeTurn()) return null;
    // A temperature of undefined is left out of the request.
    const settings = { temperature, responseMimeType: 'application/json', responseSchema: schema };
    const read = readObject;
    return callGoogle({ url, apiKey, prompt, parts, settings, read, takeTurn, timeoutMs, signal });
  }
  ask.dayUsedUp = takeTurn.dayUsedUp;
  return ask;
}

// "options" are { apiKey, flashLite } and, for tests, a pretend "url" and clock
// "now".
export const createCommentaryModels = (options) => [
  createModel(COMMENTARY, options),
  createModel(BACKUP, options),
];
export const createAskModel = (options) => createModel(ASK, options);
export const createVoiceModel = (options) => createModel(VOICE, options);
