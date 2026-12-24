import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MAX_CHAT_LENGTH } from '../../../server/src/domain/chatText.js';
import { api } from '../api.js';
import { mergeChat } from '../chat/mergeChat.js';
import { Empty, ErrorBox, Loading } from '../parts/States.jsx';
import { useLoad } from '../useLoad.js';

export default function ChatTab({ live, auth, refreshKey }) {
  const history = useLoad(() => api('/matches/demo/chat'), refreshKey);
  const [sent, setSent] = useState([]); // our own, in case the socket is down
  const messages = mergeChat(history.data?.messages ?? [], live, sent);
  return (
    <>
      <h2>Fan chat</h2>
      {history.error && !history.data && <ErrorBox error={history.error} retry={history.retry} />}
      {!history.data && !history.error && <Loading rows={4} />}
      {history.data && <Messages messages={messages} userId={auth.user?.id} />}
      <SendBox auth={auth} onSent={(message) => setSent((old) => [...old, message])} />
      <p className="quiet">
        Messages are checked automatically with Google's AI. Do not share personal details.
      </p>
    </>
  );
}

// Follows new messages, but leaves a reader who has scrolled up in place.
function Messages({ messages, userId }) {
  const box = useRef(null);
  const atEnd = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const newest = messages.at(-1)?.id;

  const toEnd = () => {
    box.current.scrollTop = box.current.scrollHeight;
    atEnd.current = true;
    setUnseen(false);
  };
  useLayoutEffect(() => {
    if (atEnd.current) toEnd();
    else setUnseen(true);
  }, [newest]);

  function onScroll() {
    const { scrollHeight, scrollTop, clientHeight } = box.current;
    atEnd.current = scrollHeight - scrollTop - clientHeight < 40;
    if (atEnd.current) setUnseen(false);
  }

  return (
    <div className="chat">
      <div className="chat-box" ref={box} onScroll={onScroll} tabIndex="0" role="region" aria-label="Messages">
        {messages.length === 0 && <Empty>No messages yet. Say something about the match.</Empty>}
        <ul>
          {messages.map((m) => (
            <li key={m.id} className={m.userId === userId ? 'own' : ''}>
              <b>{m.userId === userId ? 'You' : m.name}</b>
              <p>{m.text}</p>
            </li>
          ))}
        </ul>
      </div>
      {unseen && (
        <button type="button" className="main newer" onClick={toEnd}>
          New messages
        </button>
      )}
    </div>
  );
}

function SendBox({ auth, onSent }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0); // seconds until we may send again
  const length = [...text].length; // an emoji counts once, as on the server

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function send(token) {
    setBusy(true);
    setProblem('');
    try {
      const { message } = await api('/matches/demo/chat', { method: 'POST', body: { text }, token });
      onSent(message);
      // Keep anything typed while this one was on its way.
      setText((now) => (now === text ? '' : now));
    } catch (err) {
      if (err.status === 429) setWait(err.retryAfter || 10);
      else setProblem(err.message); // includes 422, a message that was refused
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (!text.trim() || busy || wait > 0) return;
    if (auth.token) send(auth.token);
    else auth.ask(send); // the typed message is sent after login
  }

  return (
    <form className="send" onSubmit={submit}>
      <label htmlFor="chat-text" className="hidden">
        Your message
      </label>
      <input
        id="chat-text"
        value={text}
        onChange={(e) => setText([...e.target.value].slice(0, MAX_CHAT_LENGTH).join(''))}
        placeholder="Your message"
        autoComplete="off"
      />
      <button className="main" disabled={busy || wait > 0 || !text.trim()}>
        {busy ? 'Sending…' : 'Send'}
      </button>
      {length > MAX_CHAT_LENGTH - 50 && (
        <p className="quiet">{MAX_CHAT_LENGTH - length} characters left</p>
      )}
      <p role="alert" className="problem">
        {problem}
      </p>
      {wait > 0 && (
        <p className="problem">
          Too fast. You can send again in {wait} {wait === 1 ? 'second' : 'seconds'}.
        </p>
      )}
      {/* Told once to screen readers, not at every second of the countdown. */}
      <span role="status" className="hidden">
        {wait > 0 ? 'You are sending messages too fast. Please wait.' : ''}
      </span>
    </form>
  );
}
