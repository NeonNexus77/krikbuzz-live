import { useState } from 'react';
import { matchScorecard } from '../../../server/src/domain/scorecard.js';
import { api } from '../api.js';
import BallFeed from '../parts/BallFeed.jsx';
import FullScorecard from '../parts/FullScorecard.jsx';
import Highlights from '../parts/Highlights.jsx';

export default function LiveTab({ state, auth }) {
  const [full, setFull] = useState(false);
  return (
    <>
      <h2 className="hidden">Live</h2>
      <div className="row">
        <button type="button" className="plain" aria-pressed={full} onClick={() => setFull(!full)}>
          {full ? 'Back to ball by ball' : 'Full scorecard'}
        </button>
        {auth.user?.role === 'admin' && <BowlButton token={auth.token} />}
      </div>
      {full ? (
        <FullScorecard innings={matchScorecard(state.balls).innings} />
      ) : (
        <>
          <Highlights summaries={state.summaries} />
          <BallFeed balls={state.balls} />
        </>
      )}
    </>
  );
}

// Only shown to the admin. The server checks the role again.
function BowlButton({ token }) {
  const [problem, setProblem] = useState('');
  async function bowl() {
    setProblem('');
    try {
      await api('/matches/demo/simulate', { method: 'POST', token });
    } catch (err) {
      setProblem(err.message);
    }
  }
  return (
    <>
      <button type="button" className="plain" onClick={bowl}>
        Bowl next ball
      </button>
      {problem && <span role="alert">{problem}</span>}
    </>
  );
}
