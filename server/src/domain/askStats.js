import { applyBall, startInnings } from './inningsState.js';
import { BALLS_PER_INNINGS, BALLS_PER_OVER } from './rules.js';
import { oversText, runRate } from './scorecard.js';
import { findTeam } from './teams.js';

// The questions "Ask the match" can answer. Each stat turns the balls of one game
// into a sentence; every number and name in it comes from those balls.
// "match" is { balls, card, teams }, with card = matchScorecard(balls).
// "params" may name a player, a team, an over and an innings, and "last" (a
// number of overs).

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const list = (items) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
const sum = (items) => items.reduce((total, item) => total + item, 0);

const NOTHING = 'No ball has been bowled in this match yet.';
const ORDER = ['first', 'second']; // the words for innings 1 and 2
const DEFAULT_LAST_OVERS = 5;

// The innings cards a question is about: all of them, or those of one innings or
// team. "side" says whether the team is wanted as batters or as bowlers.
function cards(match, { innings, team }, side = 'battingTeam') {
  return match.card.innings
    .map((card, i) => ({ ...card, number: i + 1 }))
    .filter((card) => (!innings || card.number === innings) && (!team || card[side] === team));
}

const notStarted = () => 'That innings has not started yet.';

// Where the match stands.
function state(match) {
  const { card, teams } = match;
  const now = card.innings.at(-1);
  const finished = card.result !== null;
  const inBreak = !finished && card.innings.length === 1 && card.target !== null;
  const chasers = card.innings[1]?.battingTeam ?? teams.find((t) => t !== now?.battingTeam);
  const ballsLeft = BALLS_PER_INNINGS - (card.innings[1]?.legalBalls ?? 0);
  return { now, finished, inBreak, chasers, ballsLeft };
}

// Has this innings ended?
const ended = (match, number) =>
  number === 1 ? match.card.target !== null : match.card.result !== null;

function scoreOf(card, isOver) {
  const verb = isOver ? 'scored' : 'have scored';
  return (
    `${card.battingTeam} ${verb} ${plural(card.runs, 'run')} for ` +
    `${plural(card.wickets, 'wicket')} in ${card.overs} overs`
  );
}

function score(match, params) {
  const { finished, inBreak, chasers } = state(match);
  let wanted = cards(match, params);
  if (wanted.length === 0) return notStarted();
  const whole = !params.innings && !params.team;
  if (whole && !finished) wanted = wanted.slice(-1);
  const text = wanted.map((card) => scoreOf(card, ended(match, card.number))).join(', and ');
  if (whole && inBreak) return `${text}. ${chasers} need ${plural(match.card.target, 'run')} to win.`;
  return `${text}.`;
}

// "Y need 20 more runs from 12 balls"
function needText(match) {
  const { chasers, ballsLeft } = state(match);
  return `${chasers} need ${plural(match.card.runsNeeded, 'more run')} from ${plural(ballsLeft, 'ball')}`;
}

function whichInnings(match) {
  const { now, finished, inBreak, chasers } = state(match);
  if (finished) return 'The match has finished: both innings are over.';
  if (inBreak) return `It is the innings break: ${chasers} bat next, in the second innings.`;
  const which = match.card.innings.length === 1 ? 'first' : 'second';
  return `This is the ${which} innings: ${now.battingTeam} are batting.`;
}

function result(match) {
  const { now, finished } = state(match);
  if (finished) return `${match.card.result}.`;
  if (match.card.target === null) return `No result yet: ${scoreOf(now, false)}, batting first.`;
  return `No result yet: ${needText(match)} to beat ${match.card.innings[0].battingTeam}.`;
}

function target(match) {
  const { now, finished } = state(match);
  const { card } = match;
  if (card.target === null) {
    return `The target is not set yet: ${now.battingTeam} are still batting in the first innings.`;
  }
  if (finished) return `The target was ${plural(card.target, 'run')}. ${card.result}.`;
  return `The target is ${plural(card.target, 'run')}: ${needText(match)}.`;
}

