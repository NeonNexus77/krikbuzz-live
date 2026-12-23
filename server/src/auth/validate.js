// Each function returns an error message, or null when the value is fine.

// Control characters are invisible ones; Postgres cannot even store some.
const CONTROL_CHARACTERS = /\p{Cc}/u;

export function cleanEmail(email) {
  return email.trim().toLowerCase();
}

export function emailError(email) {
  if (typeof email !== 'string') return 'Email is required';
  const value = cleanEmail(email);
  const looksRight = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (!looksRight || value.length > 254 || CONTROL_CHARACTERS.test(value)) {
    return 'Email is not valid';
  }
  return null;
}

export function passwordError(password) {
  if (typeof password !== 'string') return 'Password is required';
  if (password.length < 8) return 'Password must be at least 8 characters';
  // Bytes, not characters: an emoji or a Hindi letter takes several bytes,
  // and bcrypt ignores everything after 72 bytes.
  if (Buffer.byteLength(password) > 72) return 'Password is too long (72 bytes at most)';
  return null;
}

export function nameError(name) {
  if (typeof name !== 'string') return 'Name is required';
  // [...text] counts an emoji as one character; text.length would count two.
  const length = [...name.trim()].length;
  if (length < 1 || length > 50) return 'Name must be 1 to 50 characters';
  if (CONTROL_CHARACTERS.test(name.trim())) return 'Name has characters that are not allowed';
  return null;
}
