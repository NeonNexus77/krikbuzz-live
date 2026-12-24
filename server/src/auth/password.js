import bcrypt from 'bcryptjs';
import { createPasswordQueue } from './passwordQueue.js';

// How slow a hash is. Each step up doubles the time, for us and for attackers.
const COST = 10;

// Used when the email does not exist, so that login takes as long as it does
// for a real account and nobody can tell which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('no account has this password', COST);

// Hashing and comparing are slow on purpose, so they run in a worker thread.
export const passwordQueue = createPasswordQueue();

export function hashPassword(password) {
  return passwordQueue.run('hashSync', [password, COST]);
}

export async function checkPassword(password, hash) {
  const matches = await passwordQueue.run('compareSync', [password, hash ?? DUMMY_HASH]);
  // bcrypt ignores everything after 72 bytes, so without this check a longer
  // password with the right first 72 bytes would be accepted.
  return Boolean(hash) && matches && !bcrypt.truncates(password);
}
