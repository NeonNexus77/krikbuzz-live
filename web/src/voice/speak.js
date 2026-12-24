// Reading answers aloud with the browser's own voices.

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

// An Indian English voice if there is one. Some phones write "en_IN".
export function chooseVoice(voices) {
  return voices.find((voice) => voice.lang.replace('_', '-').toLowerCase() === 'en-in') ?? null;
}

// iPhones only let a page speak after it has spoken during a tap, so this says
// nothing while the microphone button is being tapped.
export function unlockSpeech() {
  if (!canSpeak()) return;
  speechSynthesis.getVoices(); // some browsers load the list only when asked
  speechSynthesis.speak(new SpeechSynthesisUtterance(''));
}

// "onDone" is called when the reading ends, fails or is stopped.
export function speak(text, onDone) {
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-IN';
  const voice = chooseVoice(speechSynthesis.getVoices());
  if (voice) utterance.voice = voice;
  utterance.onend = onDone;
  utterance.onerror = onDone;
  speechSynthesis.speak(utterance);
}

export function stopSpeaking() {
  if (canSpeak()) speechSynthesis.cancel();
}
