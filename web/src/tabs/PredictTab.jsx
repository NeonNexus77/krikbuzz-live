import { useEffect, useRef, useState } from 'react';
import { BUCKETS, CORRECT_POINTS, pointsFor } from '../../../server/src/domain/predictions.js';
import { api } from '../api.js';
import { hasStarted, lockInfo } from '../live/overInfo.js';
import { ErrorBox, Loading } from '../parts/States.jsx';
import { useLoad } from '../useLoad.js';

export default function PredictTab({ state, auth, refreshKey }) {
  const { token } = auth;
  // Read again after a login, a scored over, a new game or a reconnection.
  const mine = useLoad(
    () => (token ? api('/matches/demo/predictions', { token }) : Promise.resolve({ predictions: [] })),
    `${token} ${state.round} ${state.settledVersion} ${refreshKey}`,
  );
  // "until" is the over whose start makes a "Saved" message old news.
  const [message, setMessage] = useState({ text: '' });
  const shownText = message.until && hasStarted(state, message.until) ? '' : message.text;
  const messageLine = useRef(null);
  const focusNext = useRef(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState([]); // picks made just now

  // Only this game's picks: an old answer may still be on screen for a moment.
  const all = [...saved, ...(mine.data?.predictions ?? [])].filter((p) => p.round === state.round);
  const picks = token ? [...new Map(all.map((p) => [p.id, p])).values()].sort((a, b) => b.id - a.id) : [];

  const next = lockInfo(state.balls);
  const chosen = next && picks.find((p) => p.innings === next.innings && p.over === next.over);

  async function pick(bucket, useToken) {
    setBusy(true);
    setMessage({ text: '' });
    try {
      const body = { innings: next.innings, over: next.over, bucket };
      const { prediction } = await api('/matches/demo/predictions', {
        method: 'POST',
        body,
        token: useToken,
      });
      setSaved((old) => [prediction, ...old]);
      const until = { round: state.round, innings: next.innings, over: next.over };
      setMessage({ text: `Saved: ${bucket} runs in over ${next.over}.`, until });
    } catch (err) {
      const locked = err.status === 409 && err.message.includes('started');
      const text = locked ? `Too late: over ${next.over} has just started, so picks are locked.` : err.message;
      setMessage({ text });
      if (err.status === 409) mine.retry();
    } finally {
      // The tapped button is now disabled, so it cannot keep the focus.
      focusNext.current = true;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!focusNext.current || !shownText) return;
    focusNext.current = false;
    messageLine.current.focus();
  }, [shownText, busy]);

  // A logged out fan logs in first, and the pick they tapped is then sent.
  const choose = (bucket) => (token ? pick(bucket, token) : auth.ask((fresh) => pick(bucket, fresh)));

  return (
    <>
      <h2>Predict the next over</h2>
      {next ? (
        <section className="panel">
          <h3>
            Over {next.over}
            {next.innings === 2 ? ' of the chase' : ''}: how many runs?
          </h3>
          <p className="lock">{next.text}</p>
          <div className="buckets">
            {BUCKETS.map((bucket) => (
              <button
                key={bucket}
                type="button"
                className="bucket"
                aria-pressed={chosen?.bucket === bucket}
                disabled={busy || Boolean(chosen)}
                onClick={() => choose(bucket)}
              >
                {bucket}
                <small>{chosen?.bucket === bucket ? 'Your pick' : 'runs'}</small>
              </button>
            ))}
          </div>
          {chosen && <p>You picked {chosen.bucket} for this over. One pick per over.</p>}
          {!token && <p className="quiet">You will be asked to log in when you pick.</p>}
        </section>
      ) : (
        <p className="notice">No over is left in this match. Picks open again with the next one.</p>
      )}
      <p role="status" className="message" tabIndex="-1" ref={messageLine}>
        {shownText}
      </p>
      <p className="quiet">
        Right range: {CORRECT_POINTS} points. The range next to it:{' '}
        {pointsFor(BUCKETS[0], BUCKETS[1])} points. Otherwise 0.
      </p>

      <Others state={state} />

      {token && (
        <section className="panel">
          <h3>Your recent picks</h3>
          {mine.error && !mine.data && <ErrorBox error={mine.error} retry={mine.retry} />}
          {!mine.data && !mine.error && <Loading rows={2} />}
          {mine.data && picks.length === 0 && <p className="quiet">No picks in this match yet.</p>}
          <ul className="list">
            {picks.slice(0, 6).map((p) => (
              <li key={p.id}>
                <span>
                  Innings {p.innings}, over {p.over}: {p.bucket}
                </span>
                <b>{outcome(p)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function outcome({ status, points }) {
  if (status === 'open') return 'Waiting';
  return status === 'void' ? 'Not bowled' : `${points} points`;
}

// What everyone picked. The server sends it only once the over has started.
function Others({ state }) {
  const { picks, overResult } = state;
  const same = picks && overResult && picks.innings === overResult.innings && picks.over === overResult.over;
  return (
    <>
      {overResult && (
        <p className="notice">
          Over {overResult.over} went for {overResult.runs} {overResult.runs === 1 ? 'run' : 'runs'} (
          {overResult.bucket}).
        </p>
      )}
      {picks && (
        <section className="panel">
          <h3>
            What fans picked for over {picks.over}
            {same ? '' : ', being bowled now'}
          </h3>
          <ul className="list">
            {BUCKETS.map((bucket) => (
              <li key={bucket}>
                <span>{bucket} runs</span>
                <b>
                  {picks.totals[bucket]} {picks.totals[bucket] === 1 ? 'fan' : 'fans'}
                </b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
