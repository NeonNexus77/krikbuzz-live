import { Router } from 'express';
import { answerQuestion } from '../ai/answerQuestion.js';
import { ballsOfRound } from '../db/ballStore.js';
import { MATCH_ID } from '../sim/engine.js';
import { findGame } from './findGame.js';

const MAX_QUESTION = 300;

// "Ask the match". No login. It reads only balls already bowled, and the
// question is never logged.
export function createAskRouter({ pool, recent, askModel, askLimiter }) {
  const router = Router();

  router.post('/:id/ask', async (req, res) => {
    const question = req.body?.question;
    if (typeof question !== 'string' || question.trim() === '') {
      return res.status(400).json({ error: 'question is required' });
    }
    if ([...question].length > MAX_QUESTION) {
      return res.status(400).json({ error: `A question can have at most ${MAX_QUESTION} characters` });
    }

    const { id } = req.params;
    const game = await findGame(recent, id);
    if (!game) return res.status(404).json({ error: 'Match not found' });

    const waitSeconds = askLimiter.start(req.ip);
    if (waitSeconds > 0) {
      res.set('Retry-After', String(waitSeconds));
      return res.status(429).json({ error: 'Too many questions. Please wait a little' });
    }

    const balls =
      id === MATCH_ID
        ? recent.ballsOfRound(game.round)
        : await ballsOfRound(pool, MATCH_ID, game.round);
    const answer = await answerQuestion({
      question: question.trim(),
      balls,
      teams: [game.team1, game.team2],
      askModel,
      mayUseAI: () => askLimiter.takeAI(req.ip),
    });
    res.json(answer);
  });

  return router;
}
