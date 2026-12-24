import { WebSocket } from 'ws';

// Balls held in memory are sent to many clients. Each one is turned into text
// only once. A WeakMap forgets a ball when memory drops it.
const texts = new WeakMap();

export function ballText(ball) {
  if (!texts.has(ball)) texts.set(ball, JSON.stringify(ball));
  return texts.get(ball);
}

// Sends one message. A client that reads too slowly would make its unsent data
// pile up in our memory, so it is cut off. It can reconnect with its last seq.
export function send(ws, text, maxBuffered, done) {
  if (ws.readyState !== WebSocket.OPEN) {
    done?.();
    return;
  }
  ws.send(text, done && (() => done()));
  if (ws.bufferedAmount > maxBuffered) ws.terminate();
}

// Resolves when the message has left our memory, or the connection has closed.
// A client that does not take it in time is cut off, so that it cannot keep a
// replay slot for ever.
export function sendAndWait(ws, text, maxBuffered, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ws.terminate();
      resolve();
    }, timeoutMs);
    send(ws, text, maxBuffered, () => {
      clearTimeout(timer);
      resolve();
    });
  });
}
