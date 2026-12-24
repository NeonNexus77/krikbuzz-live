import { BALLS_PER_OVER } from '../../../server/src/domain/rules.js';
import { chip, thisOver } from '../live/overInfo.js';

// Round chips that fill up as the balls of the over arrive.
export default function ThisOver({ balls }) {
  const over = thisOver(balls);
  const toCome = Math.max(BALLS_PER_OVER - over.filter((b) => b.legal).length, 0);
  return (
    <div className="this-over">
      <span>{over.length ? `Over ${over[0].over}` : 'Over 1'}</span>
      <ol aria-label="Balls of this over">
        {over.map((ball) => {
          const { text, kind, label } = chip(ball);
          return (
            <li key={ball.seq}>
              <span className={`chip ${kind}`} role="img" aria-label={label}>
                {text}
              </span>
            </li>
          );
        })}
        {Array.from({ length: toCome }, (_, i) => (
          <li key={`empty-${i}`} className="chip empty" aria-hidden="true" />
        ))}
      </ol>
    </div>
  );
}
