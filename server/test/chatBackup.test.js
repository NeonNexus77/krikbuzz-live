import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { checkMessage } from '../src/moderation/checkMessage.js';
import { createChatAI } from '../src/moderation/gemma.js';
import { hangs, promptOf, says, startFakeGoogle, status } from './fakeGoogle.js';

describe('chat check: the backup model', () => {
  let gemma;
  let backup;
  const chatAI = (options) =>
    createChatAI({ apiKey: 'secret-key', url: gemma.url, backupUrl: backup.url, ...options });

  before(async () => {
    gemma = await startFakeGoogle();
    backup = await startFakeGoogle();
  });
  after(() => {
    gemma.close();
    backup.close();
  });
  beforeEach(() => {
    gemma.requests = [];
    backup.requests = [];
    gemma.respond = says('OK');
    backup.respond = says('ABUSE');
    mock.method(console, 'warn', () => {});
  });
  afterEach(() => mock.restoreAll());

  it('is not asked when Gemma answers', async () => {
    assert.equal(await chatAI()('hi'), 'ok');
    assert.equal(backup.requests.length, 0);
  });

  it('is asked the same question after a 503, with no second try on Gemma', async () => {
    for (const code of [503, 500, 429]) {
      gemma.requests = [];
      backup.requests = [];
      gemma.respond = status(code);
      assert.equal(await chatAI()('hi there'), 'abuse', String(code));
      assert.equal(gemma.requests.length, 1);
      assert.equal(backup.requests.length, 1);
      assert.equal(promptOf(backup.requests[0]), promptOf(gemma.requests[0]));
      const settings = backup.requests[0].body.generationConfig;
      assert.deepEqual(settings.thinkingConfig, { thinkingLevel: 'minimal' });
    }
  });

  it('is asked after a time-out, and after an unclear answer', async () => {
    gemma.respond = hangs;
    const started = Date.now();
    assert.equal(await chatAI()('hi'), 'abuse');
    assert.ok(Date.now() - started < 2800, `took ${Date.now() - started} ms`);
    gemma.respond = says('maybe');
    assert.equal(await chatAI()('hi'), 'abuse');
  });

  it('keeps the whole wait at about 3 seconds', async () => {
    gemma.respond = hangs;
    backup.respond = hangs;
    const started = Date.now();
    assert.equal(await chatAI()('hi'), null);
    const took = Date.now() - started;
    assert.ok(took >= 2900 && took < 3600, `took ${took} ms`);
  });

  it('is read strictly, and the word list decides when both give nothing', async () => {
    gemma.respond = status(503);
    for (const behaviour of [status(503), says('I think it is fine')]) {
      backup.requests = [];
      backup.respond = behaviour;
      assert.deepEqual(await checkMessage('hello', chatAI()), { allowed: true, by: 'word list' });
      assert.deepEqual(await checkMessage('stupid', chatAI()), { allowed: false, by: 'word list' });
      assert.equal(backup.requests.length, 2); // no second try here either
    }
  });

  it('never sees a word the list blocks', async () => {
    assert.deepEqual(await checkMessage('fuck', chatAI()), { allowed: false, by: 'word list' });
    assert.equal(gemma.requests.length + backup.requests.length, 0);
  });

  it('stops at 60 calls a day, then leaves it to the word list', async () => {
    mock.method(globalThis, 'fetch', async (url) =>
      url === backup.url
        ? Response.json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] })
        : new Response('{}', { status: 503 }),
    );
    let time = Date.parse('2026-12-01T08:00:00Z'); // midnight in California
    const ask = chatAI({ now: () => time });
    for (let i = 0; i < 60; i += 1) {
      time += 7000; // slow enough for the limit per minute
      assert.equal(await ask('hi'), 'ok', `call ${i + 1}`);
    }
    time += 7000;
    assert.equal(await ask('hi'), null);
    assert.deepEqual(await checkMessage('stupid', ask), { allowed: false, by: 'word list' });
  });
});
