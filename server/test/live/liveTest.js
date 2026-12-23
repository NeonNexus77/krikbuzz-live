// Checks the live link the way the judges will. Not part of "npm test".
//   npm run test:live -- http://localhost:3000
//   npm run test:live -- https://your-app.onrender.com --clients 500 --seconds 30
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import WebSocket from 'ws';

const LIMIT_MS = 1000; // every client must have a ball this soon
const CONNECT_TIMEOUT_MS = 10_000;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    clients: { type: 'string', default: '50' },
    seconds: { type: 'string', default: '45' },
    drop: { type: 'string', default: '10' }, // how many clients to disconnect
    'offline-seconds': { type: 'string', default: '8' },
  },
});

const baseUrl = positionals[0];
const clientCount = Number(values.clients);
const seconds = Number(values.seconds);
const offlineMs = Number(values['offline-seconds']) * 1000;
const dropCount = Math.min(Number(values.drop), Math.floor(clientCount / 2));
const dropAtMs = (seconds * 1000) / 4;

if (!baseUrl || !(clientCount > 0) || !(seconds * 1000 > dropAtMs + offlineMs)) {
  console.error('Usage: npm run test:live -- <base URL> [--clients 50] [--seconds 45]');
  console.error('       [--drop 10] [--offline-seconds 8]');
  process.exit(1);
}

const problems = []; // anything here means the test failed
const firstArrival = new Map(); // seq -> when the first client received it
let startSeq = 0; // every client starts after this ball

