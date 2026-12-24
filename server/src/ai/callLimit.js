// Counts calls to an AI model, so we stay under Google's free limits. The
// counters are in memory: after a restart Google still refuses extra calls, and
// that also just means "no answer".

// Google's day starts at midnight in California, so ours does too.
const pacificDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

export const pacificDay = (time) => pacificDate.format(time);

// Returns takeTurn(): true, and counts the call, if it is within both limits.
export function createCallLimit({ perMinute, perDay, now = Date.now }) {
  let lastMinute = []; // times of the calls in the last 60 seconds
  let day = '';
  let callsToday = 0;

  return function takeTurn() {
    const time = now();
    const today = pacificDay(time);
    if (today !== day) {
      day = today;
      callsToday = 0;
    }
    lastMinute = lastMinute.filter((t) => time - t < 60_000);
    if (lastMinute.length >= perMinute || callsToday >= perDay) return false;
    lastMinute.push(time);
    callsToday += 1;
    return true;
  };
}
