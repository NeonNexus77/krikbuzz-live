// Counts calls to an AI model, so we stay under Google's free limits. The
// counters are in memory: after a restart Google still refuses extra calls, and
// that also just means "no answer".

// Google's day starts at midnight in California, so ours does too.
const pacificDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

export const pacificDay = (time) => pacificDate.format(time);

// Returns takeTurn(): true, and counts the call, if it is within both limits.
// "shared" is another takeTurn that must also agree, for a count that several
// jobs have together. A refused call is counted nowhere.
export function createCallLimit({ perMinute, perDay, now = Date.now, shared }) {
  let lastMinute = []; // times of the calls in the last 60 seconds
  let day = '';
  let callsToday = 0;

  function takeTurn() {
    const time = now();
    const today = pacificDay(time);
    if (today !== day) {
      day = today;
      callsToday = 0;
    }
    lastMinute = lastMinute.filter((t) => time - t < 60_000);
    if (lastMinute.length >= perMinute || callsToday >= perDay) return false;
    // Asked last, because saying yes counts the call there.
    if (shared && !shared()) return false;
    lastMinute.push(time);
    callsToday += 1;
    return true;
  }
  takeTurn.dayUsedUp = () => pacificDay(now()) === day && callsToday >= perDay;
  return takeTurn;
}

const pacificClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Los_Angeles',
  hourCycle: 'h23',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

// How long until the daily limits start again (an hour out on two days a year).
export function secondsToNextDay(time) {
  const [hour, minute, second] = pacificClock.format(time).split(':').map(Number);
  return 24 * 3600 - (hour * 3600 + minute * 60 + second);
}
