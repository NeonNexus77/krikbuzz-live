import { AiMark } from './BallFeed.jsx';

// The three highlights of each innings that has ended.
// "titled" is false where a heading above already names the one innings.
export default function Highlights({ summaries, titled = true }) {
  return [...summaries]
    .sort((a, b) => a.innings - b.innings)
    .map((summary) => (
      <section key={summary.innings} className="panel">
        {titled && <h3>Innings {summary.innings} highlights</h3>}
        {summary.by !== 'ready-made' && (
          <p className="quiet">
            Written with <AiMark />
          </p>
        )}
        <ul>
          {summary.highlights.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </section>
    ));
}
