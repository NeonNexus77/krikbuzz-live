import { BALLS_PER_INNINGS } from '../../../server/src/domain/rules.js';
import { matchScorecard, shortScores } from '../../../server/src/domain/scorecard.js';
import { api } from '../api.js';
import { Connection } from '../board/Scoreboard.jsx';
import { NothingSaved, StaleBanner } from '../parts/Stale.jsx';
import { Empty, ErrorBox, Loading } from '../parts/States.jsx';
import Crest from '../teams/Crest.jsx';
import { nickname } from '../teams/teamLook.js';
import { useLoad } from '../useLoad.js';

export default function MatchesScreen({ live }) {
  const { state, status, stale } = live;
  // Read again when a new game starts or the connection comes back.
  const list = useLoad(() => api('/matches'), `${state?.round} ${live.reconnects} ${Boolean(stale)}`);
  const finished = list.data?.matches.filter((m) => m.status === 'finished') ?? [];

  return (
    <>
      <h1 className="hidden" tabIndex="-1">
        Matches
      </h1>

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
      <p className="quiet simulated">These are simulated matches between invented teams.</p>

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
                  <Crest team={score.team} size={26} />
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

// The whole card is one link to the match.
function LiveCard({ state, status }) {
  const card = matchScorecard(state.balls);
  const scores = shortScores(card);
  const [first, second] = state.teams;
  const inPlay = status === 'live' && !card.result && state.balls.length > 0;
  return (
    <a href="#/match/demo" className="live-card">
      <div className="board stadium">
        <Side team={first} />
        <div className="middle">
          <b className="live-mark">{markText(status, card.result)}</b>
          {status !== 'live' && <Connection status={status} />}
        </div>
        <Side team={second} />
      </div>
      <div className="card">
        <div className="scores">
          <Score team={first} score={scores.find((s) => s.team === first)} />
          <span className="needs">{needs(card, state)}</span>
          <Score team={second} score={scores.find((s) => s.team === second)} />
        </div>
        <span className="watch">
          {inPlay ? 'Watch live' : 'Open the match'}
          <span aria-hidden="true">→</span>
        </span>
      </div>
    </a>
  );
}

// The mark says "now" only for a match being played over a live connection.
function markText(status, result) {
  if (status === 'saved') return 'Last saved match';
  return status === 'live' && !result ? 'Live now' : 'Live match';
}

// Crest and short name. The full name is read with the score below.
function Side({ team }) {
  return (
    <div className="side">
      <Crest team={team} size={70} />
      <span aria-hidden="true">{nickname(team)}</span>
    </div>
  );
}

function Score({ team, score }) {
  return (
    <span className="side-score">
      <span className="hidden">{team} </span>
      {score ? (
        <>
          <b>
            {score.runs}
            <span aria-hidden="true">/</span>
            <span className="hidden"> for </span>
            {score.wickets}
          </b>
          <small>({score.overs})</small>
        </>
      ) : (
        <small>yet to bat</small>
      )}
    </span>
  );
}

// The words between the two scores.
function needs(card, { balls, teams }) {
  if (card.result) return card.result;
  if (balls.length === 0) return 'Waiting for the first ball.';
  if (card.target === null) return 'First innings';
  const chase = card.innings[1];
  if (!chase) return `Innings break. Target ${card.target}`;
  const left = BALLS_PER_INNINGS - chase.legalBalls;
  return `${nickname(teams[1])} need ${card.runsNeeded} from ${left} ${left === 1 ? 'ball' : 'balls'}`;
}
