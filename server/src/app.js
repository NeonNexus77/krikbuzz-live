import express from 'express';
import { createAskLimiter } from './ai/askLimiter.js';
import { createAskModel, createFlashLiteLimit, createVoiceModel } from './ai/models.js';
import { createLoginLimiter } from './auth/loginLimiter.js';
import { PasswordsBusy } from './auth/passwordQueue.js';
import { createChatLimiter } from './chat/chatLimiter.js';
import { createChatRoom } from './chat/chatRoom.js';
import { createLeaderboard } from './live/leaderboardCache.js';
import { createRecentBalls } from './live/recentBalls.js';
import { createChatAI } from './moderation/gemma.js';
import { createAskRouter } from './routes/ask.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { healthRouter } from './routes/health.js';
import { createMatchesRouter } from './routes/matches.js';
import { createPredictionsRouter } from './routes/predictions.js';
import { createEngine } from './sim/engine.js';
import { securityHeaders } from './web/securityHeaders.js';
import { website } from './web/website.js';

// Builds the app but does not start listening, so tests can use it too.
// Call recent.start() before serving matches.
export function createApp({
  config,
  pool,
  loginLimiter = createLoginLimiter(),
  engine = createEngine({ pool }),
  recent = createRecentBalls({ pool, engine }),
  leaderboard = createLeaderboard({ pool, recent }),
  chat = createChatRoom({ pool }),
  chatLimiter = createChatLimiter(),
  flashLite = createFlashLiteLimit(), // index.js shares it with commentary
  askAI = createChatAI({ apiKey: config.geminiApiKey, flashLite }),
  askModel = createAskModel({ apiKey: config.geminiApiKey, flashLite }),
  voiceModel = createVoiceModel({ apiKey: config.geminiApiKey, flashLite }),
  askLimiter = createAskLimiter(),
  webDir, // the built website; the default is dist/
}) {
  const app = express();
  app.disable('x-powered-by');
  // With 0, req.ip is the real connection address and X-Forwarded-For is
  // ignored. With 3, we believe only what the 3 proxies in front of us on Render
  // added to that header, so a visitor cannot fake their address.
  app.set('trust proxy', config.trustProxy);

  app.use(securityHeaders); // first, so that error answers get them too
  app.use(express.json({ limit: '10kb' }));
  app.use('/api/health', healthRouter);
  app.use('/api/auth', createAuthRouter({ pool, jwtSecret: config.jwtSecret, loginLimiter }));

  app.use('/api/matches', createMatchesRouter({ pool, jwtSecret: config.jwtSecret, engine, recent }));
  app.use(
    '/api/matches',
    createPredictionsRouter({ pool, jwtSecret: config.jwtSecret, recent, leaderboard }),
  );

  app.use(
    '/api/matches',
    createChatRouter({ pool, jwtSecret: config.jwtSecret, recent, chat, chatLimiter, askAI }),
  );

  app.use('/api/matches', createAskRouter({ pool, recent, askModel, voiceModel, askLimiter }));

  // After the API, so that no file can ever take the place of an API answer.
  app.use(website(webDir));

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use(handleError);
  return app;
}

// Express knows this is the error handler because it has four parameters.
function handleError(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }
  // Other mistakes by the client, such as an unknown text encoding.
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'Bad request' });
  }
  // Too many signups and logins are waiting for the password worker.
  if (err instanceof PasswordsBusy) {
    res.set('Retry-After', String(err.retryAfter));
    return res.status(503).json({ error: err.message });
  }
  // Details go to our log only, never to the visitor.
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong' });
}
