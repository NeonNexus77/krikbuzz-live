import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { loadGame, storeGame } from '../offline/savedGame.js';
import {
  announcement,
  applyMessages,
  catchUpWith,
  cheerWord,
  isComplete,
  reconnectDelay,
  socketAddress,
  startState,
} from './liveState.js';

const SILENCE_MS = 10_000; // a ball comes every 2.5 s, so this means trouble
const BURST_MS = 60; // messages this close together are shown in one go
const LONG_AWAY_MS = 60_000;
const SAVE_EVERY_MS = 5_000;
const TRIES_BEFORE_BANNER = 3; // a short break needs no banner
const CHEER_MS = 1300; // how long a four, six or wicket is celebrated

// Keeps the live match up to date: first one normal request, then a WebSocket.
// status is 'loading', 'error', 'live', 'reconnecting', 'offline' or, with a
// score that is not live, 'saved'. "stale" then says why and from when.
// "cheer" is a four, six or wicket that has just happened, for a moment only.
export function useLiveMatch() {
  const [view, setView] = useState({
    state: null,
    status: 'loading',
    stale: null,
    news: '',
    cheer: null,
    reconnects: 0,
  });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const saved = loadGame();
    let state = null; // the live game only; the saved one is never added to
    let socket = null;
    let stopped = false;
    let attempt = 0;
    let opened = 0; // how many connections have worked
    let shown = false; // has a complete game been on screen?
    let failures = 0; // connections lost before that
    let lastHeard = Date.now();
    let lastSaved = 0;
    let starting = false;
    let unreachable = false; // did the first request fail?
    let queue = [];
    let flushTimer = null;
    let retryTimer = null;
    let silenceTimer = null;
    let cheerTimer = null;
    let justBowled = null; // the newest ball that arrived live, not as a replay

    const show = (changes) => !stopped && setView((old) => ({ ...old, ...changes }));
    // Before the first score there is nothing to keep on screen, so after two
    // failures say so, with a button. We keep trying by ourselves as well.
    const waitingStatus = () => {
      if (!shown && (failures >= 2 || !navigator.onLine)) return 'error';
      return navigator.onLine ? 'reconnecting' : 'offline';
    };

    // While a replay is arriving, the screen keeps what it had: the loading
    // view or saved score at first, the last score after a long absence.
    function showState(changes) {
      if (!isComplete(state)) return;
      shown = true;
      show({ state, ...changes });
      save();
    }

    function save(now = false) {
      if (!shown || !isComplete(state)) return;
      if (!now && Date.now() - lastSaved < SAVE_EVERY_MS) return;
      lastSaved = Date.now();
      storeGame(state, lastHeard);
    }

    // What to add to the view while there is no connection. Nothing is added
    // for a short break; only live data takes the banner away again.
    function notLive() {
      const unreached = unreachable || attempt >= TRIES_BEFORE_BANNER;
      const why = !navigator.onLine ? 'offline' : unreached && 'server';
      if (!why) return {};
      if (shown) return { stale: { why, at: lastHeard } };
      if (saved) return { state: saved.state, stale: { why, at: saved.savedAt } };
      return { stale: { why } };
    }

    function flush() {
      flushTimer = null;
      if (queue.length === 0) return;
      const before = state;
      state = applyMessages(state, queue);
      queue = [];
      // Nothing is news while the page is still loading.
      const news = shown && announcement(before, state);
      if (shown) cheer();
      showState({ status: 'live', stale: null, reconnects: opened - 1, ...(news && { news }) });
      if (state.gap) reconnect(0); // ask again from the last good ball
    }

    // Only a ball seen as it happens, on a page that is being looked at.
    function cheer() {
      const ball = justBowled;
      justBowled = null;
      const word = ball && cheerWord(ball);
      if (!word || document.visibilityState !== 'visible') return;
      clearTimeout(cheerTimer);
      show({ cheer: { seq: ball.seq, word } });
      cheerTimer = setTimeout(() => show({ cheer: null }), CHEER_MS);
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
      if (!shown) failures += 1;
      show({ status: waitingStatus(), ...notLive() });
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
          showState();
        } catch {
          // handled by the socket below
        }
      }
      if (stopped || socket) return;

      socket = new WebSocket(socketAddress(location, state.lastSeq));
      let heard = false;
      let caughtUp = false; // the server sends the score once the replay is over
      socket.onmessage = (event) => {
        lastHeard = Date.now();
        watchSilence();
        if (!heard) {
          heard = true;
          attempt = 0;
          opened += 1;
          // With no complete game yet, flush says "live" once there is one.
          if (shown) show({ status: 'live', stale: null, reconnects: opened - 1 });
        }
        const message = JSON.parse(event.data);
        if (message.type === 'score') caughtUp = true;
        if (message.type === 'ball' && caughtUp) justBowled = message;
        queue.push(message);
        flushTimer ??= setTimeout(flush, BURST_MS);
      };
      socket.onclose = () => reconnect();
      watchSilence();
    }

    // The first request. It is repeated by itself until it works.
    async function start() {
      if (starting || stopped) return;
      starting = true;
      try {
        const { match } = await api('/matches/demo');
        if (stopped) return;
        unreachable = false;
        state = startState(match);
        showState({ status: 'reconnecting', stale: null });
        connect();
      } catch {
        unreachable = true;
        show({ status: 'error', ...notLive() });
        clearTimeout(retryTimer);
        retryTimer = setTimeout(start, reconnectDelay(attempt++));
      } finally {
        starting = false;
      }
    }

    // The network is back, or the fan has returned to the tab: do not wait.
    function hurry() {
      if (stopped || !navigator.onLine) return;
      if (!state) return start();
      const healthy = socket?.readyState === WebSocket.OPEN && Date.now() - lastHeard < SILENCE_MS;
      if (!healthy) reconnect(0);
    }
    const wentOffline = () => {
      save(true);
      drop();
      show({ status: shown ? 'offline' : 'error', ...notLive() });
    };
    const visibilityChanged = () => (document.visibilityState === 'visible' ? hurry() : save(true));
    const leaving = () => save(true);
    addEventListener('online', hurry);
    addEventListener('offline', wentOffline);
    addEventListener('pagehide', leaving);
    document.addEventListener('visibilitychange', visibilityChanged);

    show({ status: 'loading', stale: null });
    if (!navigator.onLine) show({ status: 'error', ...notLive() });
    start();

    return () => {
      stopped = true;
      drop();
      clearTimeout(flushTimer);
      clearTimeout(cheerTimer);
      removeEventListener('online', hurry);
      removeEventListener('offline', wentOffline);
      removeEventListener('pagehide', leaving);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [tries]);

  // A score with a reason for being old must never be labelled as live.
  const status = view.state && view.stale ? 'saved' : view.status;
  return { ...view, status, retry: () => setTries((n) => n + 1) };
}
