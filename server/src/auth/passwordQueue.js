// A line of password jobs for one worker thread, done one at a time in order.
import { Worker } from 'node:worker_threads';

const SCRIPT = new URL('./bcryptWorker.js', import.meta.url);
const MAX_WAITING = 200; // jobs in line, besides the one being done
const RETRY_SECONDS = 10;

// The error handler in app.js turns this into a 503.
export class PasswordsBusy extends Error {
  constructor() {
    super('Too many logins right now. Please try again shortly');
    this.retryAfter = RETRY_SECONDS;
  }
}

// "script" and "maxWaiting" can be replaced in tests.
export function createPasswordQueue({ script = SCRIPT, maxWaiting = MAX_WAITING } = {}) {
  let worker = null; // started when the first job comes
  let current = null; // the job the worker is doing
  const waiting = [];

  function startWorker() {
    // The worker needs none of the flags Node was started with, and some stop it.
    const started = new Worker(script, { execArgv: [] });
    // Only the kind of error: a job holds a password, which is never logged.
    started.on('error', (err) => console.error('Password worker failed:', err.name));
    started.on('message', ({ value, error }) => {
      const job = current;
      current = null;
      if (error) job.reject(new Error(error));
      else job.resolve(value);
      next();
    });
    // The worker died: the jobs in line fail, and the next job gets a new one.
    started.on('exit', () => {
      worker = null;
      const lost = current ? [current, ...waiting.splice(0)] : waiting.splice(0);
      current = null;
      for (const job of lost) job.reject(new Error('Password worker stopped'));
    });
    return started;
  }

  // Gives the worker its next job, if it is free.
  function next() {
    if (current) return;
    // An idle worker must not keep the server or the tests running.
    if (waiting.length === 0) return worker?.unref();
    worker ??= startWorker();
    worker.ref(); // but a job in progress must be finished
    current = waiting.shift();
    worker.postMessage(current.message);
  }

  return {
    // Runs bcrypt[method](...args) in the worker and returns the result.
    run(method, args) {
      if (waiting.length >= maxWaiting) return Promise.reject(new PasswordsBusy());
      return new Promise((resolve, reject) => {
        waiting.push({ message: { method, args }, resolve, reject });
        next();
      });
    },
  };
}
