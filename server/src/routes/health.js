import { Router } from 'express';

export const healthRouter = Router();

// Does not touch the database, so it answers even when the database is down.
healthRouter.get('/', (req, res) => {
  res.json({ status: 'ok' });
});
