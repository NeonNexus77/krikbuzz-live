import bcrypt from 'bcryptjs';

// How slow a hash is. Each step up doubles the time, for us and for attackers.
const COST = 10;

// Used when the email does not exist, so that login takes as long as it does
// for a real account and nobody can tell which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('no account has this password', COST);

export function hashPassword(password) {
  return bcrypt.hash(password, COST);
}

export async function checkPassword(password, hash) {
  const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  // bcrypt ignores everything after 72 bytes, so without this check a longer
  // password with the right first 72 bytes would be accepted.
  return Boolean(hash) && matches && !bcrypt.truncates(password);
}
