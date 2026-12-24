import { setTimeout as sleep } from 'node:timers/promises';

// One call to Google's generateContent. It never throws.

export const modelUrl = (model) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

// The models "think" before answering unless told not to, and that takes many
// seconds. (Never send thinkingBudget: Gemma 4 refuses it.)
const LITTLE_THINKING = { thinkingLevel: 'minimal' };

// Google sometimes answers 503 ("high demand") for a moment: try once more.
const RETRY_AFTER_MS = 200;

// "read" turns the model's text into what the caller wants, or null if the text
// is not clear. Returns that, or null if there is no usable answer. The log says
// which kind of failure it was, never the text, the answer or the key.
// "takeTurn" counts one more call against our limits, and says if it may be made.
// "parts" is anything sent besides the prompt, such as a recording. "retry" is
// false when the caller has another model to ask instead.
export async function callGoogle({
  url, apiKey, prompt, parts = [], settings, read, takeTurn, timeoutMs, signal, retry = true,
}) {
  // One limit for everything: both tries, the wait between them and the reading.
  const tooSlow = AbortSignal.timeout(timeoutMs);
  // "signal" lets a shutdown stop the call.
  const stop = signal ? AbortSignal.any([tooSlow, signal]) : tooSlow;
  const request = {
    method: 'POST',
    // The key goes in a header, so it never shows up in an address or a log.
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }, ...parts] }],
      generationConfig: { ...settings, thinkingConfig: LITTLE_THINKING },
    }),
    redirect: 'error', // never send the key on to another address
    signal: stop,
  };
  try {
    let response = await fetch(url, request);
    if (response.status === 503 && retry) {
      await response.body?.cancel();
      await sleep(RETRY_AFTER_MS, undefined, { signal: stop });
      if (takeTurn()) response = await fetch(url, request);
    }
    if (!response.ok) {
      await response.body?.cancel();
      console.warn(`AI gave no answer: HTTP ${response.status}`);
      return null;
    }
    const candidate = (await response.json())?.candidates?.[0];
    const value = readParts(candidate?.content?.parts, read);
    if (value === null) {
      const reason = String(candidate?.finishReason ?? '');
      // A short code word from Google, such as MAX_TOKENS or SAFETY.
      const why = /^[A-Z_]{1,40}$/.test(reason) ? `, ${reason}` : '';
      console.warn(`AI gave no answer: unclear answer${why}`);
    }
    return value;
  } catch (err) {
    // Only the kind of error: its message could contain the key or the text.
    // A time limit that ran out during the wait shows up as an AbortError.
    console.warn(`AI gave no answer: ${tooSlow.aborted ? tooSlow.reason.name : err.name}`);
    return null;
  }
}

function readParts(parts, read) {
  if (!Array.isArray(parts)) return null;
  const text = parts
    .filter((part) => part.thought !== true) // the model's thinking, not its answer
    .map((part) => part.text ?? '')
    .join('');
  try {
    return read(text);
  } catch {
    return null; // for example, JSON that was cut off
  }
}
