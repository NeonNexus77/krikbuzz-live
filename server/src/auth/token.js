import jwt from 'jsonwebtoken';

// The token only says who the user is. The role is read from the database.
export function createToken(userId, secret) {
  return jwt.sign({}, secret, {
    algorithm: 'HS256',
    expiresIn: '7d',
    subject: String(userId),
  });
}

// Returns the user id, or throws if the token is fake, changed or expired.
export function verifyToken(token, secret) {
  // Naming the algorithm stops a token from choosing how it gets checked.
  const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
  return Number(payload.sub);
}
