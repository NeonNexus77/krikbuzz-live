// Values that visitors send. REST and the WebSocket share them, so both follow
// the same rules.

// The "since" value: a whole number, 0 or more. Missing means 0.
// Returns null if it is not acceptable.
export function parseSince(text = '0') {
  // A repeated ?since= arrives as a list, not a string.
  if (typeof text !== 'string' || !/^\d+$/.test(text)) return null;
  const since = Number(text);
  return Number.isSafeInteger(since) ? since : null;
}

// "demo-12" is finished game 12. Returns 12, or null for any other text.
export function finishedRound(matchId, id) {
  if (!id.startsWith(`${matchId}-`)) return null;
  const number = id.slice(matchId.length + 1);
  return /^[1-9]\d{0,8}$/.test(number) ? Number(number) : null;
}
