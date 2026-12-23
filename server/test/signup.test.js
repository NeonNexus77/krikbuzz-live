import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import { startTestApp } from './helpers.js';

const valid = { email: 'fan@example.com', password: 'password123', name: 'Asha' };

describe('POST /api/auth/signup', () => {
  let app;
  before(async () => {
    app = await startTestApp();
  });
  after(() => app?.close());
  beforeEach(() => app.pool.query('DELETE FROM users'));

  const signup = (body) => app.post('/api/auth/signup', body);

  it('creates a fan and returns a token and the user', async () => {
    const res = await signup(valid);
    assert.equal(res.status, 201);
    assert.deepEqual(Object.keys(res.body).sort(), ['token', 'user']);
    const { id, ...rest } = res.body.user;
    assert.ok(Number.isInteger(id));
    assert.deepEqual(rest, { email: 'fan@example.com', name: 'Asha', role: 'fan' });
  });

  it('gives an HS256 token that expires in 7 days and carries no role', async () => {
    const res = await signup(valid);
    const { header, payload } = jwt.decode(res.body.token, { complete: true });
    assert.equal(header.alg, 'HS256');
    assert.equal(payload.exp - payload.iat, 7 * 24 * 60 * 60);
    assert.equal(payload.role, undefined);
  });

  it('ignores a role sent in the body', async () => {
    const res = await signup({ ...valid, role: 'admin' });
    assert.equal(res.body.user.role, 'fan');
    const { rows } = await app.pool.query('SELECT role FROM users');
    assert.equal(rows[0].role, 'fan');
  });

  it('stores a bcrypt hash and never returns it', async () => {
    const res = await signup(valid);
    const { rows } = await app.pool.query('SELECT password_hash FROM users');
    assert.match(rows[0].password_hash, /^\$2[aby]\$10\$/);
    assert.ok(!res.text.includes(rows[0].password_hash));
    assert.ok(!res.text.includes(valid.password));
  });

  it('trims the name and lowercases the email', async () => {
    const res = await signup({ ...valid, email: '  Fan@Example.COM ', name: '  Asha  ' });
    assert.equal(res.body.user.email, 'fan@example.com');
    assert.equal(res.body.user.name, 'Asha');
  });

  it('accepts values exactly at the limits', async () => {
    const res = await signup({ ...valid, password: 'a'.repeat(8), name: 'n'.repeat(50) });
    assert.equal(res.status, 201);
    const long = await signup({ ...valid, email: 'b@example.com', password: 'a'.repeat(72) });
    assert.equal(long.status, 201);
  });

  const badInputs = {
    'email without @': { email: 'fan.example.com' },
    'email without a dot': { email: 'fan@example' },
    'email with a space': { email: 'f an@example.com' },
    'email with a zero byte': { email: 'fan\u0000@example.com' },
    'very long email': { email: `${'a'.repeat(250)}@example.com` },
    'number as email': { email: 42 },
    'missing email': { email: undefined },
    'password of 7 characters': { password: 'a'.repeat(7) },
    'password of 73 bytes': { password: 'a'.repeat(73) },
    'password of 25 characters but 75 bytes': { password: '€'.repeat(25) },
    'array as password': { password: ['password123'] },
    'missing password': { password: undefined },
    'blank name': { name: '   ' },
    'name of 51 characters': { name: 'n'.repeat(51) },
    'name with a zero byte': { name: 'As\u0000ha' },
    'object as name': { name: { first: 'Asha' } },
    'missing name': { name: undefined },
  };
  for (const [title, change] of Object.entries(badInputs)) {
    it(`answers 400 for ${title}`, async () => {
      const res = await signup({ ...valid, ...change });
      assert.equal(res.status, 400);
      assert.equal(typeof res.body.error, 'string');
    });
  }

  it('answers 409 for a used email, whatever the letter case', async () => {
    await signup(valid);
    const res = await signup({ ...valid, email: 'FAN@example.com' });
    assert.equal(res.status, 409);
    assert.equal(typeof res.body.error, 'string');
  });

  it('keeps email unique in the database itself, whatever the letter case', async () => {
    const insert = "INSERT INTO users (email, password_hash, name) VALUES ($1, 'x', 'x')";
    await app.pool.query(insert, ['same@example.com']);
    await assert.rejects(app.pool.query(insert, ['SAME@example.com']), { code: '23505' });
  });

  it('lets only one of many simultaneous signups win', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => signup(valid)));
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409, 409, 409]);
  });

  it('does not limit many signups from one address', async () => {
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) => signup({ ...valid, email: `fan${i}@example.com` })),
    );
    assert.ok(results.every((r) => r.status === 201));
  });
});
