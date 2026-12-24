import { callGoogle, modelUrl } from './callGoogle.js';
import { createCallLimit } from './callLimit.js';

// Which model does which job, and how often. All in one place.
// A higher temperature makes commentary more varied. Ask keeps the default.
const COMMENTARY = { model: 'gemini-3.5-flash-lite', perDay: 480, temperature: 1.1 };
// The backup, Ask and voice use the same Google model (500 a day), split between
// them: 180 + 200 + 100.
const BACKUP = { model: 'gemini-3.1-flash-lite', perDay: 180, temperature: 1.1 };
const ASK = { model: 'gemini-3.1-flash-lite', perDay: 200 };
// Turns spoken questions into text: no creativity wanted.
const VOICE = { model: 'gemini-3.1-flash-lite', perDay: 100, temperature: 0 };
const PER_MINUTE = 10;
const TIMEOUT_MS = 10_000; // callers usually give their own

// The answer must be a JSON object. Even with a schema it may not be.
function readObject(text) {
  const answer = JSON.parse(text);
  return typeof answer === 'object' ? answer : null;
}

// Returns ask(prompt, schema, options), which gives the model's answer as an
// object, or null. Without a key it never calls.
function createModel({ model, perDay, temperature }, { apiKey, url = modelUrl(model), now }) {
  const takeTurn = createCallLimit({ perMinute: PER_MINUTE, perDay, now });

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

// "options" are { apiKey } and, for tests, a pretend "url" and clock "now".
export const createCommentaryModels = (options) => [
  createModel(COMMENTARY, options),
  createModel(BACKUP, options),
];
export const createAskModel = (options) => createModel(ASK, options);
export const createVoiceModel = (options) => createModel(VOICE, options);
