import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createCommentator } from '../src/ai/commentator.js';
import { createCommentaryModels } from '../src/ai/models.js';
import { createApp } from '../src/app.js';
import { applySchema } from '../src/db/applySchema.js';
import { ballsAfter, ballsOfRound } from '../src/db/ballStore.js';
import { createPool } from '../src/db/pool.js';
import { createSummaryUpdates } from '../src/live/summaryUpdates.js';
import { createEngine } from '../src/sim/engine.js';
import { loadPrepared, prepareInnings } from '../src/sim/preparedInnings.js';
import { answers, commentaryAnswer, hangs, promptOf, says, startFakeGoogle, status, writesCommentary } from './fakeGoogle.js';
import { JWT_SECRET, listen, openTestDatabase } from './helpers.js';
import { startLive, until } from './liveHelpers.js';
import { scriptGame } from './scripted.js';
import { seededRandom } from './seeded.js';

const KEY = 'secret-key-789';
const HIGHLIGHT = 'Great, ';

// A model that needs no server.
const good = async (prompt) => commentaryAnswer(prompt);

describe('the commentary writer', () => {
  let pool;
  let otherPool;
  let engine;
  let fake;
  let logs;

  const rows = async (columns = 'round, innings, lines, highlights, claim_id, claimed_at, ai_tries') =>
    (await pool.query(`SELECT ${columns} FROM prepared_innings ORDER BY round, innings`)).rows;
  const writer = (options) => createCommentator({ pool, models: [good], ...options });
  const googleModels = () => createCommentaryModels({ apiKey: KEY, url: fake.url });
  const logged = () => logs.flatMap((log) => log.mock.calls.map((c) => c.arguments.join(' '))).join('\n');

  before(async () => {
    pool = await openTestDatabase();
    otherPool = createPool({ databaseUrl: process.env.TEST_DATABASE_URL, databaseSsl: false });
    fake = await startFakeGoogle();
  });
  after(async () => {
    fake?.close();
    await otherPool?.end();
    await pool?.end();
  });
  beforeEach(async () => {
    for (const table of ['matches', 'games', 'balls', 'prepared_innings']) {
      await pool.query(`DELETE FROM ${table}`);
    }
    engine = createEngine({ pool, random: seededRandom(31) });
    await engine.setUp();
    fake.requests = [];
    fake.respond = writesCommentary;
    logs = ['log', 'warn', 'error'].map((name) => mock.method(console, name, () => {}));
  });
  afterEach(() => mock.restoreAll());

  it('writes the whole innings in one request, and each ball carries its line', async () => {
    const commentator = writer({ models: googleModels() });
    await commentator.lookOnce();
    const planned = await loadPrepared(pool, 'demo', 4, 1);
    const [first] = await rows();
    assert.equal(first.lines.filter(Boolean).length, planned.length);
    assert.ok(first.highlights.every((h) => h.startsWith(HIGHLIGHT)));
    assert.equal(fake.requests.length, 1);

    for (let i = 0; i < 5; i += 1) {
      const ball = await engine.bowlNextBall();
      assert.equal(ball.commentary, first.lines[i]);
      assert.equal(ball.commentaryBy, 'ai');
    }
    assert.deepEqual(
      (await ballsOfRound(pool, 'demo', 4)).map((b) => [b.commentary, b.commentaryBy]),
      first.lines.slice(0, 5).map((line) => [line, 'ai']),
    );
    // Then the next innings, and then nothing is left to do.
    await commentator.lookOnce();
    await commentator.lookOnce();
    assert.equal(fake.requests.length, 2);
    assert.ok((await rows())[1].lines);
    // Only counts are logged: no lines, no names, no key.
    assert.match(logged(), new RegExp(`${planned.length} lines accepted, 0 rejected; 3 of 3`));
    assert.doesNotMatch(logged(), /Lovely|secret-key|Great/);
  });

  it('gives the balls of past games ready-made lines', async () => {
    const old = await ballsAfter(pool, 'demo', 0);
    assert.ok(old.length > 100);
    assert.ok(old.every((b) => b.commentary && b.commentaryBy === 'ready-made'));
  });

  it('keeps the good lines and uses ready-made ones for the rest', async () => {
    let calls = 0;
    const partly = async (prompt) => {
      if ((calls += 1) > 1) return null; // the second try fails
      const { lines } = commentaryAnswer(prompt);
      lines[0].line = 'A huge six into the crowd!';
      lines.splice(1, 1); // a missing one
      return { lines: [...lines.slice(0, 20), { i: 999, line: 'extra' }], highlights: ['only one'] };
    };
    await writer({ models: [partly] }).lookOnce();
    const balls = [];
    for (let i = 0; i < 23; i += 1) balls.push(await engine.bowlNextBall());
    assert.deepEqual(
      balls.map((b) => b.commentaryBy === 'ai'),
      balls.map((_, i) => i >= 2 && i <= 20),
    );
    assert.ok(balls.every((b) => b.commentary));
    assert.deepEqual((await rows())[0].highlights, [null, null, null]);
    assert.doesNotMatch(logged(), /crowd|Lovely/);
  });

  // The indexes of the balls a second request asks about.
  const askedAgain = (prompt) => JSON.parse(prompt.split('BALLS: ')[1]);
  const BAD_LINE = 'A huge six into the crowd!';
  // Right but for three balls: one invented, one missing, one wrong number.
  const threeBad = (prompt) => {
    const answer = commentaryAnswer(prompt);
    answer.lines[0].line = BAD_LINE;
    answer.lines[2].line = 'Lovely seventy runs!';
    answer.lines.splice(1, 1);
    return answer;
  };

  it('asks once more, only about the refused balls, and saves what gets fixed', async () => {
    const prompts = [];
    let savedBeforeSecond;
    const model = async (prompt) => {
      prompts.push(prompt);
      if (prompts.length === 1) return threeBad(prompt);
      savedBeforeSecond = (await rows())[0].lines;
      const answer = commentaryAnswer(prompt);
      answer.lines[1].line = BAD_LINE; // ball 1 stays refused
      answer.lines.push({ i: 5, line: 'Lovely, changed!' }); // was accepted: not to be changed
      return answer;
    };
    await writer({ models: [model] }).lookOnce();
    const asked = askedAgain(prompts[1]);
    assert.deepEqual(asked.map((b) => [b.i, b.refused, b.problem]), [
      [0, BAD_LINE, '"six" is not a number of runs on this ball'],
      [1, undefined, 'no line was given'],
      [2, 'Lovely seventy runs!', '"seventy" is not a number of runs on this ball'],
    ]);
    // The first answer's lines were there before the second one came.
    assert.equal(savedBeforeSecond[0], null);
    assert.ok(savedBeforeSecond[3].startsWith('Lovely'));
    const [first] = await rows();
    assert.ok(first.lines[0].startsWith('Lovely moment'));
    assert.equal(first.lines[1], null);
    assert.ok(first.lines[2].startsWith('Lovely moment'));
    assert.equal(first.lines[5], savedBeforeSecond[5]);
    assert.ok(first.highlights.every(Boolean));
    assert.match(logged(), /second try: 2 of 3 lines corrected/);
    assert.doesNotMatch(logged(), /Lovely|crowd|seventy|Velkar|secret-key/);
  });

  it('keeps the first lines when the second try gives nothing', async () => {
    const seconds = [
      answers({ lines: [] }),
      answers({ lines: [{ i: 0, line: BAD_LINE }] }),
      says('this is not JSON'),
      status(500),
      hangs,
    ];
    for (const second of seconds) {
      await pool.query('UPDATE prepared_innings SET lines = NULL, claimed_at = NULL, ai_tries = 0');
      fake.requests = [];
      fake.respond = (res, request) =>
        fake.requests.length === 1
          ? answers(threeBad(promptOf(request)))(res)
          : second(res, request);
      await writer({ models: googleModels(), timeoutMs: 300 }).lookOnce();
      assert.equal(fake.requests.length, 2, String(second));
      const [first] = await rows();
      assert.deepEqual(first.lines.slice(0, 3), [null, null, null], String(second));
      assert.ok(first.lines.slice(3).every(Boolean), String(second));
    }
  });

  it('corrects with the main model in every other innings, else the backup', async () => {
    const calls = [];
    const stub = (name, answersFirst) => async (prompt) => {
      const again = !prompt.includes('FACTS: ');
      calls.push(`${name}${again ? ' again' : ''}`);
      if (again) return null;
      return answersFirst ? threeBad(prompt) : null;
    };
    const both = writer({ models: [stub('main', true), stub('backup', true)] });
    await both.lookOnce(); // innings 1
    await engine.bowlNextBall(); // the next innings gets prepared
    await both.lookOnce(); // innings 2
    assert.deepEqual(calls, ['main', 'main again', 'main', 'backup again']);
    // When the backup had to write an innings, it also corrects it.
    calls.length = 0;
    await pool.query('UPDATE prepared_innings SET lines = NULL, claimed_at = NULL, ai_tries = 0');
    await writer({ models: [stub('main', false), stub('backup', true)] }).lookOnce();
    assert.deepEqual(calls, ['main', 'backup', 'backup again']);
  });

  it('saves nothing more once the innings was remade between the two tries', async () => {
    let calls = 0;
    const model = async (prompt) => {
      if ((calls += 1) === 1) return threeBad(prompt);
      await prepareInnings(pool, { matchId: 'demo', round: 4, innings: 1, random: seededRandom(99) });
      return commentaryAnswer(prompt);
    };
    await writer({ models: [model] }).lookOnce();
    assert.equal(calls, 2);
    assert.deepEqual([(await rows())[0].lines, (await rows())[0].highlights], [null, null]);
  });

  it('keeps the first lines through a shutdown during the second try', async () => {
    fake.respond = (res, request) =>
      fake.requests.length === 1 ? answers(threeBad(promptOf(request)))(res) : hangs();
    const commentator = writer({ models: googleModels(), lookMs: 10 });
    commentator.start();
    await until(() => fake.requests.length === 2);
    for (let i = 0; i < 5; i += 1) {
      const started = Date.now();
      const ball = await engine.bowlNextBall();
      assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
      assert.equal(ball.commentaryBy, i < 3 ? 'ready-made' : 'ai');
    }
    const started = Date.now();
    await commentator.stop();
    assert.ok(Date.now() - started < 1000);
    const [first] = await rows();
    assert.ok(first.lines.slice(3).every(Boolean));
    assert.ok(first.highlights.every(Boolean));
  });

  it('tries the backup model when the first one fails in any way', async () => {
    const failures = [
      status(500),
      status(429),
      says('this is not JSON'),
      says('{"lines":[{"i":0,"line":"Lov', 'MAX_TOKENS'), // cut off
      says('{"lines":[],"highlights":[]}'),
      says('[1,2,3]'),
      says('null'),
      hangs,
    ];
    for (const failure of failures) {
      await pool.query('UPDATE prepared_innings SET lines = NULL, claimed_at = NULL, ai_tries = 0');
      fake.requests = [];
      fake.respond = (res, request) =>
        fake.requests.length === 1 ? failure(res, request) : writesCommentary(res, request);
      await writer({ models: googleModels(), timeoutMs: 300 }).lookOnce();
      assert.equal(fake.requests.length, 2, String(failure));
      assert.ok((await rows())[0].lines.every(Boolean), String(failure));
    }
  });

  it('gives up on an innings after 2 rounds', async () => {
    fake.respond = status(500);
    const commentator = writer({ models: googleModels() });
    for (let i = 0; i < 4; i += 1) await commentator.lookOnce();
    assert.equal(fake.requests.length, 4); // 2 rounds of 2 models
    const [first] = await rows();
    assert.deepEqual([first.lines, first.ai_tries, first.claimed_at], [null, 2, null]);
    assert.equal((await engine.bowlNextBall()).commentaryBy, 'ready-made');
  });

  it('lets only one of two writers ask about an innings', async () => {
    let calls = 0;
    const slow = async (prompt) => {
      calls += 1;
      await sleep(200);
      return commentaryAnswer(prompt);
    };
    const first = writer({ models: [slow] });
    const second = createCommentator({ pool: otherPool, models: [slow] });
    await Promise.all([first.lookOnce(), second.lookOnce()]);
    assert.equal(calls, 1);
    assert.ok((await rows())[0].lines);
  });

  it('takes over a claim after 3 minutes, but not before', async () => {
    const claimed = (minutes) =>
      pool.query(
        `UPDATE prepared_innings SET claim_id = 'dead', ai_tries = 1,
           claimed_at = now() - $1 * interval '1 minute'`,
        [minutes],
      );
    await claimed(2);
    await writer().lookOnce();
    assert.equal((await rows())[0].lines, null);
    await claimed(4);
    await writer().lookOnce();
    assert.ok((await rows())[0].lines);
  });

  it('throws away an answer about an innings that was remade meanwhile', async () => {
    const remaking = async (prompt) => {
      await prepareInnings(pool, { matchId: 'demo', round: 4, innings: 1, random: seededRandom(99) });
      return commentaryAnswer(prompt);
    };
    await writer({ models: [remaking] }).lookOnce();
    const [first] = await rows();
    assert.deepEqual(
      [first.lines, first.highlights, first.claim_id, first.ai_tries],
      [null, null, null, 0],
    );
    // Remaking also removes lines that were already saved.
    await writer().lookOnce();
    assert.ok((await rows())[0].lines);
    await prepareInnings(pool, { matchId: 'demo', round: 4, innings: 1, random: seededRandom(98) });
    assert.deepEqual([(await rows())[0].lines, (await rows())[0].highlights], [null, null]);
  });

  it('does not slow the match while the AI hangs, and stops at once', async () => {
    fake.respond = hangs;
    const commentator = writer({ models: googleModels(), lookMs: 10 });
    commentator.start();
    await until(() => fake.requests.length === 1);
    for (let i = 0; i < 10; i += 1) {
      const started = Date.now();
      const ball = await engine.bowlNextBall();
      assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
      assert.equal(ball.commentaryBy, 'ready-made');
    }
    const started = Date.now();
    await commentator.stop();
    assert.ok(Date.now() - started < 1000);
    assert.equal(fake.requests.length, 1, 'no backup call during a shutdown');
    // The claim is given back, so the next server can ask at once.
    const [first] = await rows();
    assert.deepEqual([first.claimed_at, first.ai_tries], [null, 0]);
  });

  it('keeps looking after a database error, without logging more than its message', async () => {
    const query = mock.method(pool, 'query');
    query.mock.mockImplementationOnce(async () => {
      throw Object.assign(new Error('database is down'), { detail: 'upcoming balls' });
    });
    const commentator = writer({ lookMs: 10 });
    commentator.start();
    await until(async () => (await rows())[0].lines);
    await commentator.stop();
    assert.match(logged(), /database is down/);
    assert.doesNotMatch(logged(), /upcoming balls/);
  });

  it('adds the new columns to the previous tables and keeps the data', async () => {
    for (let i = 0; i < 3; i += 1) await engine.bowlNextBall();
    // The tables as they were before this part.
    await pool.query(`
      ALTER TABLE balls DROP COLUMN commentary_by;
      ALTER TABLE games DROP COLUMN summaries;
      ALTER TABLE prepared_innings DROP COLUMN lines, DROP COLUMN highlights,
        DROP COLUMN claim_id, DROP COLUMN claimed_at, DROP COLUMN ai_tries;
      UPDATE balls SET commentary = NULL;`);
    const counts = async () =>
      (await pool.query(`SELECT (SELECT count(*) FROM balls) AS balls,
        (SELECT count(*) FROM games) AS games, (SELECT count(*) FROM prepared_innings) AS prepared`)).rows[0];
    const before = await counts();
    await applySchema(pool);
    await applySchema(pool); // safe to run again
    assert.deepEqual(await counts(), before);
    const old = await ballsAfter(pool, 'demo', 0);
    assert.deepEqual([old[0].commentary, old[0].commentaryBy], [null, null]);
    await writer().lookOnce();
    assert.equal((await engine.bowlNextBall()).commentaryBy, 'ai');
  });

  it('can start beside a server that is bowling and writing, without a deadlock', async () => {
    const commentator = createCommentator({ pool: otherPool, models: [good], lookMs: 1 });
    commentator.start();
    let done = false;
    const bowling = (async () => {
      while (!done) await engine.bowlNextBall();
    })();
    for (let i = 0; i < 15; i += 1) await applySchema(pool);
    done = true;
    await bowling;
    await commentator.stop();
    assert.doesNotMatch(logged(), /deadlock|failed/);
  });
});

