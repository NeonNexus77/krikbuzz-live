import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, describe, it, mock } from 'node:test';
import { checkPassword, hashPassword, passwordQueue } from '../src/auth/password.js';
import { createPasswordQueue, PasswordsBusy } from '../src/auth/passwordQueue.js';
import { startTestApp } from './helpers.js';

const script = new URL('./brokenWorker.js', import.meta.url);

describe('password worker', () => {
  it('keeps the server responsive during 20 checks at once, with every result right', async () => {
    const hash = await hashPassword('right password');
    assert.match(hash, /^\$2[aby]\$10\$/); // cost 10

    // A timer that should fire every 20 ms. The longest gap is how long a ball
    // would have been held up.
    let ticks = 0;
    let longest = 0;
    let last = Date.now();
    const timer = setInterval(() => {
      ticks += 1;
      longest = Math.max(longest, Date.now() - last);
      last = Date.now();
    }, 20);
    const finished = [];
    const results = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const right = await checkPassword(i % 2 ? 'wrong password' : 'right password', hash);
        finished.push(i);
        return right;
      }),
    );
    clearInterval(timer);

    assert.deepEqual(results, Array.from({ length: 20 }, (_, i) => i % 2 === 0));
    assert.deepEqual(finished, Array.from({ length: 20 }, (_, i) => i)); // one at a time, in order
    // On the main thread the gap was seconds. The limit is wide, for slow machines.
    assert.ok(ticks >= 5, `${ticks} ticks`);
    assert.ok(longest < 500, `longest gap ${longest} ms`);
  });

  it('keeps the 72 byte rule and refuses an unknown email', async () => {
    const password = 'a'.repeat(72);
    const hash = await hashPassword(password);
    assert.equal(await checkPassword(password, hash), true);
    assert.equal(await checkPassword(`${password}b`, hash), false);
    assert.equal(await checkPassword('no account has this password', undefined), false);
  });

  it('lets 200 jobs wait and refuses the next one', async () => {
    const queue = createPasswordQueue({ script });
    // One being done and 200 waiting.
    const jobs = Array.from({ length: 201 }, (_, i) => queue.run('echo', [i]));
    await assert.rejects(queue.run('echo', [201]), PasswordsBusy);
    assert.deepEqual(await Promise.all(jobs), Array.from({ length: 201 }, (_, i) => i));
    assert.equal(await queue.run('echo', ['again']), 'again');
  });

  it('rejects the waiting jobs if the worker dies, and starts a new one', async () => {
    const logged = mock.method(console, 'error', () => {});
    const queue = createPasswordQueue({ script });
    for (const method of ['die', 'crash']) {
      const jobs = [queue.run('echo', [1]), queue.run(method, []), queue.run('echo', [3])];
      const results = await Promise.allSettled(jobs);
      assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected', 'rejected'], method);
      assert.equal(await queue.run('echo', [4]), 4);
    }
    assert.equal(logged.mock.callCount(), 1); // only "crash" is an error
    mock.restoreAll();
  });

  it('finishes its jobs, and then does not keep the program running', () => {
    const code = `
      import { checkPassword, hashPassword } from './server/src/auth/password.js';
      const hash = await hashPassword('secret one');
      await new Promise((resolve) => setTimeout(resolve, 50));
      console.log(await checkPassword('secret one', hash));`;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: new URL('../..', import.meta.url),
      timeout: 20_000,
      encoding: 'utf8',
    });
    assert.equal(output, 'true\n');
  });
});

describe('password worker: too busy', () => {
  let app;
  before(async () => {
    app = await startTestApp();
  });
  after(() => app?.close());

  it('answers signup and login with 503 and Retry-After', async () => {
    mock.method(passwordQueue, 'run', () => Promise.reject(new PasswordsBusy()));
    const body = { email: 'busy@example.com', password: 'long enough', name: 'Busy' };
    for (const path of ['/api/auth/signup', '/api/auth/login']) {
      const res = await app.post(path, body);
      assert.equal(res.status, 503, path);
      assert.equal(res.headers.get('retry-after'), '10');
      assert.deepEqual(res.body, { error: 'Too many logins right now. Please try again shortly' });
    }
    mock.restoreAll();
  });
});
