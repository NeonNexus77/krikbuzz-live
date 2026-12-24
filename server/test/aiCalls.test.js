import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import {
  createAskModel,
  createCommentaryModels,
  createFlashLiteLimit,
  createVoiceModel,
} from '../src/ai/models.js';
import { createCallLimit } from '../src/ai/callLimit.js';
import { createChatAI, createGemma } from '../src/moderation/gemma.js';
import { answers, hangs, says, startFakeGoogle, status } from './fakeGoogle.js';

const KEY = 'secret-key-456';
const SCHEMA = { type: 'OBJECT', properties: { a: { type: 'INTEGER' } } };

describe('calling Gemini', () => {
  let fake;
  let warnings;
  const ask = (options) => createAskModel({ apiKey: KEY, url: fake.url, ...options });
  // Answers one after the other.
  const inTurn = (...list) => (res, request) => list.shift()(res, request);
  const logged = () => warnings.mock.calls.map((c) => c.arguments.join(' '));

  before(async () => {
    fake = await startFakeGoogle();
  });
  after(() => fake.close());
  beforeEach(() => {
    fake.requests = [];
    fake.respond = answers({ a: 1 });
    warnings = mock.method(console, 'warn', () => {});
  });
  afterEach(() => mock.restoreAll());

  it('asks for JSON with little thinking, with the key only in a header', async () => {
    assert.deepEqual(await ask()('words', SCHEMA), { a: 1 });
    const [request] = fake.requests;
    assert.equal(request.url, '/generate');
    assert.equal(request.headers['x-goog-api-key'], KEY);
    assert.deepEqual(request.body, {
      contents: [{ role: 'user', parts: [{ text: 'words' }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: SCHEMA,
        thinkingConfig: { thinkingLevel: 'minimal' },
      },
    });
  });

  it('uses the right Google model for each job', async () => {
    const urls = [];
    mock.method(globalThis, 'fetch', async (url) => {
      urls.push(url);
      return Response.json({ candidates: [{ content: { parts: [{ text: '{}' }] } }] });
    });
    const models = [...createCommentaryModels({ apiKey: KEY }), createAskModel({ apiKey: KEY })];
    for (const model of models) await model('x', SCHEMA);
    const names = urls.map((url) => /models\/(.+):generateContent$/.exec(url)[1]);
    assert.deepEqual(names, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite']);
  });

  it('raises the temperature for commentary only', async () => {
    fake.respond = answers({});
    const options = { apiKey: KEY, url: fake.url };
    for (const model of createCommentaryModels(options)) await model('x', SCHEMA);
    await createAskModel(options)('x', SCHEMA);
    const temperatures = fake.requests.map((r) => r.body.generationConfig.temperature);
    assert.deepEqual(temperatures, [1.1, 1.1, undefined]);
  });

  it('ignores thinking parts', async () => {
    fake.respond = (res) =>
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'hm', thought: true }, { text: '{"a":2}' }] } }],
      }));
    assert.deepEqual(await ask()('x', SCHEMA), { a: 2 });
  });

  it('logs only the kind of failure', async () => {
    const cases = [
      [status(429), 'HTTP 429'],
      [status(500), 'HTTP 500'],
      [says('{"a":', 'MAX_TOKENS'), 'unclear answer, MAX_TOKENS'],
      [says('private words'), 'unclear answer'],
      [says('private words', 'private words'), 'unclear answer'],
      [says('5'), 'unclear answer'],
      [hangs, 'TimeoutError'],
    ];
    const model = ask();
    for (const [behaviour, kind] of cases) {
      fake.respond = behaviour;
      assert.equal(await model('private words', SCHEMA, { timeoutMs: 200 }), null, kind);
      assert.equal(logged().at(-1), `AI gave no answer: ${kind}`);
    }
    assert.doesNotMatch(logged().join(), /private|secret-key/);
  });

  it('tries once more after a 503', async () => {
    fake.respond = inTurn(status(503), answers({ a: 3 }));
    const started = Date.now();
    assert.deepEqual(await ask()('x', SCHEMA), { a: 3 });
    assert.ok(Date.now() - started >= 180, 'it waits a moment first');
    assert.equal(fake.requests.length, 2);
    assert.equal(logged().length, 0);
  });

  it('gives up after two 503s, and never retries anything else', async () => {
    fake.respond = status(503);
    assert.equal(await ask()('x', SCHEMA), null);
    assert.equal(fake.requests.length, 2);
    assert.deepEqual(logged(), ['AI gave no answer: HTTP 503']);
    for (const code of [429, 500, 502]) {
      fake.requests = [];
      fake.respond = status(code);
      await ask()('x', SCHEMA);
      assert.equal(fake.requests.length, 1);
    }
  });

  it('keeps the retry inside the one time limit', async () => {
    // A slow 503, then silence: both tries together may take 400 ms.
    fake.respond = inTurn((res) => setTimeout(status(503), 100, res), hangs);
    let started = Date.now();
    assert.equal(await ask()('x', SCHEMA, { timeoutMs: 400 }), null);
    assert.ok(Date.now() - started < 600, `took ${Date.now() - started} ms`);
    assert.equal(fake.requests.length, 2);
    // No time left for the wait: there is no second try.
    fake.requests = [];
    fake.respond = status(503);
    started = Date.now();
    assert.equal(await ask()('x', SCHEMA, { timeoutMs: 100 }), null);
    assert.ok(Date.now() - started < 190, `took ${Date.now() - started} ms`);
    assert.equal(fake.requests.length, 1);
    assert.equal(logged().at(-1), 'AI gave no answer: TimeoutError');
  });

  it('counts the retry against the limits', async () => {
    let time = Date.parse('2026-12-01T09:00:00Z');
    const model = ask({ now: () => time });
    for (let i = 0; i < 9; i += 1) await model('x', SCHEMA);
    fake.requests = [];
    fake.respond = status(503);
    await model('x', SCHEMA); // the 10th call of this minute: no room to retry
    assert.equal(fake.requests.length, 1);

    time += 60_000;
    fake.requests = [];
    for (let i = 0; i < 6; i += 1) await model('x', SCHEMA); // 5 calls of 2 tries
    assert.equal(fake.requests.length, 10);
  });

  it('does not try Gemma again after a 503: the backup is asked instead', async () => {
    const gemma = createGemma({ apiKey: KEY, url: fake.url });
    fake.respond = inTurn(status(503), says('ABUSE'));
    assert.equal(await gemma('x'), null);
    assert.equal(fake.requests.length, 1);
  });

  it('stops at the daily limit of each model', async () => {
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }),
    );
    let time = Date.parse('2026-12-01T08:00:00Z'); // midnight in California
    const now = () => time;
    const [first, backup] = createCommentaryModels({ apiKey: KEY, now });
    const limits = [[first, 480], [backup, 120], [createAskModel({ apiKey: KEY, now }), 200]];
    for (const [model, perDay] of limits) {
      time = Date.parse('2026-12-01T08:00:00Z');
      for (let i = 0; i < 10; i += 1) assert.ok(await model('x', SCHEMA));
      assert.equal(await model('x', SCHEMA), null, '10 a minute');
      time += 60_000;
      for (let i = 10; i < perDay; i += 1) {
        time += 7000;
        assert.ok(await model('x', SCHEMA), `call ${i + 1} of ${perDay}`);
      }
      time += 60_000;
      assert.equal(await model('x', SCHEMA), null, `after ${perDay}`);
      time = Date.parse('2026-12-02T08:00:00Z');
      assert.ok(await model('x', SCHEMA), 'a new day');
    }
  });

  describe('the shared count of gemini-3.1-flash-lite', () => {
    let time;
    let calls; // the model of every call that reached Google
    let flashLite;
    let options;
    const now = () => time;
    const FLASH_LITE = 'gemini-3.1-flash-lite';
    const sent = () => calls.filter((name) => name === FLASH_LITE).length;
    // All four jobs on the model. For the chat check, Gemma is busy every time.
    const jobs = () => {
      const [, backup] = createCommentaryModels(options);
      const chat = createChatAI(options);
      return [
        () => backup('x', SCHEMA),
        () => createAskModel(options)('x', SCHEMA),
        () => createVoiceModel(options)('x', SCHEMA),
        () => chat('x'),
      ];
    };

    beforeEach(() => {
      time = Date.parse('2026-12-01T08:00:00Z');
      calls = [];
      flashLite = createFlashLiteLimit(now);
      options = { apiKey: KEY, now, flashLite };
      mock.method(globalThis, 'fetch', async (url) => {
        const name = /models\/(.+):generateContent$/.exec(url)[1];
        calls.push(name);
        if (name.startsWith('gemma')) return new Response('{}', { status: 503 });
        const text = name === FLASH_LITE ? 'OK' : '{}';
        return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
      });
    });

    it('lets the four jobs together make 14 calls in 60 seconds', async () => {
      const [backup, ask, voice, chat] = jobs();
      for (let i = 0; i < 10; i += 1) for (const job of [backup, ask, voice, chat]) await job();
      assert.equal(sent(), 14);
      time += 59_999;
      for (const job of [backup, ask, voice, chat]) await job();
      assert.equal(sent(), 14);
      time += 1; // the first calls are now a minute old
      for (let i = 0; i < 10; i += 1) for (const job of [backup, ask, voice, chat]) await job();
      assert.equal(sent(), 28);
    });

    it('counts a refused call nowhere', async () => {
      const own = createCallLimit({ perMinute: 2, perDay: 3, now, shared: flashLite });
      // Refused by the shared count: the job's own minute and day stay empty.
      for (let i = 0; i < 14; i += 1) assert.equal(flashLite(), true);
      for (let i = 0; i < 20; i += 1) assert.equal(own(), false);
      assert.equal(own.dayUsedUp(), false);
      time += 60_000;
      assert.deepEqual([own(), own()], [true, true]);
      // Refused by the job's own minute: no shared turn is used.
      for (let i = 0; i < 20; i += 1) assert.equal(own(), false);
      let free = 0;
      while (flashLite()) free += 1;
      assert.equal(free, 12);
      time += 60_000;
      assert.equal(own(), true);
      assert.equal(own.dayUsedUp(), true);
    });

    it('does not hold back gemini-3.5-flash-lite or Gemma', async () => {
      while (flashLite());
      const [main] = createCommentaryModels(options);
      for (let i = 0; i < 10; i += 1) assert.ok(await main('x', SCHEMA));
      await createGemma(options)('x');
      assert.equal(calls.length, 11);
      assert.equal(sent(), 0);
    });
  });

  it('never calls without a key', async () => {
    assert.equal(await createAskModel({ apiKey: '', url: fake.url })('x', SCHEMA), null);
    assert.equal(fake.requests.length, 0);
  });
});
