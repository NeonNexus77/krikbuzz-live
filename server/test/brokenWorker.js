// A pretend password worker for password.test.js: it repeats the value it was
// given, or dies when asked to.
import { parentPort } from 'node:worker_threads';

parentPort.on('message', ({ method, args }) => {
  if (method === 'die') process.exit(1); // ends this thread only
  if (method === 'crash') throw new Error('crash');
  parentPort.postMessage({ value: args[0] });
});
