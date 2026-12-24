import { api } from '../api.js';
import Plates from '../board/Plates.jsx';
import BallFeed from '../parts/BallFeed.jsx';
import FullScorecard from '../parts/FullScorecard.jsx';
import Highlights from '../parts/Highlights.jsx';
import { ErrorBox, Loading } from '../parts/States.jsx';
import { useLoad } from '../useLoad.js';
import NotFound from './NotFound.jsx';

export default function FinishedMatchScreen({ id }) {
  const loaded = useLoad(
    () =>
      Promise.all([api(`/matches/${id}`), api(`/matches/${id}/balls`)]).then(([a, b]) => ({
        match: a.match,
        balls: b.balls,
      })),
    id,
  );
  if (loaded.error?.status === 404) return <NotFound />;

  const { match, balls } = loaded.data ?? {};
  return (
    <>
      <h1 tabIndex="-1">{match ? match.teams.join(' v ') : 'Finished match'}</h1>
      <p className="quiet">A simulated match between invented teams.</p>
      {loaded.error && !loaded.data && <ErrorBox error={loaded.error} retry={loaded.retry} />}
      {!loaded.data && !loaded.error && <Loading rows={6} />}
      {match && (
        <>
          <section className="board" aria-label="Result">
            {match.scores.map((score) => (
              <p key={score.team} className="board-row">
                <span className="team">{score.team}</span>
                <span className="score">
                  <Plates value={score.runs} />
                  <span className="slash">/</span>
                  <Plates value={score.wickets} />
                  <small>({score.overs})</small>
                </span>
              </p>
            ))}
            <p className="state-line">{match.result}</p>
          </section>
          <Highlights summaries={match.summaries} />
          <h2>Scorecard</h2>
          <FullScorecard innings={match.innings} />
          <h2>Ball by ball</h2>
          <BallFeed balls={balls} />
        </>
      )}
    </>
  );
}
