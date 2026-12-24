import { WebSocket } from 'ws';
import { ballsAfter, ballsOfRound } from '../db/ballStore.js';
import { scoreMessage } from '../live/scoreMessage.js';
import { MATCH_ID } from '../sim/engine.js';
import { ballText, send, sendAndWait } from './send.js';

// Sends a demo client everything it missed. When this returns true, the client
// has every ball up to the newest one and may join the live group.
export async function replayDemo(client, options) {
  const { recent, maxBuffered } = options;
  const { ws } = client;

  // since=0 means a new fan: only the previous and current game (like REST).
  if (client.lastSent === 0) client.lastSent = recent.firstSeq() - 1;
  // A since beyond the newest ball would never match a live ball. The check is
  // against the database, because our memory can be a few seconds behind it.
  else if (client.lastSent > recent.lastSeq()) {
    client.lastSent = Math.min(client.lastSent, await recent.databaseLastSeq());
  }

  // Balls older than our memory come from the database, after waiting for a
  // free slot. A client that memory covers never waits. No "await" comes after
  // the last check of this condition, so memory cannot change before the join.
  while (ws.readyState === WebSocket.OPEN && !recent.covers(client.lastSent)) {
    const more = await options.withSlot(ws, () => sendFromDatabase(client, options));
    if (more === false) break; // those balls are no longer stored
  }
  if (ws.readyState !== WebSocket.OPEN) return false;

  // No "await" from here until the client has joined the live group, so no new
  // ball can arrive in between.
  for (const ball of recent.after(client.lastSent)) {
    send(ws, ballText(ball), maxBuffered);
    client.lastSent = ball.seq;
  }
  return true;
}

// Sends pages until memory has the rest. We wait until a page has gone out
// before reading the next, so a slow phone never makes us hold thousands of
// balls. Memory can drop old balls while we wait, so this is checked again
// after every page. Returns false if the database has nothing more.
async function sendFromDatabase(client, options) {
  const { pool, recent, pageSize, maxBuffered, pageTimeoutMs } = options;
  const { ws } = client;
  while (ws.readyState === WebSocket.OPEN && !recent.covers(client.lastSent)) {
    const page = await ballsAfter(pool, MATCH_ID, client.lastSent, {
      upTo: recent.lastSeq(),
      limit: pageSize,
    });
    if (page.length === 0) return false;
    const texts = page.map((ball) => JSON.stringify(ball));
    for (const text of texts.slice(0, -1)) send(ws, text, maxBuffered);
    client.lastSent = page.at(-1).seq;
    await sendAndWait(ws, texts.at(-1), maxBuffered, pageTimeoutMs);
  }
  return true;
}

// A finished game never changes: send its balls and its score, then stay quiet.
// It is read from the database, so it needs a slot too.
export function replayFinished(client, round, options) {
  const { pool, maxBuffered, pageTimeoutMs, withSlot } = options;
  return withSlot(client.ws, async () => {
    const balls = await ballsOfRound(pool, MATCH_ID, round);
    if (balls.length === 0) return;
    const missed = balls.filter((ball) => ball.seq > client.lastSent);
    for (const ball of missed) send(client.ws, JSON.stringify(ball), maxBuffered);
    const score = JSON.stringify(scoreMessage(balls));
    await sendAndWait(client.ws, score, maxBuffered, pageTimeoutMs);
  });
}
