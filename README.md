# Krikbuzz Live

A live cricket match centre. Fans see every ball, predict the next over, chat, and ask questions about the match.

**Live link:** https://krikbuzz-live-mhw9.onrender.com

The match is simulated and never stops: 20 overs a side, one ball every 2.5 seconds, with invented teams and players.

## What it does

- **Live score:** runs, wickets, overs, run rate and a full scorecard. Every ball reaches every fan, and a fan who loses internet gets the missed balls in order.
- **Accounts:** sign up and log in. There are two roles, fan and admin, and the server checks them.
- **Predictions:** guess the runs in the next over: `0-5`, `6-10` or `11+`. Picks lock when the over starts. The right range gets 10 points, and the one next to it gets 3. A live leaderboard adds up all games.
- **Chat:** live, with at most 5 messages in 10 seconds. An AI check refuses abuse, also in Hindi and Hinglish.
- **AI commentary:** a line for each ball, and 3 highlights after each innings.
- **Ask the match:** answers questions such as "Who is the top scorer?" from the saved balls. If the data has no answer, it says so.
- **Voice:** ask by speaking, and hear the answer.
- **Offline:** without internet, the page still opens and shows the last score, marked as not live.
- **Easy to use:** made for phones first, with loading, empty and error messages, dark mode, and basic support for keyboards and screen readers.

Watching and asking need no login. Predicting and chatting do.

## Test logins

| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.example` | `Cricket-demo-2026` |
| Admin | Not public, because an admin can change the live match. Given with the submission | |

You can also sign up with any email, and no mail is sent. The admin sees a "Bowl next ball" button on the live match.

## Feature status

| Feature | Status |
|---|---|
| Sign up, log in, fan and admin roles | Done |
| Live score, scorecard and ball-by-ball feed | Done |
| Live updates, and missed balls after reconnecting | Done |
| Predictions, points and leaderboard | Done |
| Chat with a message limit and AI check | Done |
| AI commentary for every ball | Done, with a ready-made line if the AI fails |
| Ask the match | Done |
| Phone design, loading, empty and error messages | Done |
| Good to have: 3 highlights after an innings | Done |
| Bonus: ask by voice | Done |
| Bonus: last score works offline | Done |
| Good to have: 2 servers with Redis | Not built. The plan is in [ARCHITECTURE.md](ARCHITECTURE.md) |
| Bonus: push notifications for wickets | Not built |

## How it works

```
Browser (React)  <-->  Node.js server  <-->  Postgres
                             |
                             v
                   Google AI (Gemini, Gemma)
```

- **Every ball is saved** with a number that never restarts. The score is worked out from the balls.
- **Late picks are refused** by the server, and each fan gets one pick per over.
- **AI never decides a number.** Code gets the numbers from the balls and checks what the AI wrote.
- **The match never waits for the AI.** If the AI fails, ready-made text is used.

More details: [ARCHITECTURE.md](ARCHITECTURE.md)

## Run it on your computer

You need Node.js 22 and Postgres.

```bash
npm install
cp .env.example .env     # then fill in DATABASE_URL and JWT_SECRET
npm run build            # builds the website
npm start                # http://localhost:3000
```

The tables are created on the first start. `GEMINI_API_KEY` is optional: without it, ready-made text is used. All settings are explained in `.env.example`.

## Tests

```bash
npm test                                      # needs TEST_DATABASE_URL (its rows are deleted)
npm run test:live -- http://localhost:3000    # 50 fans at once
npm run test:ai                               # tries the real AI (needs GEMINI_API_KEY)
```

There are 392 tests, and GitHub runs them on every push.

Tested on the live link on 24 December with 50 fans. In both tests, every fan got every ball in order, also the 10 who lost their connection:

| Test | Usual delay | Slowest ball |
|---|---|---|
| 50 fans watching | 0.14 seconds | 0.73 seconds |
| 50 fans watching, and 50 logins at the same moment | 0.21 seconds | 1.03 seconds |

## API

| Request | Login | What it does |
|---|---|---|
| `GET /api/health` | | Says `{"status":"ok"}` |
| `POST /api/auth/signup` | | Creates an account and gives `{token, user}` |
| `POST /api/auth/login` | | Logs in and gives `{token, user}` |
| `GET /api/matches` | | All matches |
| `GET /api/matches/:id` | | One match with its scorecard |
| `GET /api/matches/:id/balls?since=<seq>` | | Every ball after that number |
| `WS /ws?matchId=<id>&since=<seq>` | | Missed balls, then live ones |
| `POST /api/matches/:id/predictions` | fan | Saves a pick: `{innings, over, bucket}` |
| `GET /api/matches/:id/leaderboard` | | Points of all fans |
| `GET /api/matches/:id/chat` | | Reads the chat |
| `POST /api/matches/:id/chat` | fan | Sends a message: `{text}` |
| `POST /api/matches/:id/ask` | | Asks a question: `{question}`, and gives `{answer}` |
| `POST /api/matches/:id/simulate` | admin | Bowls the next ball now |

The live match has the id `demo`. Finished ones are `demo-1`, `demo-2` and so on, and the newest 20 are kept. For `demo`, `since=0` gives the previous and the current game.

## Where things are

| Folder | What is in it |
|---|---|
| `server/src/sim` | Bowls the match |
| `server/src/domain` | Cricket and prediction rules |
| `server/src/ws`, `server/src/live` | Live messages and missed balls |
| `server/src/routes`, `server/src/auth` | The API and login |
| `server/src/ai`, `server/src/moderation` | AI and the chat check |
| `server/src/db` | The database |
| `web/src` | The website |
| `server/test` | Tests |

## Known limits

- One server sends all the balls. Far more fans would need several servers and something like Redis.
- It runs on free hosting, so many logins at once are slow (up to 29 seconds in my test).
- The AI has free daily limits. After that, ready-made text is used.
- Voice sends the recording to Google and can mishear a name, so the page shows what it heard.
- Commentary is written before each innings. This works only because the match is simulated.

## AI usage log

I planned the app and worked out its design with Claude's help. I decided the features, hosting, match format and points, then tested the app and asked for changes. Claude Code wrote the code and ran the tests.

| Date | What Claude Code did | What I decided or found |
|---|---|---|
| 23 Dec | Wrote login, the match simulator and live updates | React, Node.js and Postgres, free hosting, 20 overs a side, invented teams |
| 24 Dec | Wrote predictions, chat, commentary, Ask and the website | Anyone can watch without login, and other fans' picks stay hidden until the over starts |
| 24 Dec | Made the page clearer | I found it confusing which over a pick was for |
| 24 Dec | Added voice and offline | The browser heard few player names correctly on my phone, so I chose Gemini for voice |
| 24 Dec | Researched and built the new look | I chose the night stadium design |
| 24 Dec | Tested the live site and fixed what broke | I approved separate password checks, after 50 logins delayed the balls, and a new AI model for chat, after abuse got through |
| 27 Dec | Wrote the drafts of the README and ARCHITECTURE.md | I asked for simpler words and checked that nothing was missing |

**AI inside the app**

| Job | Model |
|---|---|
| Commentary and highlights | Gemini 3.5 Flash Lite |
| Understanding questions, wording answers, hearing voice | Gemini 3.1 Flash Lite |
| Chat check | Gemini Decision 2, with Gemma 4 as its backup |

Scores, results and points never come from an AI.
