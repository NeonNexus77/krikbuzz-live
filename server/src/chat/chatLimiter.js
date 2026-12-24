const MAX_MESSAGES = 5;
const WINDOW_MS = 10_000;

// At most 5 messages in any 10 seconds for each user, remembered in memory.
// "now" can be replaced in tests to move the clock.
export function createChatLimiter({ now = Date.now } = {}) {
  const sent = new Map(); // user id -> times of that user's recent messages
  let lastCleanUp = now();

  // Forgets users who have been quiet, so the Map cannot grow for ever.
  function cleanUp(time) {
    for (const [userId, times] of sent) {
      if (time - times.at(-1) >= WINDOW_MS) sent.delete(userId);
    }
    lastCleanUp = time;
  }

  return {
    // Call as soon as a message arrives, before anything slow. Returns 0 if it
    // is allowed, or else the number of seconds to wait. A refused message is
    // not remembered, so trying again does not make the wait longer.
    start(userId) {
      const time = now();
      if (time - lastCleanUp >= WINDOW_MS) cleanUp(time);
      const times = (sent.get(userId) ?? []).filter((t) => time - t < WINDOW_MS);
      if (times.length >= MAX_MESSAGES) return Math.ceil((times[0] + WINDOW_MS - time) / 1000);
      times.push(time);
      sent.set(userId, times);
      return 0;
    },
    size: () => sent.size,
  };
}
