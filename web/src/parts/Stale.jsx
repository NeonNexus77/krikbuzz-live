import { savedTime } from '../offline/savedGame.js';

const WHY = { offline: 'Offline', server: 'Could not reach the server' };

// Says plainly that the score on screen is not live, and from when it is.
export function StaleBanner({ stale }) {
  return (
    <p role="status" className="notice stale">
      <b>
        {WHY[stale.why]}: last score from {savedTime(stale.at)}
      </b>
    </p>
  );
}

// There is no network and nothing was saved before.
export function NothingSaved({ why, retry }) {
  return (
    <div role="alert" className="notice">
      <p>
        {why === 'offline' ? 'You are offline' : 'Could not reach the server'}, and no score is saved
        on this device yet.
      </p>
      <button type="button" className="main" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
