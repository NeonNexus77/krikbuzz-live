import { WebSocket } from 'ws';

// How many replays may read the database at once. Each one holds a page of
// balls in memory and uses a database connection. Without a limit, hundreds of
// clients asking for old history could fill the server's memory (512 MB on
// Render) or take all 10 connections from the match loop and the API.
export const MAX_DATABASE_REPLAYS = 4;

// Hands out the slots. Clients wait their turn in the order they asked.
export function createReplayQueue(slots = MAX_DATABASE_REPLAYS) {
  let free = slots;
  const waiting = []; // one function per waiting client; calling it gives a slot

  // Resolves true when we have a slot, false if the client left while waiting.
  function takeSlot(ws) {
    if (free > 0) {
      free -= 1;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const myTurn = () => {
        ws.off('close', giveUp);
        resolve(true);
      };
      const giveUp = () => {
        waiting.splice(waiting.indexOf(myTurn), 1);
        resolve(false);
      };
      waiting.push(myTurn);
      ws.once('close', giveUp);
    });
  }

  function release() {
    const next = waiting.shift();
    if (next) next(); // the slot passes straight to the next client
    else free += 1;
  }

  // Runs "work" while holding a slot, and returns what it returns.
  return async function withSlot(ws, work) {
    if (ws.readyState !== WebSocket.OPEN || !(await takeSlot(ws))) return undefined;
    try {
      // The connection may have started closing while we waited.
      return ws.readyState === WebSocket.OPEN ? await work() : undefined;
    } finally {
      release(); // also after an error
    }
  };
}
