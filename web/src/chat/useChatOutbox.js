import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

// Sending chat messages. The check by AI takes a second or two, so a message is
// listed at once as "Sending…" and the box is free for the next one. This lives
// in App, so that no text is lost when the fan changes tab meanwhile.
// Nothing is ever sent again by itself.
export function useChatOutbox() {
  const [draft, setDraftState] = useState('');
  const [outbox, setOutbox] = useState([]); // on their way
  const [failed, setFailed] = useState([]); // not sent, or not known
  const [sent, setSent] = useState([]); // the server's answers
  const [wait, setWait] = useState(0); // seconds until we may send again
  const box = useRef(''); // the draft as it is now, also inside old callbacks
  const nextKey = useRef(1);

  function setDraft(text) {
    box.current = text;
    setDraftState(text);
  }

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function send(token, userId, after) {
    const text = box.current.trim(); // the server saves it trimmed
    if (!text) return;
    const entry = { key: nextKey.current++, userId, text, after };
    setDraft('');
    setFailed((old) => old.filter((e) => !e.restored)); // old news now
    setOutbox((old) => [...old, entry]);
    const done = () => setOutbox((old) => old.filter((e) => e.key !== entry.key));
    try {
      const { message } = await api('/matches/demo/chat', { method: 'POST', body: { text }, token });
      setSent((old) => [...old, message].slice(-100));
      done();
    } catch (err) {
      done();
      if (err.status === 429) setWait(err.retryAfter || 10);
      // With no answer, or a broken server, it may have been saved.
      const unsure = err.status === 0 || err.status >= 500;
      let reason = err.message;
      if (unsure) reason = 'Could not confirm that it was sent.';
      if (err.status === 401) reason = 'Your login has ended, so it was not sent.';
      const restored = box.current === ''; // back into the box, if it is free
      if (restored) setDraft(text);
      setFailed((old) => [...old, { ...entry, reason, unsure, restored }]);
    }
  }

  // Puts a failed text back. What is in the box now is set aside, not lost.
  function putBack(entry) {
    const typed = box.current;
    setDraft(entry.text);
    setFailed((old) => {
      const rest = old.filter((e) => e.key !== entry.key);
      if (!typed.trim()) return rest;
      const aside = { key: nextKey.current++, text: typed, reason: 'Set aside.', after: null };
      return [...rest, aside];
    });
  }

  // These reached the chat after all. Their text must not stay in the box, or
  // it would easily be sent a second time.
  function settle(entries) {
    if (entries.some((e) => e.text === box.current)) setDraft('');
    setFailed((old) => old.filter((e) => !entries.some((done) => done.key === e.key)));
  }

  return { draft, setDraft, outbox, failed, sent, wait, send, putBack, settle };
}
