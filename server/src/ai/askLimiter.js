import { pacificDay } from './callLimit.js';

const PER_MINUTE = 20;
const AI_PER_DAY = 50; // so that one visitor cannot use up the day's AI calls
const VOICE_PER_DAY = 20; // recordings, which have a daily budget of their own
const MAX_VISITORS = 10_000; // memory limit

// Limits "Ask the match" for each visitor, in memory.
// "now" can be replaced in tests to move the clock.
export function createAskLimiter({ now = Date.now, maxVisitors = MAX_VISITORS } = {}) {
  const visitors = new Map(); // address -> { times, day, aiUsed, voiceUsed }

  function visitor(address) {
    const found = visitors.get(address) ?? { times: [], day: '', aiUsed: 0, voiceUsed: 0 };
    // Delete and add again, so the Map stays ordered from least to most
    // recently used. When it is full we drop the first (oldest) one.
    visitors.delete(address);
    if (visitors.size >= maxVisitors) visitors.delete(visitors.keys().next().value);
    visitors.set(address, found);
    return found;
  }

  // Counts one more use of "key" today, if the visitor has any left.
  function takeToday(address, key, limit) {
    const entry = visitor(address);
    const today = pacificDay(now());
    if (entry.day !== today) Object.assign(entry, { day: today, aiUsed: 0, voiceUsed: 0 });
    if (entry[key] >= limit) return false;
    entry[key] += 1;
    return true;
  }

  return {
    // Returns 0 if the question is allowed, or else the seconds to wait.
    start(address) {
      const time = now();
      const entry = visitor(address);
      entry.times = entry.times.filter((t) => time - t < 60_000);
      if (entry.times.length >= PER_MINUTE) {
        return Math.ceil((entry.times[0] + 60_000 - time) / 1000);
      }
      entry.times.push(time);
      return 0;
    },
    // True, and counted, if this visitor may still use the AI today.
    takeAI: (address) => takeToday(address, 'aiUsed', AI_PER_DAY),
    takeVoice: (address) => takeToday(address, 'voiceUsed', VOICE_PER_DAY),
    size: () => visitors.size,
  };
}
