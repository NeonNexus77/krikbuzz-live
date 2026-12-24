import { matchScorecard, shortScores } from '../../../server/src/domain/scorecard.js';
import { api } from '../api.js';
import { Connection } from '../board/Scoreboard.jsx';
import Plates from '../board/Plates.jsx';
import { NothingSaved, StaleBanner } from '../parts/Stale.jsx';
import { Empty, ErrorBox, Loading } from '../parts/States.jsx';
import { useLoad } from '../useLoad.js';

export default function MatchesScreen({ live }) {
  const { state, status, stale } = live;
  // Read again when a new game starts or the connection comes back.
  const list = useLoad(() => api('/matches'), `${state?.round} ${live.reconnects} ${Boolean(stale)}`);
  const finished = list.data?.matches.filter((m) => m.status === 'finished') ?? [];

  return (
    <>
      <h1 tabIndex="-1">Matches</h1>
      <p className="quiet">These are simulated matches between invented teams.</p>

      {state && stale && <StaleBanner stale={stale} />}
      {state ? (
        <LiveCard state={state} status={status} />
      ) : status === 'error' && stale ? (
        <NothingSaved why={stale.why} retry={live.retry} />
      ) : status === 'error' ? (
        <ErrorBox retry={live.retry} />
      ) : (
        <Loading rows={3} />
      )}

      <h2>Finished matches</h2>
      {!list.data && stale && <p className="notice">Finished matches need the internet.</p>}
      {list.error && !list.data && !stale && <ErrorBox error={list.error} retry={list.retry} />}
      {!list.data && !list.error && !stale && <Loading rows={3} />}
      {list.data && finished.length === 0 && <Empty>No match has finished yet.</Empty>}
      <ul className="matches">
        {finished.map((match) => (
          <li key={match.id}>
            <a href={`#/match/${match.id}`} className="panel">
              {match.scores.map((score) => (
                <span key={score.team} className="line">
                  <span>{score.team}</span>
                  <b>
                    {score.runs}/{score.wickets} <small>({score.overs})</small>
                  </b>
                </span>
              ))}
              <span className="result">{match.result}</span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

function LiveCard({ state, status }) {
  const card = matchScorecard(state.balls);
  const scores = shortScores(card);
  return (
    <a href="#/match/demo" className="board live-card">
      <span className="board-row">
        <b className="live-mark">{status === 'saved' ? 'Last saved match' : 'Live match'}</b>
        <Connection status={status} />
      </span>
      {state.teams.map((team) => {
        const score = scores.find((s) => s.team === team);
        return (
          <span key={team} className="board-row">
            <span className="team">{team}</span>
            {score ? (
              <span className="score">
                <Plates value={score.runs} />
                <span className="slash">/</span>
                <Plates value={score.wickets} />
                <small>({score.overs})</small>
              </span>
            ) : (
              <small>yet to bat</small>
            )}
          </span>
        );
      })}
      <span className="state-line">{card.result ?? 'Open the match'}</span>
    </a>
  );
}
