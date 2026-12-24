import { useEffect, useState } from 'react';
import { api } from '../api.js';
import {
  announcement,
  applyMessages,
  catchUpWith,
  reconnectDelay,
  socketAddress,
  startState,
} from './liveState.js';

const SILENCE_MS = 10_000; // a ball comes every 2.5 s, so this means trouble
const BURST_MS = 60; // messages this close together are shown in one go
const LONG_AWAY_MS = 60_000;

// Keeps the live match up to date: first one normal request, then a WebSocket.
// status is 'loading', 'error', 'live', 'reconnecting' or 'offline'.
export function useLiveMatch() {
  const [view, setView] = useState({ state: null, status: 'loading', news: '', reconnects: 0 });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let state = null;
    let socket = null;
    let stopped = false;
    let attempt = 0;
    let opened = 0; // how many connections have worked
    let lastHeard = Date.now();
    let queue = [];
    let flushTimer = null;
    let retryTimer = null;
    let silenceTimer = null;

    const show = (changes) => !stopped && setView((old) => ({ ...old, ...changes }));
    const waitingStatus = () => (navigator.onLine ? 'reconnecting' : 'offline');

    function flush() {
      flushTimer = null;
      if (queue.length === 0) return;
      const before = state;
      state = applyMessages(state, queue);
      queue = [];
      const news = announcement(before, state);
      show(news ? { state, news } : { state });
      if (state.gap) reconnect(0); // ask again from the last good ball
    }

    // Leaves the current socket. Its handlers are removed first, because a
    // socket without a network can take a long time to report that it closed.
    function drop() {
      clearTimeout(silenceTimer);
      clearTimeout(retryTimer);
      if (!socket) return;
      socket.onmessage = socket.onclose = null;
      socket.close();
      socket = null;
    }

    function reconnect(delay = reconnectDelay(attempt++)) {
      drop();
      show({ status: waitingStatus() });
      retryTimer = setTimeout(connect, delay);
    }

    function watchSilence() {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => reconnect(), SILENCE_MS);
    }

    async function connect() {
      drop();
      // Highlights have no replay. This also finds out if a new game began
      // long ago. If it fails, the socket will fail too and we try again.
      if (opened > 0 || attempt > 0) {
        try {
          const { match } = await api('/matches/demo');
          const jump = Date.now() - lastHeard > LONG_AWAY_MS || state.gap;
          flush();
          if (jump || match.round === state.round) state = catchUpWith(state, match);
          show({ state });
        } catch {
          // handled by the socket below
        }
      }
      if (stopped || socket) return;

      socket = new WebSocket(socketAddress(location, state.lastSeq));
      let heard = false;
      socket.onmessage = (event) => {
        lastHeard = Date.now();
        watchSilence();
        if (!heard) {
          heard = true;
          attempt = 0;
          opened += 1;
          show({ status: 'live', reconnects: opened - 1 });
        }
        queue.push(JSON.parse(event.data));
        flushTimer ??= setTimeout(flush, BURST_MS);
      };
      socket.onclose = () => reconnect();
      watchSilence();
    }

    // The network is back, or the fan has returned to the tab: do not wait.
    function hurry() {
      if (stopped || !state || !navigator.onLine) return;
      const healthy = socket?.readyState === WebSocket.OPEN && Date.now() - lastHeard < SILENCE_MS;
      if (!healthy) reconnect(0);
    }
    const wentOffline = () => {
      drop();
      show({ status: 'offline' });
    };
    const becameVisible = () => document.visibilityState === 'visible' && hurry();
    addEventListener('online', hurry);
    addEventListener('offline', wentOffline);
    document.addEventListener('visibilitychange', becameVisible);

    show({ status: 'loading' });
    api('/matches/demo')
      .then(({ match }) => {
        if (stopped) return;
        state = startState(match);
        show({ state, status: 'reconnecting' });
        connect();
      })
      .catch(() => show({ status: 'error' }));

    return () => {
      stopped = true;
      drop();
      clearTimeout(flushTimer);
      removeEventListener('online', hurry);
      removeEventListener('offline', wentOffline);
      document.removeEventListener('visibilitychange', becameVisible);
    };
  }, [tries]);

  return { ...view, retry: () => setTries((n) => n + 1) };
}
