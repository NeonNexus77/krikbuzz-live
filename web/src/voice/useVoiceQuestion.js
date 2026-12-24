import { useEffect, useRef, useState } from 'react';
import { errorText, heardText } from './voiceText.js';

const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

// Listens for one spoken question. "current" holds the listening session that
// still counts: anything an older one reports late is ignored.
export function useVoiceQuestion() {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const current = useRef(null);

  function finish() {
    current.current = null;
    setListening(false);
  }

  // Throws away what was being heard.
  function cancel() {
    const session = current.current;
    finish();
    setError('');
    session?.abort();
  }

  // "onWords" gets the words while they arrive, "onQuestion" the final ones.
  function start(onWords, onQuestion) {
    if (current.current) return;
    const session = new Recognition();
    session.lang = 'en-IN';
    session.interimResults = true;
    session.continuous = false;
    session.onresult = (event) => {
      if (current.current !== session) return;
      const text = heardText(event.results);
      onWords(text);
      if (!event.results[event.results.length - 1].isFinal) return;
      finish(); // first, so that the question is asked only once
      session.stop();
      if (text) onQuestion(text);
    };
    session.onerror = (event) => {
      if (current.current !== session) return;
      finish();
      if (event.error !== 'aborted') setError(errorText(event.error));
    };
    session.onend = () => {
      if (current.current === session) finish();
    };

    setError('');
    current.current = session;
    setListening(true);
    try {
      session.start();
    } catch {
      finish();
      setError(errorText());
    }
  }

  // The second tap: stop the microphone, and still use what was heard.
  const stop = () => current.current?.stop();

  useEffect(() => () => current.current?.abort(), []);

  return { supported: Boolean(Recognition), listening, error, start, stop, cancel };
}
