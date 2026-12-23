const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000; // memory limit: we never remember more than this

// Remembers recent login tries for each "address + email" pair, in memory.
// "now" can be replaced in tests to move the clock.
export function createLoginLimiter({ now = Date.now, maxKeys = MAX_KEYS } = {}) {
  const tries = new Map(); // key -> times of recent tries

  return {
    // Call BEFORE checking the password. Returns 0 if the try is allowed,
    // or else the number of seconds to wait.
    // The try is counted right away: if we counted only after the password
    // check, many guesses sent at once would all get through.
    start(key) {
      const time = now();
      const recent = (tries.get(key) ?? []).filter((t) => time - t < WINDOW_MS);
      const blocked = recent.length >= MAX_FAILURES;
      if (!blocked) recent.push(time);

      // Delete and add again, so the Map stays ordered from least to most
      // recently used. When it is full we drop the first (oldest) one.
      tries.delete(key);
      if (tries.size >= maxKeys) {
        tries.delete(tries.keys().next().value);
      }
      tries.set(key, recent);

      return blocked ? Math.ceil((recent[0] + WINDOW_MS - time) / 1000) : 0;
    },

    // A correct password clears the count, so only failures remain counted.
    success(key) {
      tries.delete(key);
    },

    size: () => tries.size,
  };
}
