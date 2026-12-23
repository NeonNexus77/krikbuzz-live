// Run with "npm run db:setup" to create the tables without starting the server.
import { loadConfig } from '../config.js';
import { applySchema } from './applySchema.js';
import { createPool } from './pool.js';

const pool = createPool(loadConfig());
try {
  await applySchema(pool);
  console.log('Database is ready');
} finally {
  await pool.end();
}
