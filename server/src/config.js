import { readFileSync } from 'node:fs';

// Reads all settings in one place, so a wrong setting stops the server at
// startup with a clear message instead of failing later.
export function loadConfig(env = process.env) {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing');
  }
  // An ssl option inside the URL would silently override DATABASE_SSL
  // (for example "sslmode=no-verify" turns certificate checks off).
  if (/[?&](ssl[a-z]*|uselibpqcompat)=/i.test(env.DATABASE_URL)) {
    throw new Error('Remove ssl options from DATABASE_URL and use DATABASE_SSL instead');
  }
  if (!env.JWT_SECRET) {
    throw new Error('JWT_SECRET is missing');
  }
  if (env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters');
  }

  const ballIntervalMs = readNumber(env, 'BALL_INTERVAL_MS', 2500);
  if (ballIntervalMs === 0) {
    throw new Error('BALL_INTERVAL_MS must be more than 0');
  }

  const maxWsConnections = readNumber(env, 'MAX_WS_CONNECTIONS', 2000);

  return {
    databaseUrl: env.DATABASE_URL,
    databaseSsl: readSsl(env),
    jwtSecret: env.JWT_SECRET,
    port: readNumber(env, 'PORT', 3000),
    trustProxy: readNumber(env, 'TRUST_PROXY', 0),
    adminEmail: env.ADMIN_EMAIL || '',
    adminPassword: env.ADMIN_PASSWORD || '',
    ballIntervalMs,
    maxWsConnections,
    geminiApiKey: (env.GEMINI_API_KEY || '').trim(), // blank means no AI
  };
}

function readNumber(env, name, fallback) {
  const text = env[name];
  if (!text) return fallback;
  if (!/^\d+$/.test(text)) {
    throw new Error(`${name} must be a whole number`);
  }
  return Number(text);
}

// Returns what the "pg" library expects in its "ssl" option.
function readSsl(env) {
  const mode = env.DATABASE_SSL || 'off';
  if (mode === 'off') return false;
  if (mode !== 'on') {
    throw new Error('DATABASE_SSL must be "on" or "off"');
  }
  // The server's certificate is always checked. Supabase signs with its own
  // certificate authority, so we also need to be told which one to trust.
  const ssl = { rejectUnauthorized: true };
  if (env.DATABASE_SSL_CA_FILE) {
    ssl.ca = readFileSync(env.DATABASE_SSL_CA_FILE, 'utf8');
  }
  return ssl;
}
