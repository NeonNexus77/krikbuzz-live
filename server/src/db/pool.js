import pg from 'pg';

// A pool keeps a few database connections open and shares them between requests.
export function createPool({ databaseUrl, databaseSsl }) {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    ssl: databaseSsl,
    max: 10,
    connectionTimeoutMillis: 5000,
    // A query on a silently dead connection must fail, not hang for ever.
    query_timeout: 15_000,
  });
  // Without this listener, a dropped idle connection would crash the server.
  pool.on('error', (err) => console.error('Database connection error:', err.message));
  return pool;
}
