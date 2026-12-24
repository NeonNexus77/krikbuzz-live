import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { AiMark } from '../parts/BallFeed.jsx';
import { MicIcon, SpeakerIcon } from '../voice/icons.jsx';
import { canSpeak, speak, stopSpeaking, unlockSpeech } from '../voice/speak.js';
import { useVoiceQuestion } from '../voice/useVoiceQuestion.js';

const EXAMPLES = ['What is the score?', 'Who is the top scorer?', 'Who is batting now?', 'Who has the most wickets?'];

// "answers" and "waiting" are kept by App, so they survive a change of tab. The
// newest answer is directly under the input, where it can be seen on a phone.
export default function AskTab({ answers, setAnswers, waiting, setWaiting }) {
  const [question, setQuestion] = useState('');
  const [problem, setProblem] = useState('');
  const [reading, setReading] = useState(null); // which answer is being read
  const voice = useVoiceQuestion();
  const here = useRef(false); // is this tab still on the screen?

  function quiet() {
    stopSpeaking();
    setReading(null);
  }

  function readAloud(text, id) {
    if (!canSpeak()) return;
    setReading(id);
    speak(text, () => setReading((now) => (now === id ? null : now)));
  }

  // Leaving the tab, the screen or the page ends both listening and speaking.
  useEffect(() => {
    here.current = true;
    const onHide = () => {
      if (!document.hidden) return;
      voice.cancel();
      quiet();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      here.current = false;
      document.removeEventListener('visibilitychange', onHide);
      stopSpeaking();
    };
  }, []);

  // "spoken" is true for a question asked by voice: only its answer is read out.
  async function ask(text, spoken = false) {
    if (!text.trim() || waiting) return;
    voice.cancel();
    quiet();
    setWaiting(true);
    setProblem('');
    try {
      const reply = await api('/matches/demo/ask', { method: 'POST', body: { question: text } });
      const id = answers.length + 1;
      setAnswers((old) => [{ question: text, ...reply }, ...old]);
      setQuestion('');
      if (spoken && here.current && !document.hidden) readAloud(reply.answer, id);
    } catch (err) {
      const wait = err.status === 429 && err.retryAfter ? ` Try again in ${err.retryAfter} seconds.` : '';
      setProblem(err.message + (wait && `.${wait}`));
    } finally {
      setWaiting(false);
    }
  }

  function tapMicrophone() {
    if (voice.listening) return voice.stop();
    quiet();
    unlockSpeech();
    setProblem('');
    voice.start(setQuestion, (text) => ask(text, true));
  }

  return (
    <>
      <h2>Ask the match</h2>
      <p className="quiet">Answers come from the balls of this match only.</p>
      <form
        className="send"
        onSubmit={(event) => {
          event.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="question" className="hidden">
          Your question
        </label>
        <input
          id="question"
          value={question}
          maxLength="300"
          placeholder="Your question"
          autoComplete="off"
          onChange={(e) => setQuestion(e.target.value)}
        />
        {voice.supported && (
          <button
            type="button"
            className={voice.listening ? 'mic on' : 'mic'}
            aria-label="Ask by voice"
            aria-pressed={voice.listening}
            disabled={waiting}
            onClick={tapMicrophone}
          >
            <MicIcon />
          </button>
        )}
        <button className="main" disabled={waiting || !question.trim()}>
          Ask
        </button>
      </form>
      {voice.supported && (
        <>
          <p role="status" className="listening">
            {voice.listening && 'Listening… Tap the microphone to stop.'}
          </p>
          <p className="quiet voice-note">
            Your browser turns speech into text, and may send the audio to its maker to do so.
          </p>
        </>
      )}
      <p role="alert" className="problem">
        {problem || voice.error}
      </p>
      <div aria-live="polite">
        {waiting && <p className="notice">Looking at the match…</p>}
        <ul className="answers">
          {answers.map((item, i) => {
            const id = answers.length - i;
            return (
              <li key={id} className="panel">
                <b>{item.question}</b>
                <p>
                  {item.answer}
                  {item.by === 'ai' && <AiMark />}
                </p>
                {canSpeak() &&
                  (reading === id ? (
                    <button type="button" className="read" onClick={quiet}>
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="read"
                      aria-label="Read this answer aloud"
                      onClick={() => readAloud(item.answer, id)}
                    >
                      <SpeakerIcon />
                    </button>
                  ))}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="examples">
        {EXAMPLES.map((text) => (
          <button key={text} type="button" className="plain" disabled={waiting} onClick={() => ask(text)}>
            {text}
          </button>
        ))}
      </div>
    </>
  );
}
