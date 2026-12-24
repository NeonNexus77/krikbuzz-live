import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { createAskLimiter } from '../src/ai/askLimiter.js';
import { secondsToNextDay } from '../src/ai/callLimit.js';
import { createVoiceModel } from '../src/ai/models.js';
import { playersOf } from '../src/domain/askKeywords.js';
import { withHintedPlayer } from '../src/domain/heardName.js';
import { TEAMS } from '../src/domain/teams.js';
import { isGoodWav } from '../src/domain/wav.js';
import { answers, hangs, says, startFakeGoogle, status } from './fakeGoogle.js';
import { startLive } from './liveHelpers.js';

// Spoken questions. Google is always a pretend one on this computer.

// A silent recording of the given length. "changes" spoils one header value.
function wav(seconds, { rate = 16_000, channels = 1, bits = 16, kind = 1 } = {}) {
  const data = Math.round(seconds * 16_000) * 2;
  const file = Buffer.alloc(44 + data);
  file.write('RIFF', 0);
  file.writeUInt32LE(36 + data, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(kind, 20);
  file.writeUInt16LE(channels, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(bits, 34);
  file.write('data', 36);
  file.writeUInt32LE(data, 40);
  return file;
}

describe('voice: the recording check', () => {
  it('takes only 16 kHz mono 16-bit WAV of 0.3 to 10 seconds', () => {
    for (const good of [wav(0.3), wav(5), wav(10)]) assert.ok(isGoodWav(good));
    assert.equal(wav(5).length, 160_044);
    for (const bad of [
      wav(0.2), wav(10.1), wav(1, { rate: 44_100 }), wav(1, { channels: 2 }), wav(1, { bits: 8 }),
      wav(1, { kind: 3 }), Buffer.from('not a recording at all, only words in a file'),
      Buffer.alloc(0), wav(1).subarray(0, 1000), // promises more than it has
    ]) {
      assert.equal(isGoodWav(bad), false);
    }
  });
});

describe('voice: the hinted player', () => {
  const PELICANS = ['Pebble Pelicans', 'Monsoon Mantas'];
  const hint = (heard, player, teams = PELICANS) => withHintedPlayer(heard, player, teams);

  it('is used when the word looks or sounds like the name', () => {
    assert.equal(hint('how is soil doing', 'Sahil Varadkar'), 'how is Sahil Varadkar doing');
    assert.equal(hint('how is Keen doing', 'Kian Barvani'), 'how is Kian Barvani doing');
  });

  it('is ignored otherwise', () => {
    for (const [heard, player] of [
      ['how is Australia doing', 'Sahil Varadkar'],
      ['how many runs has Rohit scored', 'Harit Bromley'],
      ['how is Kane doing', 'Kian Barvani'],
      ['how is soil doing', 'none'],
      ['how is soil doing', 'Arin Velkar'], // not in this match
      ['how many runs did Sahil score', 'Kian Barvani'], // a name was heard
      ['who is batting now', 'Sahil Varadkar'],
    ]) {
      assert.equal(hint(heard, player), heard);
    }
  });

  it('never turns a real cricketer into one of ours, whatever the AI says', () => {
    const real = [
      'Virat Kohli', 'Rohit Sharma', 'MS Dhoni', 'Sachin Tendulkar', 'Jasprit Bumrah', 'Shubman Gill',
      'Ravindra Jadeja', 'Hardik Pandya', 'Rishabh Pant', 'KL Rahul', 'Ishan Kishan', 'Ravichandran Ashwin',
      'Mohammed Shami', 'Mohammed Siraj', 'Yashasvi Jaiswal', 'Suryakumar Yadav', 'Shreyas Iyer',
      'Kuldeep Yadav', 'Steve Smith', 'David Warner', 'Pat Cummins', 'Joe Root', 'Ben Stokes',
      'Kane Williamson', 'Babar Azam', 'AB de Villiers', 'Chris Gayle', 'Sanju Samson',
      'Ruturaj Gaikwad', 'Axar Patel',
    ];
    const names = real.flatMap((name) => [name, ...name.split(' ').filter((p) => p.length > 2)]);
    for (let i = 0; i < TEAMS.length; i += 2) {
      const teams = [TEAMS[i].name, TEAMS[i + 1].name];
      for (const name of names) {
        for (const player of playersOf(teams)) {
          // Some share a name with ours ("Hardik", "Yash"): that is heard as it is.
          const heard = `how many runs has ${name} scored`;
          assert.equal(hint(heard, player, teams), heard, `${name} -> ${player}`);
        }
      }
    }
  });
});

describe('voice: the address', () => {
  let ctx;
  let fake;
  let limiter;
  let time;
  let voiceModel;
  let players;
  const newModel = () => createVoiceModel({ apiKey: 'secret-key', url: fake.url, now: () => time });

  before(async () => {
    fake = await startFakeGoogle();
    ctx = await startLive({
      appOptions: {
        askModel: async () => null,
        voiceModel: Object.assign((...args) => voiceModel(...args), {
          dayUsedUp: () => voiceModel.dayUsedUp(),
        }),
        askLimiter: {
          start: (a) => limiter.start(a),
          takeAI: (a) => limiter.takeAI(a),
          takeVoice: (a) => limiter.takeVoice(a),
        },
      },
    });
    await ctx.bowl(12);
    const { match } = (await ctx.app.request('GET', '/api/matches/demo')).body;
    players = playersOf(match.teams);
  });
  after(async () => {
    await ctx?.close();
    fake.close();
  });
  beforeEach(() => {
    time = Date.parse('2026-12-01T09:00:00Z');
    limiter = createAskLimiter({ now: () => time });
    voiceModel = newModel();
    fake.requests = [];
    fake.respond = answers({ heard: 'what is the score', player: 'none' });
    mock.method(console, 'warn', () => {});
  });
  afterEach(() => mock.restoreAll());

  async function post(body = wav(1), { id = 'demo', type = 'audio/wav' } = {}) {
    const res = await fetch(`${ctx.app.baseUrl}/api/matches/${id}/ask/voice`, {
      method: 'POST',
      headers: { 'content-type': type },
      body,
    });
    return { status: res.status, retryAfter: res.headers.get('retry-after'), body: await res.json() };
  }

  it('sends the recording and the players to Google and answers what was heard', async () => {
    const res = await post();
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body), ['heard', 'answer', 'stat', 'by']);
    assert.deepEqual([res.body.heard, res.body.stat], ['what is the score', 'score']);
    const [{ body }] = fake.requests;
    const [prompt, audio] = body.contents[0].parts;
    for (const player of players) assert.ok(prompt.text.includes(player));
    assert.equal(audio.inlineData.mimeType, 'audio/wav');
    assert.equal(audio.inlineData.data, wav(1).toString('base64'));
    assert.equal(body.generationConfig.temperature, 0);
    assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
    assert.deepEqual(body.generationConfig.responseSchema.properties.player.enum, [...players, 'none']);
  });

  it('works for a finished match too', async () => {
    assert.equal((await post(wav(1), { id: 'demo-2' })).body.stat, 'score');
    assert.equal((await post(wav(1), { id: 'demo-99' })).status, 404);
  });

  it('tries once more after a 503', async () => {
    fake.respond = (res) => {
      fake.respond = answers({ heard: 'score', player: 'none' });
      status(503)(res);
    };
    assert.equal((await post()).status, 200);
    assert.equal(fake.requests.length, 2);
  });

  it('cleans what was heard and finds a player who sounds like the word', async () => {
    const player = players[0];
    const [first] = player.split(' ');
    fake.respond = answers({ heard: `  how is\n${first}\u0000 doing ${'x'.repeat(400)}`, player });
    const long = await post();
    assert.equal([...long.body.heard].length, 300);
    assert.doesNotMatch(long.body.heard, /\p{C}/u);
    fake.respond = answers({ heard: `how is ${first} doing`, player });
    const res = await post();
    assert.ok(res.body.answer.includes(player), res.body.answer);
    assert.equal(res.body.heard, `how is ${first} doing`);
  });

  it('does not answer about a player who is not in the list', async () => {
    fake.respond = answers({ heard: 'how is Kohli doing', player: 'Virat Kohli' });
    const res = await post();
    assert.equal(res.body.stat, null);
    for (const player of players) assert.ok(!res.body.answer.includes(player));
  });

  it('says that no question was heard for silence', async () => {
    fake.respond = answers({ heard: '  ', player: 'none' });
    const res = await post();
    assert.deepEqual([res.status, res.body.error], [422, 'I did not hear a question.']);
  });

  it('answers 503 when there is no text: an error, unclear JSON or no key', async () => {
    for (const respond of [status(500), says('{"heard": '), says('"words"'), answers({ player: 'none' })]) {
      fake.respond = respond;
      const res = await post();
      assert.deepEqual([res.status, res.body.code, res.retryAfter], [503, 'voice_unavailable', null]);
    }
    voiceModel = createVoiceModel({ apiKey: '', url: fake.url });
    assert.equal((await post()).body.code, 'voice_unavailable');
  });

  it('gives up after 5 seconds', async () => {
    fake.respond = hangs;
    const started = Date.now();
    assert.equal((await post()).status, 503);
    const took = Date.now() - started;
    assert.ok(took >= 4900 && took < 6000, `took ${took} ms`);
  });

  it('refuses the wrong type, a bad recording and one that is too large', async () => {
    assert.equal((await post(wav(1), { type: 'audio/webm' })).status, 415);
    assert.equal((await post('{}', { type: 'application/json' })).status, 415);
    assert.equal((await post(Buffer.from('hello'))).status, 400);
    assert.equal((await post(wav(11))).status, 400);
    assert.equal((await post(Buffer.alloc(410_000))).status, 413);
    assert.equal(fake.requests.length, 0);
  });

  it('lets a visitor ask 20 spoken questions a day, and 20 a minute with typed ones', async () => {
    for (let i = 0; i < 20; i += 1) {
      time += 7000;
      assert.equal((await post()).status, 200, `question ${i + 1}`);
    }
    time += 7000;
    const res = await post();
    assert.deepEqual([res.status, res.body.code], [429, 'voice_unavailable']);
    assert.ok(Number(res.retryAfter) > 0);
    assert.equal(fake.requests.length, 20);

    for (let i = 0; i < 20; i += 1) await ctx.app.post('/api/matches/demo/ask', { question: 'score' });
    const busy = await post();
    assert.equal(busy.status, 429);
    assert.ok(Number(busy.retryAfter) <= 60);
  });

  it('stops at 100 calls a day and then says for how long', async () => {
    let calls = 0;
    while (calls < 100) {
      time += 7000;
      limiter = createAskLimiter({ now: () => time });
      await post();
      calls += 1;
    }
    time += 7000;
    const res = await post();
    assert.equal(res.status, 503);
    assert.ok(Number(res.retryAfter) > 3600);
    assert.equal(fake.requests.length, 100);
  });

  it('never logs or saves the recording or the words', async () => {
    const logs = ['log', 'warn', 'error', 'info'].map((name) => mock.method(console, name, () => {}));
    const queries = mock.method(ctx.pool, 'query');
    for (const respond of [answers({ heard: 'my private words', player: 'none' }), says('my private words'), status(500)]) {
      fake.respond = respond;
      await post();
    }
    await post(Buffer.from('my private words'));
    await post(Buffer.alloc(410_000, 'my private words'));
    const written = logs.flatMap((log) => log.mock.calls.map((c) => c.arguments.join(' '))).join();
    assert.doesNotMatch(written, /private|UklGR|secret-key/);
    for (const call of queries.mock.calls) assert.doesNotMatch(String(call.arguments[0]), /insert|update/i);
  });

  it('counts the seconds to midnight in California', () => {
    assert.equal(secondsToNextDay(Date.parse('2026-12-01T09:00:00Z')), 23 * 3600);
  });
});
