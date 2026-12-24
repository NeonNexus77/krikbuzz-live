// When Google cannot be used for a while, the browser's own speech recognition
// takes over. Kept outside the components, so a change of tab does not forget.

let pausedUntil = 0;

export const googlePaused = (now = Date.now()) => now < pausedUntil;

// The server says how long after a limit; otherwise try again in a minute.
export function pauseGoogle(failure, now = Date.now()) {
  pausedUntil = now + (failure.retryAfter || 60) * 1000;
}
