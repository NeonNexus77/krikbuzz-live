// Chat messages come from two places, the saved history and the live socket,
// and the same one can come from both. Returns each once, oldest first.
export function mergeChat(...lists) {
  const byId = new Map();
  for (const message of lists.flat()) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

// What the chat shows: the saved messages, then our own that are still on their
// way, in the order they were typed. The socket often brings our message back
// before the server answers the send, so a waiting message is hidden as soon as
// a saved one matches it: it is never on screen twice.
//
// history: saved messages, or null while loading. live: from the socket.
// sent: the server's answers to our sends. outbox and failed: entries of ours,
// each { key, userId, text, after }, where "after" is the newest id we had when
// it was sent (null if the history had not loaded yet).
export function chatView({ history, live, sent, outbox, failed }) {
  const messages = mergeChat(history ?? [], live, sent);
  // A message that answered one send cannot stand for another with equal text.
  const taken = new Set(sent.map((m) => m.id));

  function arrived(entry) {
    // Without the history, only the socket is sure to hold nothing old.
    const candidates = entry.after === null ? live : messages;
    const match = candidates.find(
      (m) =>
        !taken.has(m.id) &&
        m.userId === entry.userId &&
        m.text === entry.text &&
        m.id > (entry.after ?? 0),
    );
    if (match) taken.add(match.id);
    return Boolean(match);
  }

  // Failures with no answer may have been saved after all. Refusals were not.
  const unsure = new Set(failed.filter((entry) => entry.unsure && arrived(entry)));
  return {
    messages,
    waiting: outbox.filter((entry) => !arrived(entry)),
    failed: failed.filter((entry) => !unsure.has(entry)),
    arrived: [...unsure], // sent after all
  };
}
