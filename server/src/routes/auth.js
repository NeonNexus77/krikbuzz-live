import { Router } from 'express';
import { checkPassword, hashPassword } from '../auth/password.js';
import { createToken } from '../auth/token.js';
import { cleanEmail, emailError, nameError, passwordError } from '../auth/validate.js';

// Postgres error code for "this value must be unique but already exists".
const UNIQUE_VIOLATION = '23505';

export function createAuthRouter({ pool, jwtSecret, loginLimiter }) {
  const router = Router();

  function sendSession(res, status, user) {
    // Listed one by one, so the password hash can never slip into a response.
    const { id, email, name, role } = user;
    res.status(status).json({
      token: createToken(id, jwtSecret),
      user: { id, email, name, role },
    });
  }

  router.post('/signup', async (req, res) => {
    // req.body is undefined when the request did not send JSON.
    const { email, password, name } = req.body ?? {};
    const problem = emailError(email) ?? passwordError(password) ?? nameError(name);
    if (problem) {
      return res.status(400).json({ error: problem });
    }

    const passwordHash = await hashPassword(password);
    try {
      // No role here: the database default makes every signup a fan.
      // No "is this email taken?" query first: two signups at the same moment
      // would both pass it. The unique index decides instead.
      const { rows } = await pool.query(
        `INSERT INTO users (email, password_hash, name)
         VALUES ($1, $2, $3)
         RETURNING id, email, name, role`,
        [cleanEmail(email), passwordHash, name.trim()],
      );
      sendSession(res, 201, rows[0]);
    } catch (err) {
      if (err.code !== UNIQUE_VIOLATION) throw err;
      res.status(409).json({ error: 'This email is already registered' });
    }
  });

  router.post('/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    // Signup's password rules are not repeated here: a short or long password
    // is simply a wrong password.
    const problem = emailError(email) ?? (typeof password === 'string' ? null : 'Password is required');
    if (problem) {
      return res.status(400).json({ error: problem });
    }

    const address = cleanEmail(email);
    const limitKey = `${req.ip} ${address}`;
    const waitSeconds = loginLimiter.start(limitKey);
    if (waitSeconds > 0) {
      res.set('Retry-After', String(waitSeconds));
      return res.status(429).json({ error: 'Too many failed logins. Try again later' });
    }

    const { rows } = await pool.query(
      'SELECT id, email, name, role, password_hash FROM users WHERE lower(email) = $1',
      [address],
    );
    const user = rows[0];
    // Runs even when there is no such user: see password.js.
    const correct = await checkPassword(password, user?.password_hash);
    if (!correct) {
      return res.status(401).json({ error: 'Wrong email or password' });
    }

    loginLimiter.success(limitKey);
    sendSession(res, 200, user);
  });

  return router;
}
