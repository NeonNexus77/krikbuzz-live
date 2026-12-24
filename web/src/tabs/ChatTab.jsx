import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MAX_CHAT_LENGTH } from '../../../server/src/domain/chatText.js';
import { api } from '../api.js';
import { chatView } from '../chat/mergeChat.js';
import { Empty, ErrorBox, Loading } from '../parts/States.jsx';
import { useLoad } from '../useLoad.js';

export default function ChatTab({ live, auth, refreshKey, chat }) {
  const history = useLoad(() => api('/matches/demo/chat'), refreshKey);
  const { messages, waiting, failed, arrived } = chatView({
    history: history.data?.messages ?? null,
    live,
    sent: chat.sent,
    outbox: chat.outbox,
    failed: chat.failed,
  });
  useEffect(() => {
    if (arrived.length > 0) chat.settle(arrived);
  }, [arrived.map((entry) => entry.key).join()]);
  // The newest id we have now, so an older message cannot be taken for ours.
  const after = history.data ? (messages.at(-1)?.id ?? 0) : null;

  return (
    <>
      <h2>Fan chat</h2>
      {history.error && !history.data && <ErrorBox error={history.error} retry={history.retry} />}
      {!history.data && !history.error && <Loading rows={4} />}
      {(history.data || waiting.length > 0) && (
        <Messages messages={messages} waiting={waiting} userId={auth.user?.id} />
      )}
      <SendBox auth={auth} chat={chat} after={after} />
      <Problems failed={failed} wait={chat.wait} putBack={chat.putBack} />
      <p className="quiet">
        Messages are checked automatically with Google's AI. Do not share personal details.
      </p>
    </>
  );
}

// Follows new messages, but leaves a reader who has scrolled up in place.
function Messages({ messages, waiting, userId }) {
  const box = useRef(null);
  const atEnd = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const newest = messages.at(-1)?.id;
  const newestOfOthers = messages.findLast((m) => m.userId !== userId)?.id;
  const typed = waiting.at(-1)?.key;

  const toEnd = () => {
    box.current.scrollTop = box.current.scrollHeight;
    atEnd.current = true;
    setUnseen(false);
  };
  useLayoutEffect(() => {
    if (atEnd.current) toEnd();
  }, [newest, typed, waiting.length]);
  useLayoutEffect(() => {
    if (!atEnd.current) setUnseen(true);
  }, [newestOfOthers]);
  // Sending something ourselves always brings the end into view.
  const lastTyped = useRef(typed);
  useLayoutEffect(() => {
    if (typed > (lastTyped.current ?? 0)) toEnd();
    lastTyped.current = Math.max(typed ?? 0, lastTyped.current ?? 0);
  }, [typed]);

  // The list changes height with the keyboard or a new notice. A reader at the
  // end stays at the end.
  useEffect(() => {
    const watch = new ResizeObserver(() => atEnd.current && toEnd());
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  function onScroll() {
    const { scrollHeight, scrollTop, clientHeight } = box.current;
    atEnd.current = scrollHeight - scrollTop - clientHeight < 40;
    if (atEnd.current) setUnseen(false);
  }

  return (
    <div className="chat">
      <div className="chat-box" ref={box} onScroll={onScroll} tabIndex="0" role="region" aria-label="Messages">
        {messages.length + waiting.length === 0 && (
          <Empty>No messages yet. Say something about the match.</Empty>
        )}
        <ul>
          {messages.map((m) => (
            <li key={m.id} className={m.userId === userId ? 'own' : ''}>
              <b>{m.userId === userId ? 'You' : m.name}</b>
              <p>{m.text}</p>
            </li>
          ))}
          {waiting.map((entry) => (
            <li key={`waiting-${entry.key}`} className="own waiting">
              <b>You</b>
              <p>{entry.text}</p>
              <small>Sending…</small>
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

function SendBox({ auth, chat, after }) {
  const { draft, setDraft, wait, send } = chat;
  const length = [...draft].length; // an emoji counts once, as on the server

  function submit(event) {
    event.preventDefault();
    if (!draft.trim() || wait > 0) return;
    if (auth.token) send(auth.token, auth.user.id, after);
    else auth.ask((token, user) => send(token, user.id, after)); // sent after login
  }

  return (
    <form className="send" onSubmit={submit}>
      <label htmlFor="chat-text" className="hidden">
        Your message
      </label>
      <input
        id="chat-text"
        value={draft}
        onChange={(e) => setDraft([...e.target.value].slice(0, MAX_CHAT_LENGTH).join(''))}
        placeholder="Your message"
        autoComplete="off"
      />
      <button className="main" disabled={wait > 0 || !draft.trim()}>
        Send
      </button>
      {length > MAX_CHAT_LENGTH - 50 && (
        <p className="quiet">{MAX_CHAT_LENGTH - length} characters left</p>
      )}
    </form>
  );
}

// Why something was not sent. Read out by screen readers when it appears.
function Problems({ failed, wait, putBack }) {
  return (
    <>
      {/* Not atomic: a new problem is read by itself, without the older ones. */}
      <div role="alert" aria-atomic="false">
        {failed.map((entry) => (
          <p key={entry.key} className="problem failed">
            {entry.reason}
            {!entry.restored && (
              <>
                {' '}
                <q>{entry.text}</q>{' '}
                <button type="button" className="plain" onClick={() => putBack(entry)}>
                  Put it back
                </button>
              </>
            )}
          </p>
        ))}
      </div>
      {wait > 0 && (
        <p className="problem">
          Too fast. You can send again in {wait} {wait === 1 ? 'second' : 'seconds'}.
        </p>
      )}
    </>
  );
}
