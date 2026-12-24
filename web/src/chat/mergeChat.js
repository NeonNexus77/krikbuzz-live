// Chat messages come from two places, the saved history and the live socket,
// and the same one can come from both. Returns each once, oldest first.
export function mergeChat(...lists) {
  const byId = new Map();
  for (const message of lists.flat()) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}
