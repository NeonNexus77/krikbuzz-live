import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { loadConfig } from '../src/config.js';
import { JWT_SECRET, openTestDatabase } from './helpers.js';

const base = { DATABASE_URL: 'postgres://u:p@localhost/db', JWT_SECRET };

describe('config', () => {
  it('requires DATABASE_URL and a JWT_SECRET of 32+ characters', () => {
    assert.throws(() => loadConfig({ JWT_SECRET }), /DATABASE_URL/);
    assert.throws(() => loadConfig({ DATABASE_URL: base.DATABASE_URL }), /JWT_SECRET/);
    assert.throws(() => loadConfig({ ...base, JWT_SECRET: 'x'.repeat(31) }), /32/);
    assert.ok(loadConfig({ ...base, JWT_SECRET: 'x'.repeat(32) }));
  });

  it('has safe defaults', () => {
    const config = loadConfig(base);
    assert.equal(config.databaseSsl, false);
    assert.equal(config.trustProxy, 0);
    assert.equal(config.port, 3000);
    assert.equal(config.ballIntervalMs, 2500);
    assert.equal(config.maxWsConnections, 2000);
  });

  it('always checks the certificate when SSL is on', () => {
    const config = loadConfig({ ...base, DATABASE_SSL: 'on' });
    assert.deepEqual(config.databaseSsl, { rejectUnauthorized: true });
  });

  it('rejects unclear or unsafe settings', () => {
    assert.throws(() => loadConfig({ ...base, DATABASE_SSL: 'true' }), /DATABASE_SSL/);
    const url = `${base.DATABASE_URL}?sslmode=no-verify`;
    assert.throws(() => loadConfig({ ...base, DATABASE_URL: url }), /ssl/);
    assert.throws(() => loadConfig({ ...base, TRUST_PROXY: 'true' }), /TRUST_PROXY/);
    assert.throws(() => loadConfig({ ...base, BALL_INTERVAL_MS: '0' }), /BALL_INTERVAL_MS/);
  });
});

describe('server process', () => {
  const entry = fileURLToPath(new URL('../src/index.js', import.meta.url));
  before(async () => {
    const pool = await openTestDatabase(); // also proves it really is a test database
    await pool.end();
  });

  let child;
  after(() => child?.kill('SIGKILL'));

  // Only the given settings are passed on, so a local .env cannot interfere.
  function startServer(env) {
    child = spawn(process.execPath, [entry], { env });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    return { child, output: () => output };
  }

  it('refuses to start without a JWT_SECRET', async () => {
    const server = startServer({ DATABASE_URL: process.env.TEST_DATABASE_URL });
    const [code] = await once(server.child, 'close');
    assert.equal(code, 1);
    assert.match(server.output(), /JWT_SECRET is missing/);
  });

  it('starts, answers, and shuts down cleanly on SIGTERM', { timeout: 15_000 }, async () => {
    const env = { DATABASE_URL: process.env.TEST_DATABASE_URL, JWT_SECRET, PORT: '0' };
    const server = startServer(env);
    let port;
    while (!port) {
      await once(server.child.stdout, 'data');
      port = /listening on port (\d+)/.exec(server.output())?.[1];
    }
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 200);

    server.child.kill('SIGTERM');
    const [code] = await once(server.child, 'close');
    assert.equal(code, 0);
    assert.match(server.output(), /Shutting down/);
  });

  it('closes open WebSockets with 1012 and still exits quickly', { timeout: 15_000 }, async () => {
    const env = { DATABASE_URL: process.env.TEST_DATABASE_URL, JWT_SECRET, PORT: '0' };
    const server = startServer(env);
    let port;
    while (!port) {
      await once(server.child.stdout, 'data');
      port = /listening on port (\d+)/.exec(server.output())?.[1];
    }
    const url = `ws://127.0.0.1:${port}/ws?matchId=demo`;
    const polite = new WebSocket(url);
    const silent = new WebSocket(url);
    await Promise.all([once(polite, 'open'), once(silent, 'open')]);
    silent.pause(); // never answers the close

    const closed = once(polite, 'close');
    const started = Date.now();
    server.child.kill('SIGTERM');
    const [[closeCode], [exitCode]] = await Promise.all([closed, once(server.child, 'close')]);
    silent.terminate();
    assert.equal(closeCode, 1012);
    assert.equal(exitCode, 0);
    assert.ok(Date.now() - started < 4000, `took ${Date.now() - started} ms`);
  });
});
