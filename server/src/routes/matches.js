import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { ballsAfter, ballsOfRound } from '../db/ballStore.js';
import { parseSince } from '../domain/requestValues.js';
import { nextOver } from '../domain/predictions.js';
import { matchScorecard, shortScores } from '../domain/scorecard.js';
import { MATCH_ID } from '../sim/engine.js';
import { findGame } from './findGame.js';

// Reading needs no login. Nothing here reads prepared_innings (upcoming balls).
// The previous and current game are answered from memory ("recent"), because
// reading them from the database for every page load uses up its free transfer.
export function createMatchesRouter({ pool, jwtSecret, engine, recent }) {
  const router = Router();

  function summary(id, game, scores) {
    return {
      id,
      status: id === MATCH_ID ? 'live' : 'finished',
      simulated: true,
      round: game.round,
      teams: [game.team1, game.team2],
      result: game.result,
      scores,
    };
  }

  router.get('/', async (req, res) => {
    const matches = [];
    for (const game of await recent.games()) {
      if (game.status === 'live') {
        const card = matchScorecard(recent.ballsOfRound(game.round));
        matches.unshift(summary(MATCH_ID, game, shortScores(card)));
      } else {
        matches.push(summary(`${MATCH_ID}-${game.round}`, game, game.scores));
      }
    }
    res.json({ matches });
  });

  router.get('/:id', async (req, res) => {
    const { id } = req.params;
    const game = await findGame(recent, id);
    if (!game) return notFound(res);

    const live = id === MATCH_ID;
    // Balls and lastSeq are read from memory in the same step, so they agree.
    const balls = live
      ? recent.ballsOfRound(game.round)
      : await ballsOfRound(pool, MATCH_ID, game.round);
    const lastSeq = recent.lastSeq();
    const card = matchScorecard(balls);
    const match = { ...summary(id, game, shortScores(card)), ...card };
    match.summaries = game.summaries ?? []; // highlights of the innings that have ended
    if (live) {
      match.lastSeq = lastSeq;
      // Where this game begins in the feed, so a page can ask for just this game.
      match.firstSeq = balls[0]?.seq ?? lastSeq + 1;
      match.nextOver = nextOver(balls);
    }
    res.json({ match });
  });

  router.get('/:id/balls', async (req, res) => {
    const since = parseSince(req.query.since);
    if (since === null) {
      return res.status(400).json({ error: 'since must be a whole number, 0 or more' });
    }

    const { id } = req.params;
    const game = await findGame(recent, id);
    if (!game) return notFound(res);

    let balls;
    if (id !== MATCH_ID) {
      balls = await ballsOfRound(pool, MATCH_ID, game.round, { since });
    } else if (since === 0 || recent.covers(since)) {
      // A new fan (since=0) has missed nothing. Sending only the previous and
      // current game, which is what memory holds, keeps the answer small:
      // 50 clients each replaying 20 games would overload a small server.
      balls = recent.after(since);
    } else {
      // A reconnecting fan gets every ball they missed, even from older games.
      balls = await ballsAfter(pool, MATCH_ID, since);
    }
    res.json({ balls });
  });

  router.post(
    '/:id/simulate',
    requireAuth(pool, jwtSecret),
    requireRole('admin'),
    async (req, res) => {
      const { id } = req.params;
      if (id === MATCH_ID) {
        return res.json({ ball: await engine.bowlNextBall() });
      }
      if (await findGame(recent, id)) {
        return res.status(409).json({ error: 'This match has finished' });
      }
      notFound(res);
    },
  );

  return router;
}

function notFound(res) {
  res.status(404).json({ error: 'Match not found' });
}
