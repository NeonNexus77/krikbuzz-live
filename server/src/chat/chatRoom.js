import { EventEmitter } from 'node:events';
import { deleteOldMessages, newestMessages, saveMessage } from '../db/chatStore.js';
import { MATCH_ID } from '../sim/engine.js';

export const HISTORY_SIZE = 50;
export const KEEP_MESSAGES = 500;
const DELETE_EVERY = 50; // not on every message: deleting now and then is enough
const CACHE_MS = 2000;

// The chat of the demo match. index.js listens with onMessage and sends each
// new message to the live fans.
export function createChatRoom({ pool, now = Date.now }) {
  const events = new EventEmitter();
  let cached = null; // { promise, time }: page loads share one database query

  async function save(user, text) {
    const message = await saveMessage(pool, { matchId: MATCH_ID, user, text });
    cached = null; // the next reader must see this message
    // Decided by the id, so a restart does not lose count. A failure here must
    // not make a saved message look unsaved.
    if (message.id % DELETE_EVERY === 0) {
      await deleteOldMessages(pool, MATCH_ID, KEEP_MESSAGES).catch((err) =>
        console.error('Could not delete old chat messages:', err.message),
      );
    }
    return message;
  }

  // The copy also gets old after a moment, because during a deploy the other
  // server saves messages that we do not hear about.
  async function newest() {
    if (!cached || now() - cached.time >= CACHE_MS) {
      cached = { promise: newestMessages(pool, MATCH_ID, HISTORY_SIZE), time: now() };
    }
    const asked = cached;
    try {
      return await asked.promise;
    } catch (err) {
      if (cached === asked) cached = null; // try again next time
      throw err;
    }
  }

  return {
    save,
    newest,
    announce: (message) => events.emit('message', message),
    onMessage: (listener) => events.on('message', listener),
  };
}
