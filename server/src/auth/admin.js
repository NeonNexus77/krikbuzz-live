import { hashPassword } from './password.js';
import { cleanEmail, emailError, passwordError } from './validate.js';

// Creates the admin account from the server settings. Signup can never do this.
export async function ensureAdmin(pool, { adminEmail, adminPassword }) {
  if (!adminEmail && !adminPassword) return;
  if (!adminEmail || !adminPassword) {
    console.warn('WARNING: set both ADMIN_EMAIL and ADMIN_PASSWORD to create the admin');
    return;
  }
  const problem = emailError(adminEmail) ?? passwordError(adminPassword);
  if (problem) {
    throw new Error(`Admin account settings: ${problem}`);
  }

  const email = cleanEmail(adminEmail);
  const passwordHash = await hashPassword(adminPassword);
  const created = await pool.query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, 'Admin', 'admin')
     ON CONFLICT DO NOTHING`,
    [email, passwordHash],
  );
  if (created.rowCount === 1) {
    console.log('Admin account created');
    return;
  }

  // The email is taken. Someone else may have signed up with it, so we must
  // not give that account admin rights automatically.
  const { rows } = await pool.query('SELECT role FROM users WHERE lower(email) = $1', [email]);
  if (rows[0]?.role !== 'admin') {
    console.warn(
      'WARNING: ADMIN_EMAIL already belongs to a fan account. It was NOT made admin, ' +
        'so there may be no admin. Use a different ADMIN_EMAIL or fix the account by hand.',
    );
  }
}
