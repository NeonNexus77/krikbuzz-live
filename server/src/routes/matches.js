import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { ballsAfter, ballsOfRound } from '../db/ballStore.js';
import { matchScorecard, shortScores } from '../domain/scorecard.js';
import { MATCH_ID } from '../sim/engine.js';

// Reading needs no login. Nothing here reads prepared_innings (upcoming balls).
export function createMatchesRouter({ pool, jwtSecret, engine }) {
  const router = Router();

  // "demo" is the game being played; "demo-12" is finished game 12.
  // Returns null for anything else.
  async function findGame(id) {
    if (id === MATCH_ID) {
      const { rows } = await pool.query(
        `SELECT g.*, m.last_seq FROM matches m
         JOIN games g ON g.match_id = m.id AND g.round = m.round
         WHERE m.id = $1`,
        [MATCH_ID],
      );
      return rows[0] ?? null;
    }
    const round = /^demo-([1-9]\d{0,8})$/.exec(id)?.[1];
    if (!round) return null;
    const { rows } = await pool.query(
      `SELECT * FROM games WHERE match_id = $1 AND round = $2 AND status = 'finished'`,
      [MATCH_ID, Number(round)],
    );
    return rows[0] ?? null;
  }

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
    const live = await findGame(MATCH_ID);
    if (live) {
      const card = matchScorecard(await ballsOfRound(pool, MATCH_ID, live.round));
      matches.push(summary(MATCH_ID, live, shortScores(card)));
    }
    const { rows } = await pool.query(
      `SELECT * FROM games WHERE match_id = $1 AND status = 'finished' ORDER BY round DESC`,
      [MATCH_ID],
    );
    for (const game of rows) {
      matches.push(summary(`${MATCH_ID}-${game.round}`, game, game.scores));
    }
    res.json({ matches });
  });

  router.get('/:id', async (req, res) => {
    const { id } = req.params;
    const game = await findGame(id);
    if (!game) return notFound(res);

    // For demo, stop at last_seq so the scorecard and lastSeq always agree,
    // even if a ball is bowled while we are reading.
    const balls = await ballsOfRound(pool, MATCH_ID, game.round, { upTo: game.last_seq ?? null });
    const card = matchScorecard(balls);
    const match = { ...summary(id, game, shortScores(card)), ...card };
    if (id === MATCH_ID) match.lastSeq = game.last_seq;
    res.json({ match });
  });

  router.get('/:id/balls', async (req, res) => {
    const text = req.query.since ?? '0';
    // A repeated ?since= arrives as a list, not a string.
    const since = typeof text === 'string' && /^\d+$/.test(text) ? Number(text) : NaN;
    if (!Number.isSafeInteger(since)) {
      return res.status(400).json({ error: 'since must be a whole number, 0 or more' });
    }

    const { id } = req.params;
    const game = await findGame(id);
    if (!game) return notFound(res);

    let balls;
    if (id !== MATCH_ID) {
      balls = await ballsOfRound(pool, MATCH_ID, game.round, { since });
    } else if (since > 0) {
      // A reconnecting fan gets every ball they missed, even from older games.
      balls = await ballsAfter(pool, MATCH_ID, since);
    } else {
      // A new fan has missed nothing. Sending only the previous and current
      // game keeps the answer small: 50 clients each replaying 20 games would
      // overload a small server.
      const previous = await ballsOfRound(pool, MATCH_ID, game.round - 1);
      balls = [...previous, ...(await ballsOfRound(pool, MATCH_ID, game.round))];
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
      if (await findGame(id)) {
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
