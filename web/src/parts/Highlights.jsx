import { AiMark } from './BallFeed.jsx';

// The three highlights of each innings that has ended.
export default function Highlights({ summaries }) {
  return [...summaries]
    .sort((a, b) => a.innings - b.innings)
    .map((summary) => (
      <section key={summary.innings} className="panel">
        <h3>
          Innings {summary.innings} highlights
          {summary.by !== 'ready-made' && <AiMark />}
        </h3>
        <ul>
          {summary.highlights.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </section>
    ));
}
