import { createApp } from '../src/app.js';
import { applySchema } from '../src/db/applySchema.js';
import { createPool } from '../src/db/pool.js';
import { createRecentBalls } from '../src/live/recentBalls.js';
import { createEngine } from '../src/sim/engine.js';

export const JWT_SECRET = 'test-secret-that-is-longer-than-32-characters';

// Connects to the test database and empties it. Tests delete rows, so this
// refuses any database that does not have "test" in its name.
export async function openTestDatabase() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('Set TEST_DATABASE_URL to run the tests');
  }
  const pool = createPool({ databaseUrl: url, databaseSsl: false });
  // We ask the database for its own name instead of trusting the URL text.
  const { rows } = await pool.query('SELECT current_database() AS name');
  if (!rows[0].name.includes('test')) {
    await pool.end();
    throw new Error(`Refusing to run tests: database "${rows[0].name}" has no "test" in its name`);
  }
  await applySchema(pool);
  await pool.query('DELETE FROM predictions'); // first: each one belongs to a user
  await pool.query('DELETE FROM chat_messages'); // these too
  await pool.query('DELETE FROM users');
  for (const table of ['matches', 'games', 'balls', 'prepared_innings']) {
    await pool.query(`DELETE FROM ${table}`);
  }
  return pool;
}

// Starts an app on a free port and returns helpers for calling it.
export async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function request(method, path, { body, rawBody, headers = {} } = {}) {
    const response = await fetch(baseUrl + path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, body: JSON.parse(text) };
  }

  return {
    server,
    baseUrl,
    request,
    post: (path, body, headers) => request('POST', path, { body, headers }),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// The real app with the test database.
export async function startTestApp({ trustProxy = 0, loginLimiter } = {}) {
  const pool = await openTestDatabase();
  const config = { jwtSecret: JWT_SECRET, trustProxy };
  const engine = createEngine({ pool });
  // Not started here, because most tests need no matches. Those that do create
  // the matches first and then call recent.start().
  // The live site checks the database every 5 seconds. Tests need not wait so long.
  const recent = createRecentBalls({ pool, engine, pollMs: 200 });
  const server = await listen(createApp({ config, pool, loginLimiter, engine, recent }));
  return {
    ...server,
    pool,
    recent,
    async close() {
      await recent.stop();
      await server.close();
      await pool.end();
    },
  };
}
