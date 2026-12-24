import { useEffect, useRef, useState } from 'react';
import { BUCKETS, CORRECT_POINTS, nextOver, pointsFor } from '../../../server/src/domain/predictions.js';
import { matchScorecard } from '../../../server/src/domain/scorecard.js';
import { api } from '../api.js';
import { lockedOver, openOver, overName, pickState, stillOpen } from '../live/overInfo.js';
import { ErrorBox, Loading } from '../parts/States.jsx';
import { useLoad } from '../useLoad.js';

const SWITCH_PAUSE_MS = 800;

export default function PredictTab({ state, auth, refreshKey, connected }) {
  const { token } = auth;
  // Read again after a login, a scored over, a new game or a reconnection.
  const mine = useLoad(
    () => (token ? api('/matches/demo/predictions', { token }) : Promise.resolve({ predictions: [] })),
    `${token} ${state.round} ${state.settledVersion} ${refreshKey}`,
  );
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState([]); // picks made just now
  const statusLine = useRef(null);
  const focusNext = useRef(false);
  const latest = useRef(state); // for a pick that waited for the login box
  latest.current = state;

  // Only this game's picks: an old answer may still be on screen for a moment.
  const all = [...saved, ...(mine.data?.predictions ?? [])].filter((p) => p.round === state.round);
  const picks = token ? [...new Map(all.map((p) => [p.id, p])).values()].sort((a, b) => b.id - a.id) : [];
  const pickFor = (o) => o && picks.find((p) => p.innings === o.innings && p.over === o.over);

  const next = openOver(state.balls);
  const chosen = pickFor(next);
  const status = chosen
    ? `Your pick for ${overName(next)}: ${chosen.bucket}. Saved, it cannot be changed.`
    : message;
  const hurry = next?.urgent && !chosen; // nothing to hurry for once picked
  const switching = useJustSwitched(next ? `${state.round}-${next.innings}-${next.over}` : '');

  // "target" is the over written on the button that was tapped. It is what gets
  // sent, however long ago that was, or nothing is sent at all.
  async function pick(target, bucket, useToken) {
    const tooLate = `Too late: ${overName(target)} has already started, so picks for it are locked.`;
    setMessage('');
    focusNext.current = true; // the tapped button cannot keep the focus
    if (!stillOpen(latest.current, target)) return setMessage(tooLate);
    setBusy(true);
    try {
      const body = { innings: target.innings, over: target.over, bucket };
      const { prediction } = await api('/matches/demo/predictions', {
        method: 'POST',
        body,
        token: useToken,
      });
      setSaved((old) => [prediction, ...old]);
    } catch (err) {
      setMessage(err.status === 409 && err.message.includes('started') ? tooLate : err.message);
      if (err.status === 409) mine.retry();
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!focusNext.current || busy || !status) return;
    focusNext.current = false;
    statusLine.current.focus();
  }, [status, busy]);

  // A logged out fan logs in first, and the pick they tapped is then sent.
  function choose(bucket) {
    if (switching || !connected) return;
    const target = { round: state.round, innings: next.innings, over: next.over };
    if (token) pick(target, bucket, token);
    else auth.ask((fresh) => pick(target, bucket, fresh));
  }

  const locked = lockedOver(state.balls);

  return (
    <>
      <h2 className="hidden">Predict</h2>
      {next ? (
        <section className="panel open-over">
          {/* One line so that nobody takes this card for the running over. */}
          {locked?.running && (
            <p className="now">
              <LockIcon /> Over {locked.over} is being bowled now: locked.
            </p>
          )}
          <h3>Predict {overName(next)}</h3>
          <p className={hurry ? 'lock urgent' : 'lock'}>
            {hurry && <b>Hurry. </b>}
            {next.text}
          </p>
          <div className="buckets">
            {BUCKETS.map((bucket) => (
              <button
                key={bucket}
                type="button"
                className="bucket"
                aria-pressed={chosen?.bucket === bucket}
                aria-disabled={switching || !connected}
                disabled={busy || Boolean(chosen)}
                onClick={() => choose(bucket)}
              >
                {bucket}
                <small>{chosen?.bucket === bucket ? 'Your pick' : 'runs'}</small>
              </button>
            ))}
          </div>
          {!connected && <p className="quiet">Picks are paused until the connection is back.</p>}
          {!token && <p className="quiet">You will be asked to log in when you pick.</p>}
        </section>
      ) : (
        <p className="notice">
          {locked?.running
            ? 'This is the last over of the match, so there is nothing left to predict.'
            : 'The match has finished. Picks open again with the next one.'}
        </p>
      )}
      <p role="status" className="message" tabIndex="-1" ref={statusLine}>
        {keepRanges(status)}
      </p>
      <LockedOver state={state} locked={locked} mine={pickFor(locked)} />
      <p className="quiet">
        Right range: {CORRECT_POINTS} points. The range next to it:{' '}
        {pointsFor(BUCKETS[0], BUCKETS[1])} points. Otherwise 0.
      </p>

      {token && (
        <section className="panel">
          <h3>Your recent picks</h3>
          {mine.error && !mine.data && <ErrorBox error={mine.error} retry={mine.retry} />}
          {!mine.data && !mine.error && <Loading rows={2} />}
          {mine.data && picks.length === 0 && <p className="quiet">No picks in this match yet.</p>}
          <ul className="list recent">
            {picks.slice(0, 6).map((p) => (
              <RecentPick key={p.id} pick={p} balls={state.balls} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

// "1st inn · Over 5   6-10   Next". Screen readers hear the innings in full.
function RecentPick({ pick, balls }) {
  const [short, full] = pick.innings === 1 ? ['1st', 'First'] : ['2nd', 'Second'];
  return (
    <li>
      <span>
        <span aria-hidden="true">{short} inn</span>
        <span className="hidden">{full} innings</span> · Over {pick.over}
      </span>
      <span>{pick.bucket}</span>
      <b>{pickState(pick, balls)}</b>
    </li>
  );
}

// True for a moment after the open over has moved on, so that a tap meant for
// the old over, already on its way, does not count for the new one.
function useJustSwitched(over) {
  const [settled, setSettled] = useState(over);
  useEffect(() => {
    if (settled === over) return;
    const timer = setTimeout(() => setSettled(over), SWITCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [over]);
  return settled !== over;
}

// Everything about the over that can no longer be picked, in one place.
function LockedOver({ state, locked, mine }) {
  if (!locked) return null; // before the first ball there is nothing locked

  const { picks, round } = state;
  const totals =
    picks && picks.round === round && picks.innings === locked.innings && picks.over === locked.over
      ? picks.totals
      : null;
  const name = overName(locked);
  const Name = name[0].toUpperCase() + name.slice(1);
  const betweenInnings = !locked.running && nextOver(state.balls)?.innings > locked.innings;

  return (
    <section className="panel locked-over">
      {locked.running ? (
        <p>
          <span className="locked-word">
            <LockIcon /> Locked
          </span>{' '}
          {Name} is being bowled now ({matchScorecard(state.balls).innings.at(-1).overs} on the
          scoreboard).
        </p>
      ) : (
        <p>
          {betweenInnings && <b>Innings break. </b>}
          {Name} has finished: {locked.runs} {locked.runs === 1 ? 'run' : 'runs'}{' '}
          {keepRanges(`(${locked.bucket}).`)}
        </p>
      )}
      {mine && (
        <p>
          <b>Your pick: {keepRanges(mine.bucket)}</b>
          {mine.status === 'scored' && ` (${mine.points} points)`}
        </p>
      )}
      {totals && (
        <>
          <h3>What fans picked for {name}</h3>
          <ul className="totals">
            {BUCKETS.map((bucket) => (
              <li key={bucket}>
                <span className="nowrap">{bucket} runs</span>
                <span className="track" aria-hidden="true">
                  <span style={{ width: `${share(totals, bucket)}%` }} />
                </span>
                <b>
                  {totals[bucket]} {totals[bucket] === 1 ? 'fan' : 'fans'}
                </b>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// How long a bar is: the part of all fans who picked this range, in percent.
function share(totals, bucket) {
  const all = BUCKETS.reduce((sum, b) => sum + totals[b], 0);
  return all === 0 ? 0 : (totals[bucket] / all) * 100;
}

// "0-5" must not be broken at its hyphen when a line wraps.
function keepRanges(text) {
  return text.split(/(\(?\d+-\d+\)?\.?)/).map((part, i) =>
    i % 2 ? (
      <span key={i} className="nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="2.5" y="7" width="11" height="8" rx="1.5" fill="currentColor" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
