import { inningsIsOver } from './inningsState.js';
import { BALLS_PER_OVER, MAX_WICKETS } from './rules.js';

// Everything here is calculated from the list of balls, so the scoreboard can
// never disagree with the ball-by-ball feed.

// 87 legal balls is written "14.3": 14 overs and 3 balls.
export function oversText(legalBalls) {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

// Runs per 6 legal balls, to two decimals.
export function runRate(runs, legalBalls) {
  if (legalBalls === 0) return 0;
  return Math.round((runs / legalBalls) * BALLS_PER_OVER * 100) / 100;
}

function howOut(kind, bowler) {
  const texts = {
    bowled: `b ${bowler}`,
    caught: `caught, b ${bowler}`,
    lbw: `lbw b ${bowler}`,
    stumped: `stumped, b ${bowler}`,
    runout: 'run out',
  };
  return texts[kind];
}

// The card of one innings. "balls" must be in order and from one innings.
export function inningsScorecard(balls) {
  const batters = new Map(); // name -> figures, in order of appearance
  const bowlers = new Map();
  const extras = { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 };
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  const batter = (name) => {
    if (!batters.has(name)) {
      batters.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, howOut: 'not out' });
    }
    return batters.get(name);
  };
  const bowler = (name) => {
    if (!bowlers.has(name)) bowlers.set(name, { name, legalBalls: 0, runs: 0, wickets: 0 });
    return bowlers.get(name);
  };

  for (const ball of balls) {
    runs += ball.runs;
    if (ball.legal) legalBalls += 1;
    if (ball.extraType) {
      extras[ball.extraType] += ball.extras;
      extras.total += ball.extras;
    }

    const striker = batter(ball.batter);
    batter(ball.nonStriker);
    striker.runs += ball.batterRuns;
    if (ball.extraType !== 'wide') striker.balls += 1; // a wide is not faced
    if (ball.batterRuns === 4) striker.fours += 1;
    if (ball.batterRuns === 6) striker.sixes += 1;

    const current = bowler(ball.bowler);
    if (ball.legal) current.legalBalls += 1;
    // Byes and leg byes are not the bowler's fault.
    const bowlerExtras = ball.extraType === 'wide' || ball.extraType === 'noball' ? ball.extras : 0;
    current.runs += ball.batterRuns + bowlerExtras;

    if (ball.wicket) {
      wickets += 1;
      const out = batter(ball.wicket.playerOut);
      out.out = true;
      out.howOut = howOut(ball.wicket.kind, ball.bowler);
      if (ball.wicket.kind !== 'runout') current.wickets += 1;
    }
  }

  return {
    battingTeam: balls[0].battingTeam,
    bowlingTeam: balls[0].bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: oversText(legalBalls),
    runRate: runRate(runs, legalBalls),
    extras,
    batters: [...batters.values()],
    bowlers: [...bowlers.values()].map((b) => ({ ...b, overs: oversText(b.legalBalls) })),
  };
}

// The card of a game, from all its balls in order (finished or still going).
export function matchScorecard(balls) {
  const innings = [1, 2]
    .map((number) => balls.filter((ball) => ball.innings === number))
    .filter((list) => list.length > 0)
    .map(inningsScorecard);

  const [first, second] = innings;
  // There is a target once the first innings has ended.
  const target = first && (second || inningsIsOver(first, null)) ? first.runs + 1 : null;
  const runsNeeded = target === null ? null : Math.max(target - (second?.runs ?? 0), 0);
  const result = second && inningsIsOver(second, target) ? resultText(first, second) : null;

  return { innings, target, runsNeeded, result };
}

function resultText(first, second) {
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  if (second.runs > first.runs) {
    return `${second.battingTeam} won by ${plural(MAX_WICKETS - second.wickets, 'wicket')}`;
  }
  if (second.runs < first.runs) {
    return `${first.battingTeam} won by ${plural(first.runs - second.runs, 'run')}`;
  }
  return 'Match tied';
}

// The short score of each innings, for the match list.
export function shortScores(card) {
  return card.innings.map(({ battingTeam, runs, wickets, overs }) => ({
    team: battingTeam,
    runs,
    wickets,
    overs,
  }));
}