function rates(match, params) {
  const { finished, chasers, ballsLeft } = state(match);
  const chasing = match.card.target !== null && !finished;
  if (chasing && !params.innings && !params.team) {
    const required = runRate(match.card.runsNeeded, ballsLeft);
    const second = match.card.innings[1];
    if (!second) return `The required rate for ${chasers} is ${required} runs per over.`;
    return `The run rate of ${chasers} is ${second.runRate} and the required rate is ${required} runs per over.`;
  }
  const wanted = cards(match, params);
  if (wanted.length === 0) return notStarted();
  return `The run rate: ${list(wanted.map((c) => `${c.runRate} runs per over for ${c.battingTeam}`))}.`;
}

function oversLeft(match) {
  const { now, finished, inBreak, chasers } = state(match);
  if (finished) return 'The match has finished, so there are no overs left.';
  const team = inBreak ? chasers : now.battingTeam;
  const left = BALLS_PER_INNINGS - (inBreak ? 0 : now.legalBalls);
  return `${team} have ${oversText(left)} overs left, which is ${plural(left, 'ball')}.`;
}

function nobodyNow(match, doing) {
  const { finished, inBreak } = state(match);
  if (finished) return `No one is ${doing} now: the match has finished.`;
  if (inBreak) return `No one is ${doing} now: it is the innings break.`;
  return null;
}

const ballsOfInnings = (match, number) => match.balls.filter((ball) => ball.innings === number);

// Who is at which end after the newest ball of the innings being played.
function creaseNow(match) {
  const balls = ballsOfInnings(match, match.card.innings.length);
  const crease = startInnings(findTeam(state(match).now.battingTeam));
  crease.striker = balls[0].batter;
  crease.nonStriker = balls[0].nonStriker;
  for (const ball of balls) applyBall(crease, ball);
  return crease;
}

function batting(match) {
  const none = nobodyNow(match, 'batting');
  if (none) return none;
  const { now } = state(match);
  const crease = creaseNow(match);

  const figures = (name) => {
    const batter = now.batters.find((b) => b.name === name) ?? { runs: 0, balls: 0 };
    return `${plural(batter.runs, 'run')} from ${plural(batter.balls, 'ball')}`;
  };
  return (
    `${crease.striker} is on strike for ${now.battingTeam} with ${figures(crease.striker)}, ` +
    `and ${crease.nonStriker} is at the other end with ${figures(crease.nonStriker)}.`
  );
}

function bowling(match) {
  const none = nobodyNow(match, 'bowling');
  if (none) return none;
  const last = match.balls.at(-1);
  // Who bowls the next over is not known from the balls bowled so far.
  if (last.legal && last.ball === BALLS_PER_OVER) {
    return `${last.bowler} bowled the last over. The next over has not started yet.`;
  }
  const { now } = state(match);
  const figures = now.bowlers.find((b) => b.name === last.bowler);
  return (
    `${last.bowler} is bowling for ${now.bowlingTeam}: ${plural(figures.wickets, 'wicket')} ` +
    `and ${plural(figures.runs, 'run')} conceded in ${figures.overs} overs so far.`
  );
}

// Every batter (or bowler) of the wanted innings, with their team.
function people(match, params, kind) {
  const side = kind === 'batters' ? 'battingTeam' : 'bowlingTeam';
  return cards(match, params, side).flatMap((card) =>
    card[kind].map((person) => ({ ...person, team: card[side] })),
  );
}

const named = (items) => list(items.map((p) => `${p.name} of ${p.team}`));

function topScorer(match, params) {
  const batters = people(match, params, 'batters');
  const most = Math.max(0, ...batters.map((b) => b.runs));
  if (most === 0) return 'No batter has scored a run yet.';
  const top = batters.filter((b) => b.runs === most);
  if (top.length > 1) {
    return `${named(top)} are the joint top scorers with ${plural(most, 'run')} each.`;
  }
  return `${named(top)} is the top scorer with ${plural(most, 'run')} from ${plural(top[0].balls, 'ball')}.`;
}

// Most wickets; between equals, fewest runs.
function bestBowler(match, params) {
  const [best, ...others] = people(match, params, 'bowlers')
    .filter((b) => b.wickets > 0)
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  if (!best) return 'No bowler has taken a wicket yet.';
  const tied = [best, ...others.filter((b) => b.wickets === best.wickets && b.runs === best.runs)];
  const wickets = plural(best.wickets, 'wicket');
  const runs = plural(best.runs, 'run');
  if (tied.length > 1) {
    return `${named(tied)} are the joint best bowlers with ${wickets} each, conceding ${runs} each.`;
  }
  return `${named(tied)} is the best bowler with ${wickets}, conceding ${runs}.`;
}

