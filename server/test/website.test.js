import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { JWT_SECRET, listen } from './helpers.js';

// Serving the built website and the security headers. No database is used.

const config = { jwtSecret: JWT_SECRET, trustProxy: 0 };

describe('website files and headers', () => {
  let dir;
  let app;
  let bare; // an app that was never built

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'krikbuzz-web-'));
    await mkdir(join(dir, 'assets'));
    await writeFile(join(dir, 'index.html'), '<!doctype html><title>Krikbuzz Live</title>');
    await writeFile(join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
    app = await listen(createApp({ config, pool: {}, webDir: dir }));
    bare = await listen(createApp({ config, pool: {}, webDir: join(dir, 'nothing') }));
  });
  after(async () => {
    await app?.close();
    await bare?.close();
    await rm(dir, { recursive: true, force: true });
  });

  const get = (server, path) => fetch(server.baseUrl + path);

  it('serves index.html, always checked again', async () => {
    const res = await get(app, '/');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
  });

  it('lets hashed assets be kept for a year', async () => {
    const res = await get(app, '/assets/index-abc123.js');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  });

  it('keeps JSON 404 answers for unknown paths', async () => {
    for (const path of ['/api/nothing', '/assets/missing.js', '/nothing']) {
      const res = await get(app, path);
      assert.equal(res.status, 404, path);
      assert.deepEqual(await res.json(), { error: 'Not found' });
    }
  });

  it('answers the API without a built website', async () => {
    assert.equal((await get(bare, '/api/health')).status, 200);
    assert.equal((await get(bare, '/')).status, 404);
  });

  it('puts the safety headers on every answer', async () => {
    const host = app.baseUrl.replace('http://', '');
    for (const path of ['/', '/assets/index-abc123.js', '/api/health', '/api/nothing']) {
      const { headers } = await get(app, path);
      const policy = headers.get('content-security-policy');
      assert.match(policy, /default-src 'self';/);
      assert.ok(policy.includes(`connect-src 'self' ws://${host} wss://${host};`), policy);
      assert.match(policy, /frame-ancestors 'none'/);
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.equal(headers.get('referrer-policy'), 'no-referrer');
    }
  });

  it('does not copy a strange Host header into the policy', async () => {
    const { request } = await import('node:http');
    const policy = await new Promise((resolve, reject) => {
      const headers = { host: 'evil.example; script-src *' };
      const req = request(`${app.baseUrl}/api/health`, { headers }, (res) => {
        res.resume();
        resolve(res.headers['content-security-policy']);
      });
      req.on('error', reject);
      req.end();
    });
    assert.doesNotMatch(policy, /evil/);
  });
});