describe('secrets and summaries', () => {
  let ctx;
  let updates;
  let otherPool;
  let commentator;

  async function start() {
    ctx = await startLive();
    updates = createSummaryUpdates({ recent: ctx.recent, live: ctx.live });
    commentator = createCommentator({ pool: ctx.pool, models: [good] });
    mock.method(console, 'log', () => {});
  }
  afterEach(async () => {
    await updates?.settled();
    await ctx?.close();
    await otherPool?.end();
    ctx = updates = otherPool = null;
    mock.restoreAll();
  });

  const match = async (id = 'demo') => (await ctx.app.request('GET', `/api/matches/${id}`)).body.match;
  const PATHS = ['', '/demo', '/demo/balls', '/demo/balls?since=1', '/demo-1', '/demo/leaderboard', '/demo/chat'];

  it('shows no line before its ball and no highlight before its innings ends', async () => {
    await start();
    await scriptGame(ctx.pool);
    await commentator.lookOnce(); // lines for the current innings are saved
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    const late = () => ctx.watch('matchId=demo');

    for (let bowled = 0; bowled < 24; bowled += 1) {
      if (bowled % 6 === 0) {
        const texts = [];
        for (const path of PATHS) texts.push((await ctx.app.request('GET', `/api/matches${path}`)).text);
        const joined = await late();
        await sleep(50);
        for (const question of ['What is the score?', 'top scorer', 'last over']) {
          texts.push((await ctx.app.post('/api/matches/demo/ask', { question })).text);
        }
        const live = await match();
        assert.equal((JSON.stringify(live).match(/Great, /g) ?? []).length, 0);
        for (const text of texts.slice(2, 4)) {
          assert.equal((text.match(/Lovely/g) ?? []).length, bowled);
        }
        assert.equal(joined.messages.filter((m) => JSON.stringify(m).includes('Lovely')).length, bowled);
        for (const text of [...texts, ...client.messages.map((m) => JSON.stringify(m))]) {
          assert.doesNotMatch(text, /Great, |claim_id|highlights":\["Great/);
        }
      }
      await ctx.bowl(1);
      await until(() => client.balls.at(-1)?.seq === ctx.recent.lastSeq());
      if ((await match()).target !== null) break; // innings 1 has ended
    }
    await updates.settled();
    assert.equal((await match()).summaries[0].by, 'ai');
  });

  it('sends and stores a summary after each innings, also for the finished game', async () => {
    await start();
    assert.deepEqual((await match()).summaries, []);
    assert.deepEqual((await match('demo-1')).summaries, []); // a past game
    const round = await scriptGame(ctx.pool);
    await commentator.lookOnce();
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    const summaries = () => client.messages.filter((m) => m.type === 'summary');
    const bowlInnings = async (innings) => {
      let ball;
      do ball = await ctx.bowl(1);
      while (!(await ctx.pool.query('SELECT 1 FROM matches WHERE innings <> $1 OR round <> $2', [innings, round])).rowCount);
      return ball;
    };

    const last = await bowlInnings(1);
    await until(() => summaries().length === 1);
    const [first] = summaries();
    assert.deepEqual(Object.keys(first), ['type', 'round', 'innings', 'highlights', 'by']);
    assert.deepEqual([first.round, first.innings, first.by], [round, 1, 'ai']);
    assert.match(first.highlights[0], /^Great, .+ scored 18 runs for 10 wickets in 3\.5 overs\.$/);
    // It comes after the last ball of the innings.
    const sent = client.messages.indexOf(first);
    assert.ok(sent > client.messages.findIndex((m) => m.seq === last.seq));
    const { summaries: stored } = await match();
    assert.deepEqual(stored, [{ innings: 1, highlights: first.highlights, by: 'ai' }]);

    // No AI lines for innings 2: ready-made.
    await bowlInnings(2);
    await until(() => summaries().length === 2);
    assert.deepEqual([summaries()[1].innings, summaries()[1].by], [2, 'ready-made']);
    assert.match(summaries()[1].highlights[0], /scored 21 runs for 0 wickets in 1\.1 overs\./);
    const finished = await match(`demo-${round}`);
    assert.deepEqual(finished.summaries.map((s) => s.innings), [1, 2]);
    assert.deepEqual((await match()).summaries, []); // the next game
  });

  it('also sends them when another server bowls', async () => {
    await start();
    await scriptGame(ctx.pool);
    otherPool = createPool({ databaseUrl: process.env.TEST_DATABASE_URL, databaseSsl: false });
    const other = createEngine({ pool: otherPool });
    const client = await ctx.watch(`matchId=demo&since=${ctx.recent.lastSeq()}`);
    assert.deepEqual((await match()).summaries, []); // now the games table is cached
    for (let i = 0; i < 40; i += 1) await other.bowlNextBall();
    await until(() => client.messages.filter((m) => m.type === 'summary').length === 2);
    const rounds = client.messages.filter((m) => m.type === 'summary').map((m) => [m.innings, m.by]);
    assert.deepEqual(rounds, [[1, 'ready-made'], [2, 'ready-made']]);
  });

  it('makes a summary from the balls really bowled, dropping AI sentences that no longer fit', async () => {
    await start();
    await scriptGame(ctx.pool);
    await commentator.lookOnce();
    await ctx.pool.query(
      `UPDATE prepared_innings SET highlights = jsonb_set(highlights, '{0}', '"Great, Neon Otters scored 99 runs."')`,
    );
    while ((await match()).target === null) await ctx.bowl(1);
    const [summary] = (await match()).summaries;
    assert.equal(summary.by, 'mixed');
    assert.doesNotMatch(summary.highlights[0], /99|Great/);
  });

  it('works through the API with no key at all', async () => {
    const pool = await openTestDatabase();
    await createEngine({ pool }).setUp();
    const app = await listen(createApp({ config: { jwtSecret: JWT_SECRET, trustProxy: 0 }, pool }));
    const res = await app.post('/api/matches/demo/ask', { question: 'who is playing?' });
    assert.deepEqual([res.status, res.body.stat, res.body.by], [200, 'teams', 'ready-made']);
    await app.close();
    await pool.end();
  });
});
