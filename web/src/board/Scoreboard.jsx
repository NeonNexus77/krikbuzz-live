import { BALLS_PER_INNINGS } from '../../../server/src/domain/rules.js';
import { matchScorecard } from '../../../server/src/domain/scorecard.js';
import { atCrease } from '../live/overInfo.js';
import Plates from './Plates.jsx';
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
export default function Scoreboard({ balls, teams, status, compact }) {
  const card = matchScorecard(balls);
  const now = card.innings.at(-1);
  const last = balls.at(-1);
  // A wicket or six tints the board for a moment.
  const fresh = status !== 'saved';
  const flash = fresh && (last?.wicket ? 'wicket' : last?.batterRuns === 6 ? 'six' : '');

  return (
    <>
      <section className={compact ? 'board board-top alone' : 'board board-top'} aria-label="Score">
        {flash && <span key={last.seq} className={`flash ${flash}`} />}
        <div className="board-row">
          <p className="team">{now?.battingTeam ?? teams[0]}</p>
          <Connection status={status} />
        </div>
        <div className="board-row">
          <p className="score">
            <Plates value={now?.runs ?? 0} big />
            <span className="slash" aria-hidden="true">
              /
            </span>
            <span className="hidden"> for </span>
            <Plates value={now?.wickets ?? 0} big />
          </p>
          <dl className="figures">
            <div>
              <dt>Overs</dt>
              <dd>
                <Plates value={now?.overs ?? '0.0'} />
              </dd>
            </div>
            <div>
              <dt>Run rate</dt>
              <dd>{(now?.runRate ?? 0).toFixed(2)}</dd>
            </div>
          </dl>
        </div>
        <p className="state-line">{stateLine(card, teams)}</p>
      </section>
      <section className={compact ? 'board board-more tucked' : 'board board-more'} aria-label="At the crease">
        {now ? <Crease balls={balls} card={now} /> : <p>Waiting for the first ball.</p>}
        <ThisOver balls={balls} />
      </section>
    </>
  );
}

function stateLine(card, teams) {
  if (card.result) return card.result;
  const chase = card.innings[1];
  if (card.target === null) return `${teams[0]} v ${teams[1]}, first innings`;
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
