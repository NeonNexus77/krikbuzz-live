import { readFile } from 'node:fs/promises';

// Creates any missing tables.
export async function applySchema(pool) {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}
