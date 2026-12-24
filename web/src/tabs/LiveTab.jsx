import { useState } from 'react';
import { matchScorecard } from '../../../server/src/domain/scorecard.js';
import { api } from '../api.js';
import BallFeed from '../parts/BallFeed.jsx';
import FullScorecard from '../parts/FullScorecard.jsx';
import Highlights from '../parts/Highlights.jsx';
import OversChart from '../parts/OversChart.jsx';

export default function LiveTab({ state, auth, stale }) {
  const [full, setFull] = useState(false);
  return (
    <>
      <h2 className="hidden">Live</h2>
      <OversChart balls={state.balls} />
      <div className="row live-bar">
        <button type="button" className="plain" aria-pressed={full} onClick={() => setFull(!full)}>
          {full ? 'Back to ball by ball' : 'Full scorecard'}
        </button>
        {!stale && auth.user?.role === 'admin' && <BowlButton token={auth.token} />}
        {!full && <FoldedHighlights state={state} />}
      </div>
      {full ? (
        <FullScorecard innings={matchScorecard(state.balls).innings} />
      ) : (
        <BallFeed balls={state.balls} />
      )}
    </>
  );
}

// Closed while the chase is on, so that the commentary stays on the first
// screen. Open at the innings break and after the game, when it is the news.
function FoldedHighlights({ state }) {
  const { summaries, balls } = state;
  if (summaries.length === 0) return null;
  const card = matchScorecard(balls);
  const pause = Boolean(card.result) || (card.target !== null && card.innings.length === 1);
  const title = summaries.length === 1 ? `Innings ${summaries[0].innings} highlights` : 'Match highlights';
  return (
    <details className="fold" open={pause}>
      <summary>{title}</summary>
      <Highlights summaries={summaries} titled={summaries.length > 1} />
    </details>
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
