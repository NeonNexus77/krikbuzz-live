// Decides when to stop recording: after a short silence once something was
// said, or after a longest time.

const QUIET_MS = 1200;
const LONGEST_MS = 8000;
const QUIETEST_SPEECH = 0.015; // loudness from 0 to 1

// Returns check(level, time since the start) -> { stop, heard }.
export function createSilenceCheck() {
  let floor = 1; // the quietest moment so far: the noise of the room
  let lastLoud = null;

  return function check(level, time) {
    floor = Math.min(floor, level);
    if (level > Math.max(QUIETEST_SPEECH, floor * 3)) lastLoud = time;
    const heard = lastLoud !== null;
    return { heard, stop: (heard && time - lastLoud >= QUIET_MS) || time >= LONGEST_MS };
  };
}
