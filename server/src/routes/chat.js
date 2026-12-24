import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { cleanChatText } from '../domain/chatText.js';
import { checkMessage } from '../moderation/checkMessage.js';
import { MATCH_ID } from '../sim/engine.js';
import { findGame } from './findGame.js';

// The match chat. Only the demo match has one, and reading it needs no login.
export function createChatRouter({ pool, jwtSecret, recent, chat, chatLimiter, askAI }) {
  const router = Router();

  router.post('/:id/chat', requireAuth(pool, jwtSecret), async (req, res) => {
    const { text, error } = cleanChatText(req.body?.text);
    if (error) return res.status(400).json({ error });

    const { id } = req.params;
    if (id !== MATCH_ID) {
      if (!(await findGame(recent, id))) return notFound(res);
      return res.status(409).json({ error: 'This match has finished' });
    }

    // Counted before the abuse check, which can be slow: otherwise many
    // messages sent at once would all get through.
    const waitSeconds = chatLimiter.start(req.user.id);
    if (waitSeconds > 0) {
      res.set('Retry-After', String(waitSeconds));
      return res.status(429).json({ error: 'You are sending messages too fast. Please wait' });
    }

    const { allowed, by } = await checkMessage(text, askAI);
    // The text is never logged.
    console.log(`Chat message ${allowed ? 'allowed' : 'refused'} by ${by}`);
    if (!allowed) {
      return res.status(422).json({ error: 'Please keep the chat friendly. Message not sent' });
    }

    const message = await chat.save(req.user, text);
    res.status(201).json({ message });
    chat.announce(message);
  });

  // A finished match has no chat, so its list is empty.
  router.get('/:id/chat', async (req, res) => {
    const { id } = req.params;
    if (!(await findGame(recent, id))) return notFound(res);
    res.json({ messages: id === MATCH_ID ? await chat.newest() : [] });
  });

  return router;
}

function notFound(res) {
  res.status(404).json({ error: 'Match not found' });
}
