-- Safe to run again and again: it runs every time the server starts.

-- The matches section must stay first. Changing this table first makes a
-- starting server wait until the old server (still bowling during a deploy) has
-- finished its ball, instead of the two blocking each other. It is also above
-- users, because saving a prediction locks the match row and then checks the user.
CREATE TABLE IF NOT EXISTS matches (
  id        TEXT PRIMARY KEY,
  round     INTEGER NOT NULL,           -- the game being played
  innings   INTEGER NOT NULL,           -- 1 or 2
  position  INTEGER NOT NULL,           -- balls already bowled in this innings
  last_seq  INTEGER NOT NULL            -- goes up by 1 per ball, never restarts
);
ALTER TABLE matches ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Unique on the lowercase email, so A@x.com and a@x.com are the same account.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON users (lower(email));

-- Supabase also offers tables through its own public web API. Row level
-- security with no rules blocks that. Our server owns the table, so it is
-- not affected.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS games (
  match_id TEXT NOT NULL,
  round    INTEGER NOT NULL,
  team1    TEXT NOT NULL,               -- bats first
  team2    TEXT NOT NULL,
  status   TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'finished')),
  result   TEXT,
  scores   JSONB,                       -- final score of each innings
  PRIMARY KEY (match_id, round)
);
-- [{ innings, highlights, by }], added when each innings ends. Columns added
-- later use ALTER TABLE, because the live database already has the tables.
ALTER TABLE games ADD COLUMN IF NOT EXISTS summaries JSONB;
ALTER TABLE games ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS balls (
  match_id     TEXT NOT NULL,
  seq          INTEGER NOT NULL,
  round        INTEGER NOT NULL,
  innings      INTEGER NOT NULL,
  over_number  INTEGER NOT NULL,        -- "over" is a reserved word in SQL
  ball_number  INTEGER NOT NULL,
  batting_team TEXT NOT NULL,
  bowling_team TEXT NOT NULL,
  batter       TEXT NOT NULL,
  non_striker  TEXT NOT NULL,
  bowler       TEXT NOT NULL,
  batter_runs  INTEGER NOT NULL,
  extras       INTEGER NOT NULL,
  extra_type   TEXT CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye')),
  runs         INTEGER NOT NULL,
  wicket       JSONB,
  legal        BOOLEAN NOT NULL,
  commentary   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)           -- also the index for reading by seq
);
-- 'ai' or 'ready-made'. Balls saved before this column have neither.
ALTER TABLE balls ADD COLUMN IF NOT EXISTS commentary_by TEXT;
CREATE INDEX IF NOT EXISTS balls_round_idx ON balls (match_id, round, seq);
ALTER TABLE balls ENABLE ROW LEVEL SECURITY;

-- SECRET: these balls have not happened yet and fans predict them, and the AI
-- lines and highlights describe them. Nothing may send or log them; a line or a
-- highlight leaves this table only with its ball or ended innings.
-- A transaction that also uses "matches" must lock that first (see the top), and
-- the commentary writer's queries each use one table only.
CREATE TABLE IF NOT EXISTS prepared_innings (
  match_id TEXT NOT NULL,
  round    INTEGER NOT NULL,
  innings  INTEGER NOT NULL,
  balls    JSONB NOT NULL,
  PRIMARY KEY (match_id, round, innings)
);
ALTER TABLE prepared_innings ADD COLUMN IF NOT EXISTS lines JSONB;       -- AI line per ball, or null
ALTER TABLE prepared_innings ADD COLUMN IF NOT EXISTS highlights JSONB;  -- 3 AI sentences, or nulls
ALTER TABLE prepared_innings ADD COLUMN IF NOT EXISTS claim_id TEXT;     -- who is asking the AI
ALTER TABLE prepared_innings ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
ALTER TABLE prepared_innings ADD COLUMN IF NOT EXISTS ai_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE prepared_innings ENABLE ROW LEVEL SECURITY;

-- Rows are never deleted, not even with old games: the leaderboard adds up all
-- games and never resets.
CREATE TABLE IF NOT EXISTS predictions (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users (id),
  match_id    TEXT NOT NULL,
  round       INTEGER NOT NULL,
  innings     INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_number INTEGER NOT NULL,
  bucket      TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'scored', 'void')),
  points      INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, match_id, round, innings, over_number) -- one per fan per over
);
-- For scoring an over and counting its picks.
CREATE INDEX IF NOT EXISTS predictions_over_idx
  ON predictions (match_id, round, innings, over_number);
ALTER TABLE predictions ENABLE ROW LEVEL SECURITY;

-- Live chat. This section must stay last: a starting server then locks this
-- table after users, the same order in which saving a message locks them (see
-- chatStore.js), so the two cannot block each other.
CREATE TABLE IF NOT EXISTS chat_messages (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id   TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users (id),
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- For reading the newest messages and finding the old ones.
CREATE INDEX IF NOT EXISTS chat_messages_match_idx ON chat_messages (match_id, id);
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
