// Runs in its own thread, so that slow password work never holds up the balls.
// It gets one job at a time, so plain (sync) bcrypt is fine here.
import { parentPort } from 'node:worker_threads';
import bcrypt from 'bcryptjs';

parentPort.on('message', ({ method, args }) => {
  try {
    parentPort.postMessage({ value: bcrypt[method](...args) });
  } catch (err) {
    parentPort.postMessage({ error: err.message });
  }
});
