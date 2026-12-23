import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';
import { createApp } from '../src/app.js';
import { JWT_SECRET, listen } from './helpers.js';

// A database that always fails. It shows what needs no database, and what a
// visitor sees when something breaks inside.
const brokenPool = {
  query: async () => {
    throw new Error('secret internal detail');
  },
};

describe('health and errors', () => {
  let app;
  before(async () => {
    const config = { jwtSecret: JWT_SECRET, trustProxy: 0 };
    app = await listen(createApp({ config, pool: brokenPool }));
  });
  after(() => app?.close());

  it('answers the health check exactly, without a database', async () => {
    const res = await app.request('GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.text, '{"status":"ok"}');
  });

  it('answers 400 for malformed JSON', async () => {
    const res = await app.request('POST', '/api/auth/login', { rawBody: '{"email":' });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: 'Invalid JSON' });
  });

  it('answers 400 when the body is not JSON at all', async () => {
    const res = await app.request('POST', '/api/auth/signup', {
      rawBody: 'email=a@b.com',
      headers: { 'content-type': 'text/plain' },
    });
    assert.equal(res.status, 400);
  });

  it('answers 413 for a body that is too large', async () => {
    const res = await app.post('/api/auth/signup', { name: 'x'.repeat(20_000) });
    assert.equal(res.status, 413);
    assert.equal(typeof res.body.error, 'string');
  });

  it('answers 404 for an unknown route', async () => {
    const res = await app.request('GET', '/api/nothing');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Not found' });
  });

  it('answers 500 without leaking details', async () => {
    const log = mock.method(console, 'error', () => {});
    const res = await app.post('/api/auth/login', { email: 'a@b.com', password: 'password123' });
    log.mock.restore();
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { error: 'Something went wrong' });
    assert.ok(!res.text.includes('secret internal detail'));
  });
});
