import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { AiMark } from '../parts/BallFeed.jsx';
import { MicIcon, SpeakerIcon } from '../voice/icons.jsx';
import { googlePaused, pauseGoogle } from '../voice/fallback.js';
import { canSpeak, speak, stopSpeaking, unlockSpeech } from '../voice/speak.js';
import { canRecord, useRecorder } from '../voice/useRecorder.js';
import { useVoiceQuestion } from '../voice/useVoiceQuestion.js';
import { errorText } from '../voice/voiceText.js';

const EXAMPLES = ['What is the score?', 'Who is the top scorer?', 'Who is batting now?', 'Who has the most wickets?'];

// "answers" and "waiting" are kept by App, so they survive a change of tab. The
// newest answer is directly under the input, where it can be seen on a phone.
export default function AskTab({ answers, setAnswers, waiting, setWaiting, question, setQuestion }) {
  const [problem, setProblem] = useState('');
  const [reading, setReading] = useState(null); // which answer is being read
  const [working, setWorking] = useState(false); // a recording is on its way
  const voice = useVoiceQuestion(); // the browser's own recognition: the fallback
  const recorder = useRecorder();
  // What the next tap will use. Google hears our invented names far better.
  const withGoogle = canRecord() && (!googlePaused() || !voice.supported);
  const listening = recorder.recording || voice.listening;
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
      recorder.cancel();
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

  function addAnswer(asked, reply, spoken) {
    const id = Date.now();
    // Refusals do not pile up: a new one takes the place of the last one.
    const stays = (old) => reply.stat !== null || old.stat !== null;
    setAnswers((old) => [{ id, question: asked, ...reply }, ...old.filter(stays)]);
    if (spoken && here.current && !document.hidden) readAloud(reply.answer, id);
  }

  // "spoken" is true for a question asked by voice: only its answer is read out.
  async function ask(text, spoken = false) {
    if (!text.trim() || waiting) return;
    recorder.cancel();
    voice.cancel();
    quiet();
    setWaiting(true);
    setProblem('');
    try {
      const reply = await api('/matches/demo/ask', { method: 'POST', body: { question: text } });
      addAnswer(text, reply, spoken);
      setQuestion('');
    } catch (err) {
      const wait = err.status === 429 && err.retryAfter ? ` Try again in ${err.retryAfter} seconds.` : '';
      setProblem(err.message + (wait && `.${wait}`));
    } finally {
      setWaiting(false);
    }
  }

  // The server has Google write the recording down, then answers it.
  async function askRecording(recorded) {
    setWaiting(true);
    setWorking(true);
    try {
      const wav = await recorded;
      if (!wav) return setProblem('I did not hear a question.');
      if (!here.current || document.hidden) return;
      const { heard, ...reply } = await api('/matches/demo/ask/voice', {
        method: 'POST',
        body: wav,
        timeoutMs: 20_000, // the server may need Google three times
      });
      addAnswer(heard, reply, true);
    } catch (err) {
      if (err.status === 422) return setProblem(err.message);
      voiceFailed(err);
    } finally {
      setWaiting(false);
      setWorking(false);
    }
  }

  function voiceFailed(err) {
    pauseGoogle(err);
    setProblem(
      voice.supported
        ? 'Please say it again: tap the microphone.'
        : 'Voice is not working just now. Please type your question.',
    );
  }

  function tapMicrophone() {
    if (recorder.recording) return recorder.stop();
    if (voice.listening) return voice.stop();
    quiet();
    unlockSpeech();
    setProblem('');
    if (!withGoogle) return voice.start(setQuestion, (text) => ask(text, true));
    voice.cancel(); // clears an old message of the browser's recognition
    recorder.start(askRecording, (kind) => {
      if (kind === 'other') voiceFailed({});
      else setProblem(errorText(kind));
    });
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
        {(canRecord() || voice.supported) && (
          <button
            type="button"
            className={listening ? 'mic on' : 'mic'}
            aria-label="Ask by voice"
            aria-pressed={listening}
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
      {(canRecord() || voice.supported) && (
        <>
          <p role="status" className="listening">
            {listening && 'Listening… Tap the microphone to stop.'}
            {working && 'Working out what you said…'}
          </p>
          <p className="quiet voice-note">
            {withGoogle
              ? 'Your voice goes to Google to be turned into text. We do not keep it.'
              : 'Your browser turns speech into text, and may send the audio to its maker to do so.'}
          </p>
        </>
      )}
      <p role="alert" className="problem">
        {problem || voice.error}
      </p>
      <div aria-live="polite">
        {waiting && !working && <p className="notice">Looking at the match…</p>}
        <ul className="answers">
          {answers.map((item, i) => {
            const id = item.id ?? i; // answers saved by an older page have none
            return (
              <li key={id} className={item.stat === null ? 'panel refusal' : 'panel'}>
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
