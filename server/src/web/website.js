import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

// Where "npm run build" puts the website.
export const DIST = fileURLToPath(new URL('../../../dist/', import.meta.url));

// Serves the built website. If it was never built, every request passes
// through, so the API works without it.
export function website(dir = DIST) {
  return express.static(dir, {
    setHeaders(res, path) {
      // A file in assets/ has a code of its content in its name, so it can be
      // kept for a year. index.html names those files, so it is always checked.
      const hashed = path.includes(`${sep}assets${sep}`);
      res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
}
