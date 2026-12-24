// A host name or address, with an optional port. The Host header is sent by the
// visitor, so it goes into a header of ours only if it looks like one.
const HOST = /^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d{1,5})?$/i;

// Headers that tell the browser to be strict. Set on every answer.
export function securityHeaders(req, res, next) {
  const host = req.get('host') ?? '';
  // Some Safari versions do not count our own WebSocket as 'self', so it is
  // also named in full.
  const sockets = HOST.test(host) ? ` ws://${host} wss://${host}` : '';
  res.set({
    'Content-Security-Policy':
      `default-src 'self'; connect-src 'self'${sockets}; object-src 'none'; ` +
      `base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
    'X-Content-Type-Options': 'nosniff', // never guess a file's type
    'Referrer-Policy': 'no-referrer', // other sites are not told our addresses
  });
  next();
}