// "kind" is 'four' or 'six'.
const boundaries = (kind) => (kind === 'four' ? 'fours' : 'sixes');
const counted = (count, kind) => `${count} ${count === 1 ? kind : boundaries(kind)}`;

const mostOf = (kind) => (match, params) => {
  const key = boundaries(kind);
  const batters = people(match, params, 'batters');
  const most = Math.max(0, ...batters.map((b) => b[key]));
  if (most === 0) return `No ${kind} has been hit yet.`;
  const top = batters.filter((b) => b[key] === most);
  const count = counted(most, kind);
  if (top.length > 1) return `${named(top)} have hit the most ${key}, with ${count} each.`;
  return `${named(top)} has hit the most ${key}, with ${count}.`;
};

const totalOf = (kind) => (match, params) => {
  const total = sum(people(match, params, 'batters').map((b) => b[boundaries(kind)]));
  if (total === 0) return `No ${kind} has been hit yet.`;
  if (params.team) return `${params.team} have hit ${counted(total, kind)}.`;
  return `There have been ${counted(total, kind)}.`;
};

function extras(match, params) {
  const wanted = cards(match, params);
  if (wanted.length === 0) return notStarted();
  const of = (key) => sum(wanted.map((card) => card.extras[key]));
  return (
    `There have been ${plural(of('total'), 'extra run')}: ${of('wide')} from wides, ` +
    `${of('noball')} from no-balls, ${plural(of('bye'), 'bye')} and ${plural(of('legbye'), 'leg bye')}.`
  );
}

// How a batter got out, from the ball of the wicket.
function howOut({ wicket, bowler }) {
  return {
    bowled: `was bowled by ${bowler}`,
    caught: `was caught off ${bowler}`,
    lbw: `was lbw to ${bowler}`,
    stumped: `was stumped off ${bowler}`,
    runout: 'was run out',
  }[wicket.kind];
}

function playerBatting(match, params) {
  const batter = people(match, {}, 'batters').find((b) => b.name === params.player);
  if (!batter) return `${params.player} has not batted yet.`;
  const out = match.balls.find((ball) => ball.wicket?.playerOut === params.player);
  return (
    `${batter.name} of ${batter.team} has scored ${plural(batter.runs, 'run')} from ` +
    `${plural(batter.balls, 'ball')}, with ${counted(batter.fours, 'four')} and ` +
    `${counted(batter.sixes, 'six')}, and ${out ? howOut(out) : 'is not out'}.`
  );
}

const bowlerNamed = (match, name) => people(match, {}, 'bowlers').find((b) => b.name === name);

function playerBowling(match, { player }) {
  const bowler = bowlerNamed(match, player);
  if (!bowler) return `${player} has not bowled yet.`;
  return (
    `${bowler.name} of ${bowler.team} has taken ${plural(bowler.wickets, 'wicket')} and ` +
    `conceded ${plural(bowler.runs, 'run')} in ${bowler.overs} overs.`
  );
}

function strikeRate(match, { player }) {
  const batter = people(match, {}, 'batters').find((b) => b.name === player);
  if (!batter || batter.balls === 0) return `${player} has not faced a ball yet.`;
  const rate = Math.round((batter.runs / batter.balls) * 10_000) / 100;
  return `${player}'s strike rate is ${rate}, with ${plural(batter.runs, 'run')} from ${plural(batter.balls, 'ball')}.`;
}

function economy(match, { player }) {
  const bowler = bowlerNamed(match, player);
  if (!bowler || bowler.legalBalls === 0) return `${player} has not bowled yet.`;
  return (
    `${player}'s economy rate is ${runRate(bowler.runs, bowler.legalBalls)} runs per over, ` +
    `with ${plural(bowler.runs, 'run')} conceded in ${bowler.overs} overs.`
  );
}

