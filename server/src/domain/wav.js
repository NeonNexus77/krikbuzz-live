// Checks the recording a fan sent, before any of it goes to Google. Only what
// our website makes is accepted: WAV, 16 kHz, one channel, 16 bits.

const RATE = 16_000;
const BYTES_PER_SECOND = RATE * 2;
const MIN_SECONDS = 0.3;
const MAX_SECONDS = 10;

export function isGoodWav(file) {
  const text = (at) => file.toString('latin1', at, at + 4);
  if (file.length < 44 || text(0) !== 'RIFF' || text(8) !== 'WAVE') return false;

  // A WAV is a row of chunks: a 4-letter name, a length, then that many bytes.
  let format = false;
  let seconds = 0;
  for (let at = 12; at + 8 <= file.length; ) {
    const size = file.readUInt32LE(at + 4);
    const start = at + 8;
    if (start + size > file.length) return false; // promises more than it has
    if (text(at) === 'fmt ' && size >= 16) {
      format =
        file.readUInt16LE(start) === 1 && // plain samples, not compressed
        file.readUInt16LE(start + 2) === 1 &&
        file.readUInt32LE(start + 4) === RATE &&
        file.readUInt16LE(start + 14) === 16;
    } else if (text(at) === 'data') {
      seconds = size / BYTES_PER_SECOND;
    }
    at = start + size + (size % 2); // chunks start on even positions
  }
  return format && seconds >= MIN_SECONDS && seconds <= MAX_SECONDS;
}
