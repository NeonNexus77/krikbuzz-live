import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { requireAuth, requireRole } from '../src/auth/middleware.js';
import { createToken } from '../src/auth/token.js';
import { JWT_SECRET, listen, openTestDatabase } from './helpers.js';

describe('requireAuth and requireRole', () => {
  let pool;
  let app;
  let fanId;
  let adminId;

  before(async () => {
    pool = await openTestDatabase();
    const insert = `INSERT INTO users (email, password_hash, name, role)
                    VALUES ($1, 'x', 'x', $2) RETURNING id`;
    fanId = (await pool.query(insert, ['fan@example.com', 'fan'])).rows[0].id;
    adminId = (await pool.query(insert, ['admin@example.com', 'admin'])).rows[0].id;

    // A tiny app used only here: the real app has no protected route yet.
    const testApp = express();
    const auth = requireAuth(pool, JWT_SECRET);
    testApp.get('/me', auth, (req, res) => res.json(req.user));
    testApp.get('/admin', auth, requireRole('admin'), (req, res) => res.json({ ok: true }));
    app = await listen(testApp);
  });
  after(async () => {
    await app?.close();
    await pool?.end();
  });

  const get = (path, authorization) =>
    app.request('GET', path, { headers: authorization ? { authorization } : {} });
  const bearer = (token) => `Bearer ${token}`;

  it('accepts a valid token and loads the user', async () => {
    const res = await get('/me', bearer(createToken(fanId, JWT_SECRET)));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { id: fanId, email: 'fan@example.com', name: 'x', role: 'fan' });
  });

  it('answers 401 for a missing, malformed, forged or expired token', async () => {
    const good = createToken(fanId, JWT_SECRET);
    const subject = String(fanId);
    const bad = {
      missing: undefined,
      'no Bearer word': good,
      'wrong scheme': `Basic ${good}`,
      'empty token': 'Bearer ',
      'not a token': 'Bearer hello',
      'changed token': bearer(`${good.slice(0, -4)}AAAA`),
      'other secret': bearer(createToken(fanId, 'another-secret-another-secret-123456')),
      expired: bearer(jwt.sign({}, JWT_SECRET, { subject, expiresIn: -10 })),
      'other algorithm': bearer(jwt.sign({}, JWT_SECRET, { subject, algorithm: 'HS512' })),
      unsigned: bearer(jwt.sign({}, null, { subject, algorithm: 'none' })),
    };
    for (const [title, header] of Object.entries(bad)) {
      const res = await get('/me', header);
      assert.equal(res.status, 401, title);
      assert.equal(typeof res.body.error, 'string', title);
    }
  });

  it('answers 401 when the user no longer exists', async () => {
    const res = await get('/me', bearer(createToken(999999, JWT_SECRET)));
    assert.equal(res.status, 401);
  });

  it('answers 403 to a fan and lets an admin in', async () => {
    assert.equal((await get('/admin', bearer(createToken(fanId, JWT_SECRET)))).status, 403);
    assert.equal((await get('/admin', bearer(createToken(adminId, JWT_SECRET)))).status, 200);
    assert.equal((await get('/admin')).status, 401);
  });

  it('takes the role from the database, not from the token', async () => {
    const lying = jwt.sign({ role: 'admin' }, JWT_SECRET, { subject: String(fanId) });
    assert.equal((await get('/admin', bearer(lying))).status, 403);
  });
});
