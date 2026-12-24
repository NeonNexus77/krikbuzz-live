function rowToMessage(row) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    text: row.text,
    createdAt: row.created_at.toISOString(),
  };
}

// Saves a message. "user" is the logged in user; only the id and name are used.
// The query reads users before it touches chat_messages, so it locks them in
// that order, like a starting server does. The other way round, the two could
// block each other (see schema.sql).
export async function saveMessage(db, { matchId, user, text }) {
  const { rows } = await db.query(
    `WITH author AS (SELECT id FROM users WHERE id = $2)
     INSERT INTO chat_messages (match_id, user_id, text)
     SELECT $1, id, $3 FROM author
     RETURNING id, user_id, text, created_at`,
    [matchId, user.id, text],
  );
  return rowToMessage({ ...rows[0], name: user.name });
}

// The newest messages, oldest first. No email is read. users comes first in
// FROM for the same lock order as above.
export async function newestMessages(db, matchId, limit) {
  const { rows } = await db.query(
    `SELECT c.id, c.user_id, u.name, c.text, c.created_at
     FROM users u JOIN chat_messages c ON c.user_id = u.id
     WHERE c.match_id = $1
     ORDER BY c.id DESC LIMIT $2`,
    [matchId, limit],
  );
  return rows.reverse().map(rowToMessage);
}

// Deletes all but the newest "keep" messages, so the free database cannot fill up.
export async function deleteOldMessages(db, matchId, keep) {
  await db.query(
    `DELETE FROM chat_messages
     WHERE match_id = $1 AND id <= (
       SELECT id FROM chat_messages WHERE match_id = $1 ORDER BY id DESC OFFSET $2 LIMIT 1
     )`,
    [matchId, keep],
  );
}
