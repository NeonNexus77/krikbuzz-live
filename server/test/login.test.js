import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startTestApp } from './helpers.js';

const account = { email: 'fan@example.com', password: 'p'.repeat(72), name: 'Asha' };

describe('POST /api/auth/login', () => {
  let app;
  before(async () => {
    app = await startTestApp();
    await app.post('/api/auth/signup', account);
  });
  after(() => app?.close());

  const login = (email, password) => app.post('/api/auth/login', { email, password });

  it('returns a token and the user, ignoring the email letter case', async () => {
    const res = await login(' FAN@Example.com', account.password);
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.token, 'string');
    assert.deepEqual(Object.keys(res.body.user).sort(), ['email', 'id', 'name', 'role']);
    assert.ok(!res.text.includes('$2'), 'no password hash in the response');
  });

  it('answers a wrong password and an unknown email in exactly the same way', async () => {
    const wrong = await login(account.email, 'not-the-password');
    const unknown = await login('nobody@example.com', 'not-the-password');
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.text, unknown.text);
  });

  it('takes about as long for an unknown email as for a wrong password', async () => {
    // Without the dummy hash an unknown email would be many times faster.
    async function medianTime(email) {
      const times = [];
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        await login(email, 'not-the-password');
        times.push(performance.now() - start);
      }
      return times.sort((a, b) => a - b)[2];
    }
    await login(account.email, account.password); // clears the failed count
    const wrong = await medianTime(account.email);
    const unknown = await medianTime('timing@example.com');
    const ratio = unknown / wrong;
    assert.ok(ratio > 0.4 && ratio < 2.5, `unknown ${unknown} ms, wrong ${wrong} ms`);
  });

  it('rejects a longer password that only starts with the right 72 bytes', async () => {
    const res = await login(account.email, `${account.password}extra`);
    assert.equal(res.status, 401);
  });

  it('answers 400 for missing or non-string values', async () => {
    const bodies = [
      {},
      { email: account.email },
      { password: account.password },
      { email: 1, password: account.password },
      { email: account.email, password: 12345678 },
      { email: 'fan\u0000@example.com', password: account.password },
      [],
    ];
    for (const body of bodies) {
      const res = await app.post('/api/auth/login', body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
  });

  it('treats SQL in the input as plain text', async () => {
    const res = await login("x'or'1'='1@example.com", "' OR '1'='1");
    assert.equal(res.status, 401);
  });
});
