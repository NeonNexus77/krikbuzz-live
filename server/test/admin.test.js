import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { ensureAdmin } from '../src/auth/admin.js';
import { checkPassword } from '../src/auth/password.js';
import { openTestDatabase } from './helpers.js';

const settings = { adminEmail: 'Boss@Example.com', adminPassword: 'admin-password' };

describe('admin account', () => {
  let pool;
  before(async () => {
    pool = await openTestDatabase();
    mock.method(console, 'log', () => {});
  });
  beforeEach(() => pool.query('DELETE FROM users'));
  after(async () => {
    mock.restoreAll();
    await pool?.end();
  });

  const users = async () => (await pool.query('SELECT * FROM users')).rows;

  it('is created once, even if the server starts many times', async () => {
    await ensureAdmin(pool, settings);
    await ensureAdmin(pool, settings);
    const rows = await users();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].email, 'boss@example.com');
    assert.equal(rows[0].role, 'admin');
    assert.ok(await checkPassword(settings.adminPassword, rows[0].password_hash));
  });

  it('does not promote an existing fan, and warns', async () => {
    await pool.query(
      "INSERT INTO users (email, password_hash, name) VALUES ('boss@example.com', 'x', 'x')",
    );
    const warn = mock.method(console, 'warn', () => {});
    await ensureAdmin(pool, settings);
    warn.mock.restore();
    assert.equal((await users())[0].role, 'fan');
    assert.match(warn.mock.calls[0].arguments[0], /NOT made admin/);
  });

  it('does nothing unless both settings are given', async () => {
    const warn = mock.method(console, 'warn', () => {});
    await ensureAdmin(pool, { adminEmail: '', adminPassword: '' });
    await ensureAdmin(pool, { adminEmail: 'boss@example.com', adminPassword: '' });
    warn.mock.restore();
    assert.equal((await users()).length, 0);
    assert.equal(warn.mock.callCount(), 1);
  });

  it('refuses a password that is too short', async () => {
    await assert.rejects(ensureAdmin(pool, { ...settings, adminPassword: 'short' }), /at least 8/);
  });
});
