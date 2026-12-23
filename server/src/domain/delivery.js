// Decides what happens on one delivery, without knowing who is playing.
// "random" returns a number from 0 (included) to 1 (not included).

// Picks a value from [value, weight] pairs; a bigger weight is picked more often.
function pick(random, choices) {
  const total = choices.reduce((sum, [, weight]) => sum + weight, 0);
  let left = random() * total;
  for (const [value, weight] of choices) {
    left -= weight;
    if (left < 0) return value;
  }
  return choices.at(-1)[0];
}

const TYPES = [[null, 93], ['wide', 3.5], ['noball', 0.7], ['bye', 0.8], ['legbye', 2]];
const BAT_RUNS = [[0, 34], [1, 38], [2, 8], [3, 0.5], [4, 11], [6, 5]];
const BYE_RUNS = [[1, 85], [2, 8], [4, 7]];
const WIDE_RUNS = [[0, 90], [1, 6], [2, 1], [4, 3]]; // on top of the penalty
const RUN_OUT_RUNS = [[0, 40], [1, 50], [2, 10]]; // completed before the run out
const WICKET_KINDS = [['bowled', 20], ['caught', 55], ['lbw', 15], ['stumped', 4], ['runout', 6]];

export function randomDelivery(random) {
  const extraType = pick(random, TYPES);
  if (extraType === 'wide') return wide(random);
  if (extraType === 'noball') return noBall(random);
  if (extraType === 'bye' || extraType === 'legbye') return byes(random, extraType);

  if (random() < 0.05) {
    const kind = pick(random, WICKET_KINDS);
    if (kind === 'runout') return runOut(random, { batterRuns: pick(random, RUN_OUT_RUNS) });
    return delivery({ wicketKind: kind });
  }
  return delivery({ batterRuns: pick(random, BAT_RUNS) });
}

function delivery(details) {
  return { batterRuns: 0, extras: 0, extraType: null, wicketKind: null, nonStrikerOut: false, ...details };
}

// Only a run out can dismiss either batter.
function runOut(random, details) {
  return delivery({ ...details, wicketKind: 'runout', nonStrikerOut: random() < 0.5 });
}

// Off a wide the only possible wickets are stumped and run out.
function wide(random) {
  const chance = random();
  if (chance < 0.015) return delivery({ extraType: 'wide', extras: 1, wicketKind: 'stumped' });
  const extras = 1 + pick(random, WIDE_RUNS);
  if (chance < 0.025) return runOut(random, { extraType: 'wide', extras });
  return delivery({ extraType: 'wide', extras });
}

// Off a no-ball the only possible wicket is a run out.
function noBall(random) {
  const details = { extraType: 'noball', extras: 1 };
  if (random() < 0.02) return runOut(random, { ...details, batterRuns: pick(random, RUN_OUT_RUNS) });
  return delivery({ ...details, batterRuns: pick(random, BAT_RUNS) });
}

function byes(random, extraType) {
  const extras = pick(random, BYE_RUNS);
  if (extras < 4 && random() < 0.02) return runOut(random, { extraType, extras });
  return delivery({ extraType, extras });
}
