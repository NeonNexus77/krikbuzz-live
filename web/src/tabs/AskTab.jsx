import { useState } from 'react';
import { api } from '../api.js';
import { AiMark } from '../parts/BallFeed.jsx';

const EXAMPLES = ['What is the score?', 'Who is the top scorer?', 'Who is batting now?', 'Who has the most wickets?'];

// "answers" is kept by App, so it survives a change of tab, screen or reload.
// The newest is directly under the input, where it can be seen on a phone.
export default function AskTab({ answers, setAnswers }) {
  const [question, setQuestion] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState('');

  async function ask(text) {
    if (!text.trim() || waiting) return;
    setWaiting(true);
    setProblem('');
    try {
      const reply = await api('/matches/demo/ask', { method: 'POST', body: { question: text } });
      setAnswers((old) => [{ question: text, ...reply }, ...old]);
      setQuestion('');
    } catch (err) {
      const wait = err.status === 429 && err.retryAfter ? ` Try again in ${err.retryAfter} seconds.` : '';
      setProblem(err.message + (wait && `.${wait}`));
    } finally {
      setWaiting(false);
    }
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
        <button className="main" disabled={waiting || !question.trim()}>
          Ask
        </button>
      </form>
      <p role="alert" className="problem">
        {problem}
      </p>
      <div aria-live="polite">
        {waiting && <p className="notice">Looking at the match…</p>}
        <ul className="answers">
          {answers.map((item, i) => (
            <li key={answers.length - i} className="panel">
              <b>{item.question}</b>
              <p>
                {item.answer}
                {item.by === 'ai' && <AiMark />}
              </p>
            </li>
          ))}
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
