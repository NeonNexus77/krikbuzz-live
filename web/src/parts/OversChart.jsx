import { runsPerOver } from '../live/overInfo.js';

const TALLEST = 46; // pixels of the highest bar
const ROOM_FOR = 16; // an over of up to this many runs is drawn to the same scale

// One bar for each of the 20 overs of the innings being played.
export default function OversChart({ balls }) {
  if (balls.length === 0) return null;
  const overs = runsPerOver(balls);
  const highest = Math.max(ROOM_FOR, ...overs.map((o) => o.runs));

  return (
    <section className="panel chart">
      <div className="chart-title">
        <h3>Runs in each over</h3>
        <span className="quiet">red dot = wicket</span>
      </div>
      <div className="bars" role="img" aria-label={summary(overs)}>
        {overs.map(({ over, runs, wickets, bowled, running }) => (
          <div key={over} className="over">
            {Array.from({ length: wickets }, (_, i) => (
              <i key={i} />
            ))}
            <span
              className={running ? 'bar now' : bowled ? 'bar' : 'bar to-come'}
              style={{ height: (runs / highest) * TALLEST }}
            />
          </div>
        ))}
      </div>
      <div className="axis" aria-hidden="true">
        {overs.map(({ over }) => (
          <span key={over}>{over === 1 || over % 5 === 0 ? over : ''}</span>
        ))}
      </div>
    </section>
  );
}

// What a screen reader hears instead of the bars.
function summary(overs) {
  const bowled = overs.filter((o) => o.bowled);
  const best = bowled.reduce((a, b) => (b.runs > a.runs ? b : a));
  const wickets = bowled.reduce((sum, o) => sum + o.wickets, 0);
  return (
    `Runs in each over of this innings. Overs so far: ${bowled.length}. ` +
    `Most runs: ${best.runs} in over ${best.over}. Wickets: ${wickets}.`
  );
}