// Every over bowled so far in the wanted innings, in order.
function allOvers(match, params = {}) {
  const overs = new Map();
  const wanted = new Set(cards(match, params).map((card) => card.number));
  for (const ball of match.balls) {
    if (!wanted.has(ball.innings)) continue;
    const key = `${ball.innings}-${ball.over}`;
    const over = overs.get(key) ?? {
      innings: ball.innings,
      over: ball.over,
      team: ball.battingTeam,
      runs: 0,
      wickets: 0,
      legal: 0,
    };
    over.runs += ball.runs;
    if (ball.wicket) over.wickets += 1;
    if (ball.legal) over.legal += 1;
    overs.set(key, over);
  }
  return [...overs.values()].map((over) => ({
    ...over,
    complete: over.legal === BALLS_PER_OVER || ended(match, over.innings),
  }));
}

function lastOver(match, params) {
  const last = allOvers(match, params).findLast((over) => over.complete);
  if (!last) return 'No over has been completed yet.';
  return `The last completed over was over ${last.over} of innings ${last.innings}: ${last.team} scored ${plural(last.runs, 'run')}.`;
}

function overRuns(match, params) {
  // Without an innings or a team, the question is about the innings being played.
  const scope = params.innings || params.team ? params : { innings: match.card.innings.length };
  const [card] = cards(match, scope);
  if (!card) return notStarted();
  const over = allOvers(match, scope).find((o) => o.over === params.over);
  if (!over) return `Over ${params.over} of innings ${card.number} has not been bowled.`;
  if (over.complete) return `${over.team} scored ${plural(over.runs, 'run')} in over ${over.over}.`;
  return `Over ${over.over} is not finished yet: ${over.team} have scored ${plural(over.runs, 'run')} in it so far.`;
}

function biggestOver(match, params) {
  const overs = allOvers(match, params);
  if (overs.length === 0) return notStarted();
  const most = Math.max(...overs.map((o) => o.runs));
  const top = overs.filter((o) => o.runs === most);
  const so = state(match).finished ? '' : ' so far';
  const names = top.map((o) => `over ${o.over} of innings ${o.innings} by ${o.team}`);
  if (top.length > 1) {
    return `The biggest overs${so}, with ${plural(most, 'run')} each, were ${list(names)}.`;
  }
  return `The biggest over${so} was ${names[0]}, with ${plural(most, 'run')}.`;
}

function lastWicket(match, params) {
  const wanted = new Set(cards(match, params).map((card) => card.number));
  const ball = match.balls.findLast((b) => b.wicket && wanted.has(b.innings));
  if (!ball) return 'No wicket has fallen yet.';
  return `The last wicket was ${ball.wicket.playerOut} of ${ball.battingTeam}, who ${howOut(ball)} in over ${ball.over}.`;
}

function wickets(match, params) {
  const wanted = cards(match, params);
  if (wanted.length === 0) return notStarted();
  if (wanted.every((card) => card.wickets === 0)) return 'No wicket has fallen yet.';
  const lost = wanted.map((card) => `${card.battingTeam} have lost ${plural(card.wickets, 'wicket')}`);
  return `${list(lost)}.`;
}

function teams(match) {
  return `${match.teams[0]} are playing ${match.teams[1]}.`;
}

function ducks(match, params) {
  const out = people(match, params, 'batters').filter((b) => b.out && b.runs === 0);
  if (out.length === 0) return 'No batter has been out for a duck.';
  return `${named(out)} ${out.length === 1 ? 'was' : 'were'} out for a duck.`;
}

function fifties(match, params) {
  const reached = people(match, params, 'batters').filter((b) => b.runs >= 50);
  if (reached.length === 0) return 'No batter has reached 50 runs yet.';
  const texts = reached.map(
    (b) => `${b.name} of ${b.team} has scored ${plural(b.runs, 'run')} from ${plural(b.balls, 'ball')}`,
  );
  return `${list(texts)}.`;
}

// A dot ball counts to the over and brings no run of any kind.
const isDot = (ball) => ball.legal && ball.runs === 0;

