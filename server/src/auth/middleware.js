import { verifyToken } from './token.js';

// Lets a request through only with a valid token of an existing user,
// and puts that user on req.user.
export function requireAuth(pool, jwtSecret) {
  return async (req, res, next) => {
    const match = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '');
    if (!match) {
      return res.status(401).json({ error: 'Login required' });
    }

    let userId;
    try {
      userId = verifyToken(match[1], jwtSecret);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    // Asked every time, so a deleted user or a changed role counts at once.
    const { rows } = await pool.query(
      'SELECT id, email, name, role FROM users WHERE id = $1',
      [userId],
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    req.user = rows[0];
    next();
  };
}

// Use after requireAuth.
export function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) {
      return res.status(403).json({ error: 'You are not allowed to do this' });
    }
    next();
  };
}
