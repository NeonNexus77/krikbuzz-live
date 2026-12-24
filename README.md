# Krikbuzz Live

A live cricket match centre: ball-by-ball score, AI commentary, over predictions, fan chat and "Ask the match".

**Live link:** https://krikbuzz-live-mhw9.onrender.com

The demo match is simulated and never stops: 20 overs a side, a ball every 2.5 seconds, invented teams and players.

## What it does

- **Live score.** Every ball reaches every fan over a WebSocket. After a lost connection, the page gets each missed ball, in order.
- **Predictions.** Guess the runs in the next over: `0-5`, `6-10` or `11+`. The right range gets 10 points, the one next to it 3. A live leaderboard adds up all games.
- **Chat.** 5 messages in 10 seconds. Abuse in English, Hindi or Hinglish is refused.
- **AI commentary** for the balls, and 3 highlights after each innings.
- **Ask the match.** Questions like "Who is the top scorer?" are answered from the saved balls. Anything the data cannot answer is refused.

Watching and asking need no login. Predicting and chatting do.

## How it works

```
Browser (React)  <-- WebSocket: balls, chat, results --  Node.js server  <-->  Postgres
                 --- REST: login, picks, chat, ask --->        |
                                                               v
                                                     Google Gemini and Gemma
```

One Node.js server serves the website, the API and the WebSocket, and also runs the match.

| Question | Answer |
|---|---|
| How is no ball missed? | Every ball is saved with a number (`seq`) that never restarts. The browser reconnects with the last number it has, and the server sends everything after it, then joins the fan to the live balls in the same step. |
| Can the score and the feed disagree? | No. The scorecard is always worked out from the balls, and the browser uses the server's own code for it. |
| Can someone predict late? | No. Saving a pick and bowling a ball need the same database lock. If the ball is first, the pick is refused. |
| Can someone predict twice? | No. A unique rule in the database allows one pick per fan per over. |
| Can points get lost? | No. The points are saved in the same transaction as the ball that ends the over. |
| How is the AI kept from inventing numbers? | It never supplies a fact. Code gets every number from the balls. The AI only words it, and code checks the names, numbers and events in its text. If there is any doubt, a sentence written by code is used. |
| Does the match wait for the AI? | Never. The simulator decides an innings before it starts, so its lines are written ahead and kept secret on the server until each ball is bowled. |
| What if the AI is down? | Commentary uses ready-made lines, Ask answers in plain wording, and a word list checks the chat. |

## Run it on your computer

You need Node.js 22 and Postgres.

```bash
npm install
cp .env.example .env     # then fill in DATABASE_URL and JWT_SECRET
npm run build            # builds the website
npm start                # http://localhost:3000
```

The tables and some finished matches are created on the first start. `GEMINI_API_KEY` is optional: without it, everything still works with ready-made text. All settings are explained in `.env.example`.

## Tests

```bash
npm test                                      # needs TEST_DATABASE_URL (its rows are deleted)
npm run test:live -- http://localhost:3000    # 50 fans at once, with reconnects
npm run test:ai                               # tries the real AI models (needs GEMINI_API_KEY)
```

295 tests run against a real Postgres database. They cover the API contract, cricket rules, replay after reconnecting, two actions at the same moment, and AI answers that are wrong, slow or missing.

On 24 December, 50 clients were connected to the live link for 45 seconds. All 50 got every ball, once and in order. The slowest delivery took 360 ms after the ball was saved. This was measured before the website, chat and AI features were added.

## API

| Request | Login | What it does |
|---|---|---|
| `GET /api/health` | | `{"status":"ok"}` |
| `POST /api/auth/signup`, `/api/auth/login` | | Returns `{token, user}` |
| `GET /api/matches`, `/api/matches/:id` | | Match list, one match with its scorecard |
| `GET /api/matches/:id/balls?since=<seq>` | | Every ball after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | | Missed balls, then live ones |
| `POST /api/matches/:id/predictions` | fan | `{innings, over, bucket}` |
| `GET /api/matches/:id/leaderboard` | | Points of all fans |
| `GET`, `POST /api/matches/:id/chat` | to post | Read the chat, send `{text}` |
| `POST /api/matches/:id/ask` | | `{question}` returns `{answer}` |
| `POST /api/matches/:id/simulate` | admin | Bowls the next ball now |

The live match has the id `demo`. Finished ones are `demo-1`, `demo-2` and so on; the newest 20 are kept. For `demo`, `since=0` returns the previous and the current game, and any later number returns every stored ball after it.

## Where things are

| Folder | What is in it |
|---|---|
| `server/src/sim` | Bowls the match |
| `server/src/domain` | Cricket and prediction rules, with no database or network |
| `server/src/ws`, `server/src/live` | WebSocket, replay and live messages |
| `server/src/routes`, `server/src/auth` | The API and login |
| `server/src/ai`, `server/src/moderation` | Commentary, Ask and the chat check |
| `server/src/db` | Tables and queries |
| `web/src` | The website |
| `server/test` | Tests |

## Known limits

- One server sends all live messages. For far more fans, several servers would share them through something like Redis.
- Login and chat limits are kept in memory, so a restart clears them.
- Writing AI lines ahead works only because the match is simulated. A real match would need them after each ball.
- It runs on free hosting, which can be slow or restart. Fans then reconnect and catch up.
- The AI has free daily limits. When they run out, the ready-made text takes over.

## Use of AI

I planned the app and worked out its architecture and design with Claude's help. I decided the features, hosting, match format, points and how predictions work, then tested the app and asked for changes. Claude Code wrote the code and ran the tests.

Inside the app, Gemini writes commentary and words some answers, and Gemma checks the chat. Scores, results and points never come from an AI.
