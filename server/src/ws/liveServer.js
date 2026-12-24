import { WebSocketServer } from 'ws';
import { finishedRound, parseSince } from '../domain/requestValues.js';
import { scoreMessage } from '../live/scoreMessage.js';
import { MATCH_ID } from '../sim/engine.js';
import { replayDemo, replayFinished } from './replay.js';
import { createReplayQueue } from './replayQueue.js';
import { ballText, send } from './send.js';

const RESTARTING = 1012; // close code that tells clients to reconnect

// The WebSocket at /ws?matchId=<id>&since=<seq>. Anyone may watch.
export function createLiveServer({
  pool,
  recent,
  maxConnections = 2000,
  maxBuffered = 1024 * 1024,
  pingMs = 15_000,
  pageSize = 300,
  pageTimeoutMs = 10_000,
}) {
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false, // compressing for every client costs too much CPU
    maxPayload: 1024, // clients have nothing to send us
    closeTimeout: 1000, // do not wait long for a client to answer our close
  });
  const liveClients = new Set(); // demo clients that have finished their replay
  const withSlot = createReplayQueue(); // shared by every database replay
  const options = { pool, recent, pageSize, maxBuffered, pageTimeoutMs, withSlot };
  let waiting = 0; // connections being checked, they count towards the limit
  let closing = false;
  let welcome = () => null; // an extra message for a client that has just joined
  let score = { seq: -1, text: null };

  // The score is worked out and turned into text once per ball, not per client.
  function scoreText() {
    if (score.seq !== recent.lastSeq()) {
      const round = recent.latestRound();
      const text = round === null ? null : JSON.stringify(scoreMessage(recent.ballsOfRound(round)));
      score = { seq: recent.lastSeq(), text };
    }
    return score.text;
  }

  recent.onBall((ball) => {
    const text = ballText(ball);
    for (const client of liveClients) {
      // Only the very next ball: a client ahead of us already has this one.
      if (client.lastSent !== ball.seq - 1) continue;
      client.lastSent = ball.seq;
      send(client.ws, text, maxBuffered);
      send(client.ws, scoreText(), maxBuffered);
    }
  });

  // The memory had to start again, so clients must reconnect and replay.
  recent.onReset(() => {
    for (const ws of wss.clients) ws.close(RESTARTING);
  });

  // A client that did not answer the last ping is gone (no network, for example).
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, pingMs);
  heartbeat.unref();

  // Checks the request before accepting it. Returns { error } or what to send.
  async function checkRequest(url) {
    const { pathname, searchParams } = new URL(`http://local${url}`);
    if (pathname !== '/ws') return { error: '404 Not Found' };

    const values = searchParams.getAll('since');
    const since = parseSince(values.length > 1 ? values : values[0]);
    if (since === null) return { error: '400 Bad Request' };

    const id = searchParams.get('matchId') ?? '';
    if (id === MATCH_ID) return { since, round: null };
    const round = finishedRound(MATCH_ID, id);
    if (round === null) return { error: '404 Not Found' };
    const games = await recent.games();
    const found = games.some((game) => game.round === round && game.status === 'finished');
    return found ? { since, round } : { error: '404 Not Found' };
  }

  async function handleUpgrade(req, socket, head) {
    // Without this listener, a client that vanishes now would crash the server.
    socket.on('error', () => socket.destroy());
    if (closing || wss.clients.size + waiting >= maxConnections) {
      return refuse(socket, '503 Service Unavailable');
    }

    waiting += 1;
    let request;
    try {
      request = await checkRequest(req.url);
    } catch (err) {
      console.error('WebSocket request failed:', err.message);
      request = { error: '503 Service Unavailable' };
    } finally {
      waiting -= 1;
    }
    if (closing) return refuse(socket, '503 Service Unavailable');
    if (request.error) return refuse(socket, request.error);

    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, request));
  }

  async function connect(ws, { since, round }) {
    const client = { ws, lastSent: since };
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    // Broken connections and too large messages end up here. ws then closes.
    ws.on('error', () => {});
    ws.on('close', () => liveClients.delete(client));
    // Messages from clients are ignored: there is no 'message' listener.

    try {
      if (round !== null) {
        await replayFinished(client, round, options);
      } else if (await replayDemo(client, options)) {
        const text = scoreText();
        if (text) send(ws, text, maxBuffered);
        const extra = welcome();
        if (extra) send(ws, JSON.stringify(extra), maxBuffered);
        liveClients.add(client);
      }
    } catch (err) {
      console.error('Replay failed:', err.message);
      ws.terminate(); // the client reconnects and tries again
    }
  }

  // Sends one message to every live demo client. It is turned into text once.
  function broadcast(message) {
    const text = JSON.stringify(message);
    for (const client of liveClients) send(client.ws, text, maxBuffered);
  }

  return {
    broadcast,
    welcomeWith: (getMessage) => (welcome = getMessage),
    attach(server) {
      server.on('upgrade', (req, socket, head) => {
        handleUpgrade(req, socket, head).catch((err) => {
          console.error('WebSocket upgrade failed:', err.message);
          socket.destroy();
        });
      });
    },
    // Closes every socket, or the HTTP server would wait for them for ever.
    close() {
      closing = true;
      clearInterval(heartbeat);
      liveClients.clear();
      for (const ws of wss.clients) ws.close(RESTARTING, 'Server restarting');
    },
    size: () => wss.clients.size,
  };
}

function refuse(socket, status) {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () =>
    socket.destroy(),
  );
}