function socketUrl(since) {
  const url = new URL('/ws', baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = new URLSearchParams({ matchId: 'demo', since });
  return url;
}

// Opens (or reopens) one client's socket, asking for the balls after its last.
function connect(client) {
  return new Promise((resolve) => {
    const ws = new WebSocket(socketUrl(client.last), { handshakeTimeout: CONNECT_TIMEOUT_MS });
    client.ws = ws;
    client.expectClose = false;
    let opened = false;
    ws.on('open', () => {
      opened = true;
      client.connectedAt = performance.now();
      resolve();
    });
    ws.on('message', (data) => receive(client, data));
    ws.on('error', (err) => {
      if (!opened) problems.push(`client ${client.number} could not connect: ${err.message}`);
    });
    ws.on('close', (code) => {
      if (opened && !client.expectClose) {
        problems.push(`client ${client.number} was disconnected by the server (code ${code})`);
      }
      resolve();
    });
  });
}

function receive(client, data) {
  const arrived = performance.now();
  const message = JSON.parse(data);
  if (message.type !== 'ball') return;

  if (message.seq !== client.last + 1) {
    problems.push(`client ${client.number} expected ball ${client.last + 1}, got ${message.seq}`);
  }
  client.last = Math.max(client.last, message.seq);

  if (!firstArrival.has(message.seq)) firstArrival.set(message.seq, arrived);
  client.arrivals.push({
    seq: message.seq,
    arrived,
    connectedAt: client.connectedAt,
    age: Date.now() - Date.parse(message.createdAt),
  });
}

// "p" is 50 for the median, 95 or 100.
function percentile(sorted, p) {
  return sorted[Math.max(Math.ceil((p / 100) * sorted.length) - 1, 0)];
}

function spreadText(numbers) {
  if (numbers.length === 0) return 'no data';
  const sorted = numbers.toSorted((a, b) => a - b);
  const [median, p95, max] = [50, 95, 100].map((p) => Math.round(percentile(sorted, p)));
  return `median ${median} ms, 95th percentile ${p95} ms, max ${max} ms`;
}

async function currentLastSeq() {
  const response = await fetch(new URL('/api/matches/demo', baseUrl), {
    signal: AbortSignal.timeout(60_000), // a sleeping free server takes a while to wake
  });
  if (!response.ok) throw new Error(`GET /api/matches/demo answered ${response.status}`);
  return (await response.json()).match.lastSeq;
}

async function main() {
  console.log(`${clientCount} clients, ${seconds} seconds, against ${baseUrl}`);
  startSeq = await currentLastSeq();
  const clients = Array.from({ length: clientCount }, (_, i) => ({
    number: i + 1,
    last: startSeq,
    arrivals: [],
  }));
  await Promise.all(clients.map(connect));
  const connected = clients.filter((client) => client.ws.readyState === WebSocket.OPEN).length;
  console.log(`connected: ${connected} of ${clientCount}`);
  const started = performance.now();

  // Drop some clients, leave them offline, then bring them back.
  await sleep(dropAtMs);
  const dropped = clients.slice(0, dropCount);
  for (const client of dropped) {
    client.expectClose = true;
    client.ws.terminate(); // like a phone losing its network: no goodbye
  }
  await sleep(100); // let messages already on the way be counted
  const lastBeforeDrop = dropped.map((client) => client.last);
  console.log(`dropped ${dropped.length} clients for ${offlineMs / 1000} s`);
  await sleep(offlineMs);
  const newestAtReturn = Math.max(...clients.map((client) => client.last));
  const missed = lastBeforeDrop.map((last) => newestAtReturn - last);
  await Promise.all(dropped.map(connect));
  console.log(`reconnected them; each had missed ${Math.min(...missed)} or more balls`);
  if (dropped.length > 0 && Math.min(...missed) < 1) {
    problems.push('no ball was bowled while the clients were offline, so replay was not tested');
  }

  await sleep(seconds * 1000 - (performance.now() - started));

  // The last ball may still be on its way to some clients.
  const endSeq = Math.max(...clients.map((client) => client.last));
  await sleep(LIMIT_MS);
  for (const client of clients) {
    client.expectClose = true;
    client.ws.close();
  }
  report(clients, endSeq);
}

function report(clients, endSeq) {
  const spreads = [];
  const ages = [];
  const liveSeqs = new Set();
  for (const client of clients) {
    const received = client.arrivals.map((a) => a.seq).filter((seq) => seq <= endSeq);
    const exact =
      received.length === endSeq - startSeq && received.every((seq, i) => seq === startSeq + 1 + i);
    if (!exact) {
      problems.push(
        `client ${client.number} got ${received.length} balls, expected each of ` +
          `${startSeq + 1} to ${endSeq} exactly once`,
      );
    }
    for (const { seq, arrived, connectedAt, age } of client.arrivals) {
      // "Live" means this connection was open before anyone had the ball.
      // Balls a client got by replay are not timed.
      if (seq > endSeq || connectedAt >= firstArrival.get(seq)) continue;
      liveSeqs.add(seq);
      spreads.push(arrived - firstArrival.get(seq));
      ages.push(age);
    }
  }
  const late = spreads.filter((ms) => ms > LIMIT_MS).length;
  if (late > 0) problems.push(`${late} deliveries were more than ${LIMIT_MS} ms behind`);
  if (liveSeqs.size === 0) problems.push('no live ball arrived');

  console.log('');
  console.log(`balls per client: ${endSeq - startSeq} (seq ${startSeq + 1} to ${endSeq})`);
  console.log(`live balls timed: ${liveSeqs.size}, deliveries timed: ${spreads.length}`);
  console.log(`behind the first client to get it: ${spreadText(spreads)}`);
  console.log(`since createdAt (depends on both clocks): ${spreadText(ages)}`);
  finish();
}

function finish() {
  if (problems.length === 0) {
    console.log('\nPASS');
    process.exit(0);
  }
  console.log(`\nFAIL, ${problems.length} problems:`);
  for (const problem of problems.slice(0, 10)) console.log(`  ${problem}`);
  if (problems.length > 10) console.log(`  and ${problems.length - 10} more`);
  process.exit(1);
}

main().catch((err) => {
  problems.push(err.cause?.message ?? err.message);
  finish();
});
