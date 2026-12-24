import { useState } from 'react';
import { chip, feedItems } from '../live/overInfo.js';
import { Empty } from './States.jsx';

const STEP = 30; // hundreds of rows at once would be slow on a phone

export default function BallFeed({ balls }) {
  const [shown, setShown] = useState(STEP);
  const items = feedItems(balls);
  if (items.length === 0) return <Empty>No ball has been bowled yet.</Empty>;

  return (
    <>
      <ol className="feed">
        {items.slice(0, shown).map((item) =>
          item.type === 'over' ? (
            <li key={item.key} className="over-end">
              End of over {item.over}: {item.runs} {item.runs === 1 ? 'run' : 'runs'}. {item.score}
            </li>
          ) : (
            <Row key={item.key} ball={item.ball} />
          ),
        )}
      </ol>
      {items.length > shown && (
        <button type="button" className="plain wide" onClick={() => setShown(shown + STEP)}>
          Show more
        </button>
      )}
    </>
  );
}

function Row({ ball }) {
  const { text, kind, label } = chip(ball);
  return (
    <li>
      <span className="ball-number">
        {ball.over - 1}.{ball.ball}
      </span>
      <span className={`chip ${kind}`} role="img" aria-label={label}>
        {text}
      </span>
      <p>
        {ball.commentary}
        {ball.commentaryBy === 'ai' && <AiMark />}
      </p>
    </li>
  );
}

export function AiMark() {
  return (
    <abbr className="ai" title="Written by AI">
      AI
    </abbr>
  );
}
