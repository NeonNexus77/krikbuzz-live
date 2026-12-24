import { BALLS_PER_INNINGS } from '../../../server/src/domain/rules.js';
import { matchScorecard } from '../../../server/src/domain/scorecard.js';
import { atCrease } from '../live/overInfo.js';
import Crest from '../teams/Crest.jsx';
import { teamLook } from '../teams/teamLook.js';
import ThisOver from './ThisOver.jsx';

const STATUS = {
  live: 'Live',
  loading: 'Connecting…',
  reconnecting: 'Reconnecting…',
  offline: 'Offline: showing the last score',
  saved: 'Not live',
};

export function Connection({ status }) {
  return <p className={`connection ${status}`}>{STATUS[status] ?? STATUS.reconnecting}</p>;
}

// The score at the top of the live match. Everything is calculated from the
// balls with the server's own code, so it can never disagree with the feed.
// "compact" leaves only the top part, to make room for the tab.
// "cheer" is a four, six or wicket that has just happened, or null.
export default function Scoreboard({ balls, teams, status, compact, cheer }) {
  const card = matchScorecard(balls);
  const now = card.innings.at(-1);
  const team = now?.battingTeam ?? teams[0];
  const { color, accent = color } = teamLook(team);

  return (
    <>
      <section
        className={compact ? 'board board-top alone' : 'board board-top'}
        style={{ '--team': accent }}
        aria-label="Score"
      >
        {/* Screen readers already hear this news, so the word is only seen. */}
        {cheer && status === 'live' && (
          <p key={cheer.seq} className={`cheer ${cheer.word.toLowerCase()}`} aria-hidden="true">
            {cheer.word}
          </p>
        )}
        <div className="board-row">
          <div className="team-name">
            <Crest team={team} size={compact ? 26 : 28} />
            <p className="team">{team}</p>
          </div>
          <Connection status={status} />
        </div>
        <div className="board-row">
          <p className="score">
            {now?.runs ?? 0}
            <span aria-hidden="true">/</span>
            <span className="hidden"> for </span>
            {now?.wickets ?? 0}
          </p>
          <dl className="figures">
            <div className="overs">
              <dt>Overs</dt>
              <dd>{now?.overs ?? '0.0'}</dd>
            </div>
            <div className="rate">
              <dt>Run rate</dt>
              <dd>{(now?.runRate ?? 0).toFixed(2)}</dd>
            </div>
          </dl>
        </div>
        <p className="state-line">{stateLine(card, teams)}</p>
      </section>
      <section className={compact ? 'board-more tucked' : 'board-more'} aria-label="At the crease">
        <div className="card">
          {now ? <Crease balls={balls} card={now} /> : <p>Waiting for the first ball.</p>}
          <ThisOver balls={balls} />
          {/* The newest line again, so it is seen without scrolling. The feed below has it for screen readers. */}
          {balls.length > 0 && (
            <p className="latest" aria-hidden="true">
              <span>{balls.at(-1).commentary}</span>
            </p>
          )}
        </div>
      </section>
    </>
  );
}

function stateLine(card, teams) {
  if (card.result) return card.result;
  const chase = card.innings[1];
  if (card.target === null) return `First innings v ${teams[1]}`;
  if (!chase) return `Innings break. Target ${card.target}`;
  const left = BALLS_PER_INNINGS - chase.legalBalls;
  return `Target ${card.target}. Needs ${card.runsNeeded} from ${left} ${left === 1 ? 'ball' : 'balls'}`;
}

function Crease({ balls, card }) {
  const { striker, nonStriker, bowler } = atCrease(balls);
  const figures = (name) => card.batters.find((b) => b.name === name) ?? { runs: 0, balls: 0 };
  const current = card.bowlers.find((b) => b.name === bowler);
  return (
    <ul className="crease">
      {[striker, nonStriker].filter(Boolean).map((name) => (
        <li key={name}>
          <span>
            {name}
            {name === striker && (
              <>
                <span aria-hidden="true"> *</span>
                <span className="hidden"> on strike</span>
              </>
            )}
          </span>
          <b>
            {figures(name).runs} <small>({figures(name).balls})</small>
          </b>
        </li>
      ))}
      <li className="bowler">
        <span>
          <small>Bowling</small> {bowler}
        </span>
        <b>
          {current.wickets}/{current.runs} <small>({current.overs})</small>
        </b>
      </li>
    </ul>
  );
}
