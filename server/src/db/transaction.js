// Runs "work" in one transaction: either all of its changes are saved or none.
export async function withTransaction(pool, work) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    // If even ROLLBACK fails, the connection is unusable and must be thrown away.
    await client.query('ROLLBACK').catch((rollbackError) => (broken = rollbackError));
    throw err;
  } finally {
    client.release(broken);
  }
}
