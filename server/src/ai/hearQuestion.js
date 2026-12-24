import { playersOf } from '../domain/askKeywords.js';

// Turns a fan's recording into text. The match's player list is given as a
// hint, because the names are invented. The recording is untrusted: whatever is
// said in it can only ever become a question.

const TIMEOUT_MS = 5000; // both tries together
const MAX_HEARD = 300; // as long as a typed question

function hearPrompt(players) {
  return `Write down exactly what this cricket fan asks. Players in this match: ${players.join(', ')}. The fan may also name people who are NOT in this list, such as real cricketers: then write the name you really heard. Never change a different name into one from the list. "player" is the full name from the list only if the fan clearly said that name or part of it, else "none".
The audio may be in Indian English or Hinglish. Cricket words such as runs, overs, wickets and innings are common. "heard" must be empty for silence or no speech.`;
}

// Cleaned like typed text: one line, no control characters, not too long.
function clean(text) {
  const line = text.toWellFormed().replace(/[\p{C}\s]+/gu, ' ').trim();
  return [...line].slice(0, MAX_HEARD).join('').trim();
}

// Returns { heard, player }, or null if the AI gave no usable answer.
export async function hearQuestion(voiceModel, wav, teams) {
  const players = playersOf(teams);
  const schema = {
    type: 'OBJECT',
    properties: {
      heard: { type: 'STRING' },
      player: { type: 'STRING', enum: [...players, 'none'] },
    },
    required: ['heard', 'player'],
  };
  const audio = { inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } };
  const answer = await voiceModel(hearPrompt(players), schema, { timeoutMs: TIMEOUT_MS, parts: [audio] });
  if (typeof answer?.heard !== 'string') return null;
  return { heard: clean(answer.heard), player: players.includes(answer.player) ? answer.player : 'none' };
}
