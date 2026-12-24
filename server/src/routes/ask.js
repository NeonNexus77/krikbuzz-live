import express, { Router } from 'express';
import { answerQuestion } from '../ai/answerQuestion.js';
import { secondsToNextDay } from '../ai/callLimit.js';
import { hearQuestion } from '../ai/hearQuestion.js';
import { ballsOfRound } from '../db/ballStore.js';
import { withHintedPlayer } from '../domain/heardName.js';
import { isGoodWav } from '../domain/wav.js';
import { MATCH_ID } from '../sim/engine.js';
import { findGame } from './findGame.js';

const MAX_QUESTION = 300;
const MAX_RECORDING = '400kb'; // 10 seconds is about 313 KB

// "Ask the match". No login. It reads only balls already bowled. The question,
// typed or spoken, and the recording are never logged or saved.
export function createAskRouter({ pool, recent, askModel, voiceModel, askLimiter }) {
  const router = Router();

  // Too many questions in a minute? Then answer 429 and return true.
  function tooMany(req, res) {
    const waitSeconds = askLimiter.start(req.ip);
    if (waitSeconds === 0) return false;
    res.set('Retry-After', String(waitSeconds));
    res.status(429).json({ error: 'Too many questions. Please wait a little' });
    return true;
  }

  // The same answering for typed and spoken questions.
  async function answer(req, game, question) {
    const balls =
      req.params.id === MATCH_ID
        ? recent.ballsOfRound(game.round)
        : await ballsOfRound(pool, MATCH_ID, game.round);
    return answerQuestion({
      question,
      balls,
      teams: [game.team1, game.team2],
      askModel,
      mayUseAI: () => askLimiter.takeAI(req.ip),
    });
  }

  router.post('/:id/ask', async (req, res) => {
    const question = req.body?.question;
    if (typeof question !== 'string' || question.trim() === '') {
      return res.status(400).json({ error: 'question is required' });
    }
    if ([...question].length > MAX_QUESTION) {
      return res.status(400).json({ error: `A question can have at most ${MAX_QUESTION} characters` });
    }

    const game = await findGame(recent, req.params.id);
    if (!game) return res.status(404).json({ error: 'Match not found' });
    if (tooMany(req, res)) return;

    res.json(await answer(req, game, question.trim()));
  });

  // The text could not be had: the website then uses the browser's own speech
  // recognition. "Retry-After" says for how long.
  function unavailable(res, status, seconds) {
    if (seconds) res.set('Retry-After', String(seconds));
    res.status(status).json({ error: 'Voice is not available just now', code: 'voice_unavailable' });
  }

  // The limit is checked first, so a flood is turned away before it is read.
  const limit = (req, res, next) => {
    if (!tooMany(req, res)) next();
  };
  const readRecording = express.raw({ type: 'audio/wav', limit: MAX_RECORDING });

  router.post('/:id/ask/voice', limit, readRecording, async (req, res) => {
    // Without the right content type the body was not read at all.
    if (!Buffer.isBuffer(req.body)) return res.status(415).json({ error: 'Send a WAV recording' });
    if (!isGoodWav(req.body)) {
      return res.status(400).json({ error: 'The recording must be 16 kHz mono WAV, 0.3 to 10 seconds' });
    }
    const game = await findGame(recent, req.params.id);
    if (!game) return res.status(404).json({ error: 'Match not found' });
    if (!askLimiter.takeVoice(req.ip)) return unavailable(res, 429, secondsToNextDay(Date.now()));

    const teams = [game.team1, game.team2];
    const result = await hearQuestion(voiceModel, req.body, teams);
    if (!result) {
      return unavailable(res, 503, voiceModel.dayUsedUp?.() ? secondsToNextDay(Date.now()) : 0);
    }
    if (!result.heard) return res.status(422).json({ error: 'I did not hear a question.' });

    const question = withHintedPlayer(result.heard, result.player, teams);
    res.json({ heard: result.heard, ...(await answer(req, game, question)) });
  });

  return router;
}
