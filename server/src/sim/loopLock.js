import pg from 'pg';

// Any fixed number: every server of this app asks for the same lock.
const LOCK_ID = 727_001;

// A Postgres advisory lock that only one server can hold, so only one of them
// runs the loop. It belongs to one database connection and is freed when that
// connection ends. It therefore needs a direct or "session" mode connection,
// not a "transaction" mode pooler.
// Returns null if another server holds the lock.
export async function tryLoopLock({ databaseUrl, databaseSsl }) {
  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: databaseSsl,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
    keepAlive: true,
  });
  // Without this listener, a dropped connection would crash the server.
  client.on('error', (err) => console.error('Loop lock connection error:', err.message));

  const release = () => client.end().catch(() => {});
  try {
    await client.connect();
    const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_ID]);
    if (!rows[0].locked) {
      await release();
      return null;
    }
  } catch (err) {
    await release();
    throw err;
  }

  // check() fails if the connection, and with it the lock, is gone.
  return { check: () => client.query('SELECT 1'), release };
}
