import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createLoginLimiter } from '../src/auth/loginLimiter.js';
import { startTestApp } from './helpers.js';

const password = 'password123';
const MINUTE = 60 * 1000;

describe('failed login limit', () => {
  let app;
  let proxied; // same app, but behind one trusted proxy
  let clock = 1_000_000;

  before(async () => {
    app = await startTestApp({ loginLimiter: createLoginLimiter({ now: () => clock }) });
    proxied = await startTestApp({ trustProxy: 1 });
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) {
      await app.post('/api/auth/signup', { email: `${name}@example.com`, password, name });
    }
  });
  after(async () => {
    await app?.close();
    await proxied?.close();
  });

  const login = (server, email, pass, headers) =>
    server.post('/api/auth/login', { email, password: pass }, headers);

  async function fail(server, email, times, headers) {
    for (let i = 0; i < times; i++) {
      const res = await login(server, email, 'wrong-password', headers);
      assert.equal(res.status, 401);
    }
  }

  it('blocks after 10 failures, even with the right password, and says when to retry', async () => {
    await fail(app, 'a@example.com', 10);
    const res = await login(app, 'a@example.com', password);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '900');
    assert.equal(typeof res.body.error, 'string');
    // The limit is per email, so another account is not affected.
    assert.equal((await login(app, 'b@example.com', password)).status, 200);
  });

  it('cannot be avoided by changing the letter case of the email', async () => {
    assert.equal((await login(app, 'A@Example.com', password)).status, 429);
  });

  it('allows tries again after 15 minutes', async () => {
    await fail(app, 'c@example.com', 10);
    clock += 14 * MINUTE;
    const early = await login(app, 'c@example.com', password);
    assert.equal(early.status, 429);
    assert.equal(early.headers.get('retry-after'), '60');
    clock += MINUTE;
    assert.equal((await login(app, 'c@example.com', password)).status, 200);
  });

  it('clears the count after a successful login', async () => {
    await fail(app, 'd@example.com', 9);
    assert.equal((await login(app, 'd@example.com', password)).status, 200);
    await fail(app, 'd@example.com', 10);
  });

  it('does not count successful logins', async () => {
    for (let i = 0; i < 12; i++) {
      assert.equal((await login(app, 'e@example.com', password)).status, 200);
    }
  });

  it('lets no more than 10 of many simultaneous guesses through', async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, () => login(app, 'f@example.com', 'wrong-password')),
    );
    assert.equal(results.filter((r) => r.status === 401).length, 10);
    assert.equal(results.filter((r) => r.status === 429).length, 30);
  });

  it('ignores X-Forwarded-For when no proxy is trusted', async () => {
    for (let i = 0; i < 10; i++) {
      await fail(app, 'spoof@example.com', 1, { 'x-forwarded-for': `10.0.0.${i}` });
    }
    const res = await login(app, 'spoof@example.com', password, {
      'x-forwarded-for': '10.0.0.99',
    });
    assert.equal(res.status, 429);
  });

  it('uses the address added by the trusted proxy, not one the visitor wrote', async () => {
    // The proxy appends the real address at the END of the header.
    for (let i = 0; i < 10; i++) {
      const headers = { 'x-forwarded-for': `10.0.0.${i}, 203.0.113.5` };
      await fail(proxied, 'proxy@example.com', 1, headers);
    }
    const same = await login(proxied, 'proxy@example.com', password, {
      'x-forwarded-for': '1.2.3.4, 203.0.113.5',
    });
    assert.equal(same.status, 429);
    const other = await login(proxied, 'proxy@example.com', password, {
      'x-forwarded-for': '203.0.113.6',
    });
    assert.equal(other.status, 401);
  });

  it('never remembers more keys than its maximum', () => {
    const limiter = createLoginLimiter({ maxKeys: 3 });
    for (let i = 0; i < 100; i++) limiter.start(`key${i}`);
    assert.equal(limiter.size(), 3);
  });

  it('forgets the least recently used key first', () => {
    const limiter = createLoginLimiter({ maxKeys: 2 });
    for (let i = 0; i < 10; i++) limiter.start('busy');
    limiter.start('quiet');
    limiter.start('busy'); // used again, so "quiet" is now the oldest
    limiter.start('new');
    assert.ok(limiter.start('busy') > 0, '"busy" is still blocked');
  });
});
