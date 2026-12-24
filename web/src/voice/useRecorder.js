import { useEffect, useRef, useState } from 'react';
import { createSilenceCheck } from './silence.js';
import { recordingToWav } from './wav.js';

export const canRecord = () =>
  typeof window !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia) &&
  ['MediaRecorder', 'AudioContext', 'OfflineAudioContext'].every((name) => name in window);

const CHECK_MS = 100;
const MIN_MS = 400;

// How loud the microphone is right now.
function loudness(analyser, samples) {
  analyser.getFloatTimeDomainData(samples);
  return Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
}

// Lets go of the microphone, so the phone's recording light goes out.
function release({ timer, stream }) {
  clearInterval(timer);
  stream?.getTracks().forEach((track) => track.stop());
}

// Records one question. "current" holds the recording that still counts:
// anything an older one reports late is ignored.
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const current = useRef(null);

  function finish() {
    const session = current.current;
    current.current = null;
    setRecording(false);
    if (session) release(session);
    return session;
  }

  // Throws the recording away.
  const cancel = () => finish()?.context.close();

  // "onRecorded" gets a promise of the WAV file (null if nothing was said),
  // "onError" the kind of problem, in the words of voiceText.js.
  async function start(onRecorded, onError) {
    if (current.current) return;
    // Made during the tap: iPhones allow sound only then.
    const session = { context: new AudioContext(), heard: false, tapped: false };
    current.current = session;
    setRecording(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Cancelled while the browser was asking for permission.
      if (current.current !== session) return release({ stream });
      session.stream = stream;
      await session.context.resume();

      const chunks = [];
      const recorder = new MediaRecorder(stream);
      session.recorder = recorder;
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const started = Date.now();
      recorder.onstop = () => {
        if (current.current !== session) return;
        finish();
        // Two taps in a moment leave a file that some browsers cannot even read.
        const said = (session.heard || session.tapped) && Date.now() - started >= MIN_MS;
        const blob = new Blob(chunks, { type: recorder.mimeType });
        const wav = said ? recordingToWav(session.context, blob) : Promise.resolve(null);
        onRecorded(wav.finally(() => session.context.close()));
      };
      recorder.start();

      const analyser = session.context.createAnalyser();
      session.context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const check = createSilenceCheck();
      session.timer = setInterval(() => {
        const { heard, stop } = check(loudness(analyser, samples), Date.now() - started);
        session.heard = heard;
        if (stop && recorder.state === 'recording') recorder.stop();
      }, CHECK_MS);
    } catch (err) {
      if (current.current !== session) return;
      cancel();
      const kinds = { NotAllowedError: 'not-allowed', SecurityError: 'not-allowed', NotFoundError: 'audio-capture' };
      onError(kinds[err.name] ?? 'other');
    }
  }

  // The second tap: stop, and use what was recorded.
  function stop() {
    const recorder = current.current?.recorder;
    if (!recorder) return cancel(); // still waiting for permission
    current.current.tapped = true;
    if (recorder.state === 'recording') recorder.stop();
  }

  useEffect(() => () => void cancel(), []);

  return { recording, start, stop, cancel };
}
