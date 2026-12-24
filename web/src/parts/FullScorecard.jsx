import Crest from '../teams/Crest.jsx';
import { Empty } from './States.jsx';

// The batting and bowling tables of every innings so far.
export default function FullScorecard({ innings }) {
  if (innings.length === 0) return <Empty>The scorecard starts with the first ball.</Empty>;
  return innings.map((card, i) => (
    <section key={i} className="panel">
      <h3>
        <Crest team={card.battingTeam} size={22} /> {card.battingTeam} {card.runs}/{card.wickets} <small>({card.overs} overs)</small>
      </h3>
      <Table
        caption={`Batting, ${card.battingTeam}`}
        heads={['Batter', 'R', 'B', '4s', '6s']}
        rows={card.batters.map((b) => [
          <>
            {b.name}
            <small>{b.howOut}</small>
          </>,
          b.runs,
          b.balls,
          b.fours,
          b.sixes,
        ])}
      />
      <p className="quiet">
        Extras {card.extras.total} (wides {card.extras.wide}, no-balls {card.extras.noball}, byes{' '}
        {card.extras.bye}, leg byes {card.extras.legbye})
      </p>
      <Table
        caption={`Bowling, ${card.bowlingTeam}`}
        heads={['Bowler', 'O', 'R', 'W']}
        rows={card.bowlers.map((b) => [b.name, b.overs, b.runs, b.wickets])}
      />
    </section>
  ));
}

function Table({ caption, heads, rows }) {
  return (
    <table>
      <caption className="hidden">{caption}</caption>
      <thead>
        <tr>
          {heads.map((head) => (
            <th key={head} scope="col">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i}>
            {cells.map((cell, j) => (j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
