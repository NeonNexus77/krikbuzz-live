-- Safe to run again and again: it runs every time the server starts.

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
