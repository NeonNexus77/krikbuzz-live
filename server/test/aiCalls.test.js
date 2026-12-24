import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { createAskModel, createCommentaryModels } from '../src/ai/models.js';
import { createGemma } from '../src/moderation/gemma.js';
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

  it('retries Gemma too, inside its time limit', async () => {
    const gemma = createGemma({ apiKey: KEY, url: fake.url });
    fake.respond = inTurn(status(503), says('ABUSE'));
    assert.equal(await gemma('x'), 'abuse');
    assert.equal(fake.requests.length, 2);
  });

  it('stops at the daily limit of each model', async () => {
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }),
    );
    let time = Date.parse('2026-12-01T08:00:00Z'); // midnight in California
    const now = () => time;
    const [first, backup] = createCommentaryModels({ apiKey: KEY, now });
    const limits = [[first, 480], [backup, 280], [createAskModel({ apiKey: KEY, now }), 200]];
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

  it('never calls without a key', async () => {
    assert.equal(await createAskModel({ apiKey: '', url: fake.url })('x', SCHEMA), null);
    assert.equal(fake.requests.length, 0);
  });
});