function dotBalls(match, params) {
  const { player, team } = params;
  // The dot balls of the given innings that "wanted" says yes to.
  const count = (inningsCards, wanted = () => true) => {
    const numbers = new Set(inningsCards.map((card) => card.number));
    return match.balls.filter((b) => numbers.has(b.innings) && isDot(b) && wanted(b)).length;
  };
  const where = params.innings ? ` in the ${ORDER[params.innings - 1]} innings` : '';
  const all = cards(match, { innings: params.innings });
  if (all.length === 0) return notStarted();

  if (player) {
    const bowler = people(match, params, 'bowlers').find((p) => p.name === player);
    if (bowler) {
      const dots = count(all, (b) => b.bowler === player);
      return `${player} of ${bowler.team} has bowled ${plural(dots, 'dot ball')}${where}.`;
    }
    const batter = people(match, params, 'batters').find((p) => p.name === player);
    if (!batter) return `${player} has not batted or bowled${where} yet.`;
    const dots = count(all, (b) => b.batter === player);
    return `${player} of ${batter.team} has faced ${plural(dots, 'dot ball')}${where}.`;
  }

  if (team) {
    const batted = cards(match, params, 'battingTeam');
    const bowled = cards(match, params, 'bowlingTeam');
    const parts = [];
    if (batted.length) parts.push(`faced ${plural(count(batted), 'dot ball')} while batting`);
    if (bowled.length) parts.push(`bowled ${plural(count(bowled), 'dot ball')} while bowling`);
    if (parts.length === 0) return notStarted();
    return `${team} have ${list(parts)}${where}.`;
  }

  return `There have been ${plural(count(all), 'dot ball')}${where || ' in this match'}.`;
}

// The partnerships of one innings, in order. A partnership is everything scored,
// extras too, until a wicket falls. A wide is not a ball faced.
function partnershipsOf(balls) {
  const all = [];
  let open = null;
  for (const ball of balls) {
    if (!open) {
      open = { pair: [ball.batter, ball.nonStriker], runs: 0, balls: 0, out: false };
      all.push(open);
    }
    open.runs += ball.runs;
    if (ball.extraType !== 'wide') open.balls += 1;
    if (ball.wicket) {
      open.out = true;
      open = null; // the next ball starts a new one
    }
  }
  return all;
}

function biggestPartnership(match, params) {
  const wanted = cards(match, params);
  if (wanted.length === 0) return notStarted();
  const all = wanted.flatMap((card) =>
    partnershipsOf(ballsOfInnings(match, card.number)).map((p) => ({ ...p, card })),
  );
  const most = Math.max(...all.map((p) => p.runs));
  if (most === 0) return 'No partnership has scored a run yet.';
  const top = all.filter((p) => p.runs === most);
  const so = state(match).finished ? '' : ' so far';
  const who = ({ pair, card }) =>
    `${pair[0]} and ${pair[1]} for ${card.battingTeam} in the ${ORDER[card.number - 1]} innings`;
  if (top.length > 1) {
    const each = top.map((p) => `${who(p)}, from ${plural(p.balls, 'ball')}`);
    return `The biggest partnerships${so}, with ${plural(most, 'run')} each: ${each.join('; ')}.`;
  }
  const [best] = top;
  return `The biggest partnership${so} is ${plural(most, 'run')} from ${plural(best.balls, 'ball')}, by ${who(best)}.`;
}

// The pair batting now. When the question is about an innings or a team that is
// not batting now, it says so and gives the biggest partnership instead.
function currentPartnership(match, params) {
  const instead = (why) => `${why} ${biggestPartnership(match, params)}`;
  const none = nobodyNow(match, 'batting');
  if (none) return instead(none);
  const number = match.card.innings.length;
  const { now } = state(match);
  if (params.innings > number) return notStarted();
  if (params.innings && params.innings !== number) return instead('That innings is over.');
  if (params.team && params.team !== now.battingTeam) return instead(`${params.team} are not batting now.`);

  const last = partnershipsOf(ballsOfInnings(match, number)).at(-1);
  // After a wicket, the new pair has not faced a ball yet.
  const { runs, balls } = last.out ? { runs: 0, balls: 0 } : last;
  const { striker, nonStriker } = creaseNow(match);
  return (
    `The current partnership for ${now.battingTeam} is ${plural(runs, 'run')} from ` +
    `${plural(balls, 'ball')}, between ${striker} and ${nonStriker}.`
  );
}

