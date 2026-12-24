import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createToken } from '../src/auth/token.js';
import { createChatLimiter } from '../src/chat/chatLimiter.js';
import { createChatRoom, KEEP_MESSAGES } from '../src/chat/chatRoom.js';
import { saveMessage } from '../src/db/chatStore.js';
import { JWT_SECRET } from './helpers.js';
import { startLive, until } from './liveHelpers.js';

describe('chat', () => {
  let ctx;
  let clock;
  let asked; // texts that reached the pretend AI
  let answer; // what the pretend AI says
  let delay;
  let log;

  beforeEach(async () => {
    clock = 1_000_000;
    asked = [];
    answer = null;
    delay = 0;
    log = mock.method(console, 'log', () => {});
    const askAI = async (text) => {
      asked.push(text);
      await sleep(delay);
      return answer;
    };
    const chatLimiter = createChatLimiter({ now: () => clock });
    ctx = await startLive({ appOptions: { askAI, chatLimiter } });
  });
  afterEach(async () => {
    await ctx?.close();
    mock.restoreAll();
  });

  async function fan(name = 'Ann') {
    const { rows } = await ctx.pool.query(
      `INSERT INTO users (email, password_hash, name) VALUES ($1, 'x', $2) RETURNING id`,
      [`${name.toLowerCase()}.secret@example.com`, name],
    );
    const id = rows[0].id;
    const headers = { authorization: `Bearer ${createToken(id, JWT_SECRET)}` };
    return {
      id,
      name,
      say: (text, match = 'demo') => ctx.app.post(`/api/matches/${match}/chat`, { text }, headers),
      headers,
    };
  }

  const history = async (match = 'demo') =>
    (await ctx.app.request('GET', `/api/matches/${match}/chat`)).body.messages;
  const stored = async () =>
    (await ctx.pool.query('SELECT text FROM chat_messages ORDER BY id')).rows.map((r) => r.text);
  const chats = (client) => client.messages.filter((m) => m.type === 'chat');

  it('saves, answers 201 and sends it to live fans, with no seq and no email', async () => {
    const ann = await fan();
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    const finished = await ctx.watch('matchId=demo-1');
    await until(() => client.messages.length === 1);

    const res = await ann.say('  <b>what a shot</b> 🏏  ');
    assert.equal(res.status, 201);
    const { message } = res.body;
    assert.deepEqual(Object.keys(message), ['id', 'userId', 'name', 'text', 'createdAt']);
    assert.deepEqual(
      [message.userId, message.name, message.text],
      [ann.id, 'Ann', '<b>what a shot</b> 🏏'],
    );
    assert.equal(new Date(message.createdAt).toISOString(), message.createdAt);

    await until(() => chats(client).length === 1);
    assert.deepEqual(chats(client)[0], { type: 'chat', message });
    assert.equal(chats(finished).length, 0);
    const everything = res.text + JSON.stringify(client.messages) + JSON.stringify(await history());
    assert.doesNotMatch(everything, /@|email/);
    // The log says who decided, but never what was written.
    const lines = log.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
    assert.match(lines, /allowed by word list/);
    assert.doesNotMatch(lines, /shot/);
  });

  it('answers 401 without a good token', async () => {
    const path = '/api/matches/demo/chat';
    assert.equal((await ctx.app.post(path, { text: 'hi' })).status, 401);
    const bad = await ctx.app.post(path, { text: 'hi' }, { authorization: 'Bearer nonsense' });
    assert.equal(bad.status, 401);
  });

  it('answers 400 for text that is missing, invisible or too long', async () => {
    const ann = await fan();
    const bad = [undefined, null, 5, ['hi'], '', '   ', '\u200b\u200d\ufeff', '\u3164\u2800', '\u0301'];
    for (const text of [...bad, 'a\u0000b', 'a'.repeat(301), '🏏'.repeat(301)]) {
      assert.equal((await ann.say(text)).status, 400, JSON.stringify(text));
    }
    const noBody = await ctx.app.request('POST', '/api/matches/demo/chat', { headers: ann.headers });
    assert.equal(noBody.status, 400);
    assert.deepEqual(asked, []);
    // 300 characters as a person counts them are fine, even as emoji or Hindi.
    for (const text of ['🏏'.repeat(300), 'क'.repeat(300), `  ${'a'.repeat(300)}  `]) {
      assert.equal((await ann.say(text)).status, 201);
    }
    // Invalid messages did not use up the limit.
    assert.equal((await ann.say('x')).status, 201);
  });

  it('answers 404 for an unknown match and 409 for a finished one', async () => {
    const ann = await fan();
    for (const id of ['nope', 'demo-99']) {
      assert.equal((await ann.say('hi', id)).status, 404);
      assert.equal((await ctx.app.request('GET', `/api/matches/${id}/chat`)).status, 404);
    }
    assert.equal((await ann.say('hi', 'demo-1')).status, 409);
    await ann.say('hello');
    assert.deepEqual(await history('demo-1'), []);
    assert.equal((await history()).length, 1);
  });

  it('lets exactly 5 of 6 simultaneous messages through while the AI is slow', async () => {
    const ann = await fan();
    delay = 300;
    answer = 'ok';
    const results = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => ann.say(`msg ${n}`)));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 201, 201, 201, 201, 429]);
    const refused = results.find((r) => r.status === 429);
    assert.equal(refused.headers.get('retry-after'), '10');
    assert.equal(typeof refused.body.error, 'string');
    assert.equal(asked.length, 5);
    assert.equal((await stored()).length, 5);
  });

  it('has a sliding window that refused tries do not stretch', async () => {
    const ann = await fan();
    const bob = await fan('Bob');
    assert.equal((await ann.say('one')).status, 201);
    clock += 4000;
    for (const text of ['two', 'three', 'four', 'five']) {
      assert.equal((await ann.say(text)).status, 201);
    }
    assert.equal((await ann.say('six')).headers.get('retry-after'), '6');
    assert.equal((await bob.say('my own limit')).status, 201);
    clock += 5999;
    assert.equal((await ann.say('still too soon')).status, 429);
    clock += 1; // ten seconds after "one": only that one is free again
    assert.equal((await ann.say('seven')).status, 201);
    assert.equal((await ann.say('eight')).status, 429);
  });

  it('refuses abuse with 422, counts it, and never saves or sends it', async () => {
    const ann = await fan();
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    await until(() => client.messages.length === 1);
    const blocked = await ann.say('you f.u.c.k');
    assert.equal(blocked.status, 422);
    assert.match(blocked.body.error, /friendly/);
    assert.deepEqual(asked, []); // the word list was enough

    answer = 'abuse';
    assert.equal((await ann.say('a sly insult')).status, 422);
    answer = null;
    assert.equal((await ann.say('stupid shot')).status, 422);
    assert.equal((await ann.say('bakwas')).status, 422);
    answer = 'ok';
    assert.equal((await ann.say('stupid shot, but I love him')).status, 201);
    assert.equal((await ann.say('sixth')).status, 429);

    await until(() => chats(client).length === 1);
    assert.deepEqual(await stored(), ['stupid shot, but I love him']);
    assert.equal(chats(client).length, 1);
    assert.equal((await history()).length, 1);
  });

  it('gives the newest 50, oldest first, and sees new messages at once', async () => {
    const ann = await fan();
    assert.deepEqual(await history(), []);
    await ctx.pool.query(
      `INSERT INTO chat_messages (match_id, user_id, text)
       SELECT 'demo', $1, 'old ' || n FROM generate_series(1, 60) n`,
      [ann.id],
    );
    const fresh = await ann.say('newest');
    const messages = await history();
    assert.equal(messages.length, 50);
    assert.equal(messages[0].text, 'old 12');
    assert.deepEqual(messages.at(-1), fresh.body.message);
    // Many page loads share one query.
    const query = mock.method(ctx.pool, 'query');
    await Promise.all([1, 2, 3, 4, 5].map(() => history()));
    assert.equal(query.mock.calls.filter((c) => /chat_messages/.test(c.arguments[0])).length, 0);
  });

  it('keeps sharing a query until it is old, and tries again after a failure', async () => {
    let time = 0;
    let fail = true;
    let queries = 0;
    const pool = {
      async query() {
        queries += 1;
        if (fail) throw new Error('database is down');
        return { rows: [] };
      },
    };
    const room = createChatRoom({ pool, now: () => time });
    await assert.rejects(room.newest());
    fail = false;
    await room.newest();
    await room.newest();
    assert.equal(queries, 2);
    time += 2000;
    await room.newest();
    assert.equal(queries, 3);
  });

  it('keeps only about the newest 500 messages', async () => {
    const ann = await fan();
    const room = createChatRoom({ pool: ctx.pool });
    for (let i = 0; i < KEEP_MESSAGES + 120; i += 1) await room.save(ann, `m${i}`);
    const texts = await stored();
    assert.ok(texts.length >= KEEP_MESSAGES && texts.length < KEEP_MESSAGES + 50, `${texts.length}`);
    assert.equal(texts.at(-1), `m${KEEP_MESSAGES + 119}`);
  });

  it('cannot deadlock with a server that is starting', async () => {
    const ann = await fan();
    const starting = await ctx.pool.connect();
    try {
      // What schema.sql does at startup, in the same order.
      await starting.query('BEGIN');
      await starting.query('ALTER TABLE users ENABLE ROW LEVEL SECURITY');
      const saving = saveMessage(ctx.pool, { matchId: 'demo', user: ann, text: 'hi' });
      saving.catch(() => {});
      await until(async () => {
        const { rows } = await ctx.pool.query('SELECT 1 FROM pg_locks WHERE NOT granted');
        return rows.length > 0;
      });
      await starting.query('ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY');
      await starting.query('COMMIT');
      assert.equal((await saving).text, 'hi');
    } finally {
      await starting.query('ROLLBACK').catch(() => {});
      starting.release();
    }
  });

  it('forgets users who have been quiet', () => {
    let time = 0;
    const limiter = createChatLimiter({ now: () => time });
    for (let user = 0; user < 1000; user += 1) limiter.start(user);
    assert.equal(limiter.size(), 1000);
    time += 10_000;
    limiter.start('later');
    assert.equal(limiter.size(), 1);
  });
});
