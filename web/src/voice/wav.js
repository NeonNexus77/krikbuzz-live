// Turns a recording into the file the server takes: WAV, 16 kHz, one channel,
// 16 bits. Browsers record in different formats, but all can decode their own.

export const RATE = 16_000;
const MAX_SECONDS = 10;
const MIN_SECONDS = 0.3;

// "samples" are numbers from -1 to 1.
export function wavFile(samples) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, word) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); // length of this part
  view.setUint16(20, 1, true); // plain samples
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true); // bytes a second
  view.setUint16(32, 2, true); // bytes a sample
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
  });
  return view.buffer;
}

// Returns the WAV file, or null if the recording is too short to hold a word.
export async function recordingToWav(context, recording) {
  const audio = await context.decodeAudioData(await recording.arrayBuffer());
  if (audio.duration < MIN_SECONDS) return null;
  // An "offline" context only calculates: it changes the rate and mixes to mono.
  const length = Math.floor(Math.min(audio.duration, MAX_SECONDS) * RATE);
  const offline = new OfflineAudioContext(1, length, RATE);
  const source = offline.createBufferSource();
  source.buffer = audio;
  source.connect(offline.destination);
  source.start();
  return wavFile((await offline.startRendering()).getChannelData(0));
}
