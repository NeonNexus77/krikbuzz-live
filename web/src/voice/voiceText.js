// The words shown about voice, kept apart so that they can be tested.

// The server takes more, but nobody asks a longer question aloud.
export const SPOKEN_LIMIT = 200;

const ERRORS = {
  'not-allowed':
    'The microphone is blocked. Allow it for this site in your browser settings (often the icon by the address), then tap again.',
  'no-speech': 'I did not hear anything. Tap the microphone and try again.',
  'audio-capture': 'No working microphone was found. Check that one is connected.',
  network: 'Voice recognition needs the internet and could not reach it.',
};

export function errorText(code) {
  return `${ERRORS[code] ?? 'Voice did not work this time.'} You can always type your question.`;
}

// What the browser has heard so far, as one line.
export function heardText(results) {
  return Array.from(results, (result) => result[0].transcript)
    .join('')
    .trim()
    .slice(0, SPOKEN_LIMIT);
}
