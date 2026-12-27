# Architecture

How Krikbuzz Live works, and why. To run it, see [README.md](README.md).

## The main idea

**The saved balls are the truth.** Every ball is saved in the database with a number called `seq`. It goes up by 1 and never restarts. The score is always worked out from the balls, so the score and the feed cannot disagree.

## The parts

```
        Browser (React)
          |          ^
     REST |          | WebSocket
          v          |
   One Node.js server on Render
          |          |
          v          v
      Postgres    Google AI
     (Supabase)  (Gemini, Gemma)
```

| Part | Its job |
|---|---|
| React | Shows the match |
| REST | The browser asks once and gets one answer: login, picks, chat, questions |
| WebSocket | Stays open, so the server can send each ball at once |
| Node.js server | Bowls the balls, checks the rules, sends balls to all fans |
| Postgres | Saves users, balls, predictions and chat |
| Google AI | Writes commentary, hears voice, checks chat |

## What happens in one ball

1. The server waits until 2.5 seconds after the last ball.
2. It locks the match, so nothing else can change it.
3. It takes the next ball and saves it with the next `seq`.
4. If the over ends, it also saves the prediction points.
5. It sends the ball to every fan.

Steps 2 to 4 are one **transaction**: everything is saved, or nothing is.

Code: `server/src/sim/engine.js`

## How a fan gets missed balls

1. The browser remembers the last `seq` it has, for example 57.
2. When it reconnects, it sends that number.
3. The server sends 58, 59 and so on, in order.
4. Then the fan joins the live balls. This happens in the same step as the last missed balls, so none can be lost in between.

Code: `server/src/ws/replay.js`

## How predictions stay fair

| Question | Answer |
|---|---|
| Can someone pick late? | No. A pick and a ball use the same lock, so one waits for the other. If the ball is first, the pick is refused |
| Can someone pick twice? | No. The database allows one pick per fan per over |
| Can points be lost? | No. They are saved together with the ball that ends the over |

Points: 10 for the right range, 3 for the one next to it, otherwise 0. The live leaderboard is sent to all fans after each over.

Code: `server/src/db/predictionStore.js`

## How AI is used

**AI never decides a number.** Code gets every number from the saved balls and checks what the AI wrote. If something is wrong, a sentence written by code is used.

| Job | AI model | If it fails |
|---|---|---|
| Commentary | Gemini 3.5 Flash Lite | Gemini 3.1 Flash Lite, then ready-made lines |
| Ask the match | Gemini 3.1 Flash Lite | Sentences written by code |
| Voice questions | Gemini 3.1 Flash Lite | The browser's own speech recognition |
| Chat check | Gemini Decision 2 | Gemma, then a list of bad words |

**Commentary:** the match is simulated, so the server decides an innings before it starts. The AI writes all its lines in one request. They stay secret until each ball is bowled. The match never waits for the AI.

**Ask the match:**

1. Code looks for words it knows, such as "top scorer".
2. If it finds none, the AI picks one answer type from a fixed list.
3. Code gets the numbers from the balls.
4. The AI may change the wording, and code checks it.
5. If nothing fits, the app says it cannot answer.

Code: `server/src/ai`, `server/src/moderation`

## Bonus features

**Offline**

1. On the first visit, a small script in the browser (a service worker) saves the website's own files.
2. The browser also saves the last score it saw, with the time.
3. Without internet, the page opens from the saved files and shows that score, marked as not live.
4. When the internet is back, the page connects again and the score is live.

Code: `web/swBuild.js`, `web/src/offline`

**Voice**

1. The browser records the question and sends it to the server.
2. Gemini turns it into text, using the match's player names as a hint.
3. It is then answered like a typed question, and the browser reads the answer aloud.

Code: `web/src/voice`, `server/src/ai/hearQuestion.js`

## What is saved

| Table | What is in it |
|---|---|
| `users` | Name, email, scrambled password, role |
| `matches` | Where the live match is now |
| `games` | Teams, result and highlights of each game |
| `balls` | Every ball |
| `prepared_innings` | Balls not bowled yet. These stay secret |
| `predictions` | The picks and their points |
| `chat_messages` | Messages that passed the check |

Code: `server/src/db/schema.sql`

## Safety

- Passwords are saved scrambled (hashed), so nobody can read them.
- Passwords are checked by a separate worker, so many logins do not delay the balls.
- The server checks the role in the database every time. Signup always makes a fan, never an admin.
- There are limits on wrong logins, chat messages (5 in 10 seconds) and questions.
- Secret keys are in the hosting settings, not in the code.

## Trade-offs

| I chose | Because | The cost |
|---|---|---|
| WebSocket | Each ball arrives at once | The app must handle lost connections |
| Postgres | It has locks, transactions and unique rules | A pick and a ball sometimes wait for each other for a moment |
| Working out the score from the balls | The score and the feed always agree | More work than saving one number, so recent balls are kept in memory |
| One server | Simple, and the free plan allows only one | It is the first thing to break with many fans |
| Free hosting | No cost | A small processor, so many logins at once are slow |
| Code gives the numbers, not the AI | No invented numbers | Only questions on our list can be answered |
| Writing commentary before the innings | One AI request instead of about 125 | It works only for a simulated match |

## What breaks first at 100,000 fans

The one server, because it sends every ball to every fan itself. That would be 40,000 messages a second. It stops accepting fans at 2,000 connections, so that it does not crash.

To fix it:

1. Run several servers, each with some of the fans.
2. Use Redis to pass each ball to all servers.
3. Keep the login, chat and question limits in Redis too.

This is not built. One free server is enough for this demo.
