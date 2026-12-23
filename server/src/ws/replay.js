import { WebSocket } from 'ws';
import { ballsAfter, ballsOfRound } from '../db/ballStore.js';
import { scoreMessage } from '../live/scoreMessage.js';
import { MATCH_ID } from '../sim/engine.js';
import { ballText, send, sendAndWait } from './send.js';

// Sends a demo client everything it missed. When this returns true, the client
// has every ball up to the newest one and may join the live group.
export async function replayDemo(client, { pool, recent, pageSize, maxBuffered }) {
  const { ws } = client;

  // since=0 means a new fan: only the previous and current game (like REST).
  if (client.lastSent === 0) client.lastSent = recent.firstSeq() - 1;
  // A since beyond the newest ball would never match a live ball. The check is
  // against the database, because our memory can be half a second behind it.
  else if (client.lastSent > recent.lastSeq()) {
    client.lastSent = Math.min(client.lastSent, await recent.databaseLastSeq());
  }

  // Balls older than our memory come from the database, one page at a time.
  // We wait until a page has gone out before reading the next, so a slow phone
  // never makes us hold thousands of balls. Memory can drop old balls while we
  // wait, so this is checked again after every page.
  while (ws.readyState === WebSocket.OPEN && !recent.covers(client.lastSent)) {
    const page = await ballsAfter(pool, MATCH_ID, client.lastSent, {
      upTo: recent.lastSeq(),
      limit: pageSize,
    });
    if (page.length === 0) break;
    const texts = page.map((ball) => JSON.stringify(ball));
    for (const text of texts.slice(0, -1)) send(ws, text, maxBuffered);
    client.lastSent = page.at(-1).seq;
    await sendAndWait(ws, texts.at(-1), maxBuffered);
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

// A finished game never changes: send its balls and its score, then stay quiet.
export async function replayFinished(client, round, { pool, maxBuffered }) {
  const balls = await ballsOfRound(pool, MATCH_ID, round);
  for (const ball of balls) {
    if (ball.seq > client.lastSent) send(client.ws, JSON.stringify(ball), maxBuffered);
  }
  if (balls.length > 0) send(client.ws, JSON.stringify(scoreMessage(balls)), maxBuffered);
}
