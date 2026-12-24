import { Router } from 'express';
import { findUser, requireAuth } from '../auth/middleware.js';
import { boardRow, predictionsOfUser, savePrediction } from '../db/predictionStore.js';
import { BUCKETS } from '../domain/predictions.js';
import { OVERS_PER_INNINGS } from '../domain/rules.js';
import { MATCH_ID } from '../sim/engine.js';
import { findGame } from './findGame.js';

const SAVE_ERRORS = {
  notFound: [404, 'Match not found'],
  started: [409, 'This over has already started'],
  duplicate: [409, 'You have already predicted this over'],
};

// Predictions and the leaderboard. Nothing here reads prepared_innings, so an
// answer never tells whether an over will really be bowled.
export function createPredictionsRouter({ pool, jwtSecret, recent, leaderboard }) {
  const router = Router();
  const login = requireAuth(pool, jwtSecret);

  router.post('/:id/predictions', login, async (req, res) => {
    const problem = bodyError(req.body);
    if (problem) return res.status(400).json({ error: problem });

    const { id } = req.params;
    if (id !== MATCH_ID) {
      if (!(await findGame(recent, id))) return notFound(res);
      return res.status(409).json({ error: 'This match has finished' });
    }

    const { innings, over, bucket } = req.body;
    const choice = { userId: req.user.id, matchId: id, innings, over, bucket };
    const { prediction, error } = await savePrediction(pool, choice);
    if (error) {
      const [status, message] = SAVE_ERRORS[error];
      return res.status(status).json({ error: message });
    }
    res.status(201).json({ prediction });
  });

  // Only ever the fan's own picks.
  router.get('/:id/predictions', login, async (req, res) => {
    const game = await findGame(recent, req.params.id);
    if (!game) return notFound(res);
    res.json({ predictions: await predictionsOfUser(pool, req.user.id, MATCH_ID, game.round) });
  });

  // Public. All demo matches share one board.
  router.get('/:id/leaderboard', async (req, res) => {
    if (!(await findGame(recent, req.params.id))) return notFound(res);
    const answer = { leaderboard: await leaderboard.top() };
    // A missing or bad token just means "not logged in" here.
    const { user } = await findUser(req, pool, jwtSecret);
    if (user) answer.me = await boardRow(pool, MATCH_ID, user.id);
    res.json(answer);
  });

  return router;
}

// What is wrong with the body of a new prediction, or null if nothing is.
function bodyError(body) {
  if (!body) return 'Send innings, over and bucket as JSON';
  const { innings, over, bucket } = body;
  if (innings !== 1 && innings !== 2) return 'innings must be the number 1 or 2';
  if (!Number.isInteger(over) || over < 1 || over > OVERS_PER_INNINGS) {
    return `over must be a whole number from 1 to ${OVERS_PER_INNINGS}`;
  }
  if (!BUCKETS.includes(bucket)) return `bucket must be one of ${BUCKETS.join(', ')}`;
  return null;
}

function notFound(res) {
  res.status(404).json({ error: 'Match not found' });
}