// The last few completed overs of one innings: the one asked, or else the one
// being played.
function lastOvers(match, params) {
  const asked = params.last ?? DEFAULT_LAST_OVERS;
  const scope = params.innings || params.team ? params : { innings: match.card.innings.length };
  const [card] = cards(match, scope);
  if (!card) return notStarted();
  const innings = `the ${ORDER[card.number - 1]} innings`;
  const counted = allOvers(match, { innings: card.number })
    .filter((over) => over.complete)
    .slice(-asked);
  if (counted.length === 0) return `No over has been completed yet in ${innings}.`;

  const [first, last] = [counted[0].over, counted.at(-1).over];
  const which = first === last ? `over ${first}` : `overs ${first} to ${last}`;
  const scored =
    `${card.battingTeam} scored ${plural(sum(counted.map((o) => o.runs)), 'run')} and ` +
    `lost ${plural(sum(counted.map((o) => o.wickets)), 'wicket')}`;
  if (counted.length < asked) {
    const have = counted.length === 1 ? 'has' : 'have';
    return (
      `Only ${plural(counted.length, 'over')} ${have} been completed in ${innings}: ` +
      `in ${which}, ${scored}.`
    );
  }
  const overs = asked === 1 ? 'completed over' : `${asked} completed overs`;
  return `In the last ${overs} of ${innings}, ${which}, ${scored}.`;
}

// id, what it answers (told to the AI), the function, the values it can use and
// the values it must have.
const stat = (id, about, run, uses = [], needs = []) => ({ id, about, run, uses, needs });
const SCOPE = ['team', 'innings'];
// A team may be mentioned, but the answer is about the match as a whole.
const ANY_TEAM = ['team'];
const PLAYER = ['player'];

export const STATS = [
  stat('score', 'the score: runs, wickets and overs', score, SCOPE),
  stat('innings', 'whether this is the first or second innings', whichInnings, ANY_TEAM),
  stat('result', 'who won, or who is ahead now', result, ANY_TEAM),
  stat('target', 'the target and the runs still needed', target, ANY_TEAM),
  stat('runRate', 'run rate and required rate', rates, SCOPE),
  stat('oversLeft', 'overs or balls left', oversLeft, ANY_TEAM),
  stat('batting', 'who is batting now', batting, ANY_TEAM),
  stat('bowling', 'who is bowling now', bowling, ANY_TEAM),
  stat('topScorer', 'the batter with most runs', topScorer, SCOPE),
  stat('bestBowler', 'the bowler with most wickets', bestBowler, SCOPE),
  stat('mostFours', 'the batter with most fours', mostOf('four'), SCOPE),
  stat('mostSixes', 'the batter with most sixes', mostOf('six'), SCOPE),
  stat('totalFours', 'how many fours have been hit', totalOf('four'), SCOPE),
  stat('totalSixes', 'how many sixes have been hit', totalOf('six'), SCOPE),
  stat('extras', 'extras, wides, no-balls and byes', extras, SCOPE),
  stat('playerBatting', "one named player's batting, or how they got out", playerBatting, PLAYER, PLAYER),
  stat('playerBowling', "one named player's bowling figures", playerBowling, PLAYER, PLAYER),
  stat('strikeRate', "one named player's strike rate", strikeRate, PLAYER, PLAYER),
  stat('economy', "one named player's economy rate", economy, PLAYER, PLAYER),
  stat('lastOver', 'runs in the last completed over', lastOver, SCOPE),
  stat('overRuns', 'runs in one numbered over', overRuns, ['over', 'team', 'innings'], ['over']),
  stat('biggestOver', 'the over with most runs', biggestOver, SCOPE),
  stat('lastWicket', 'the last wicket', lastWicket, SCOPE),
  stat('wickets', 'how many wickets have fallen', wickets, SCOPE),
  stat('teams', 'which teams are playing', teams, ANY_TEAM),
  stat('ducks', 'batters out without scoring', ducks, SCOPE),
  stat('fifties', 'batters with 50 runs or more', fifties, SCOPE),
  stat('dotBalls', 'how many dot balls, also by one bowler', dotBalls, ['player', 'team', 'innings']),
  stat('partnership', 'the biggest partnership', biggestPartnership, SCOPE),
  stat('currentPartnership', 'the partnership of the pair batting now', currentPartnership, SCOPE),
  stat('lastOvers', 'runs and wickets in the last few overs', lastOvers, ['last', 'team', 'innings']),
];

// The sentence with the facts for a chosen stat.
export function statSentence({ stat: id, params }, match) {
  const chosen = STATS.find((s) => s.id === id);
  if (match.balls.length === 0 && id !== 'teams') return NOTHING;
  return chosen.run(match, params);
}
