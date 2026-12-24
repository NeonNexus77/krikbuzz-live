// The numbers of a T20 innings, used by the simulator and the scorecard.
export const BALLS_PER_OVER = 6;
export const BALLS_PER_INNINGS = 120;
export const OVERS_PER_INNINGS = BALLS_PER_INNINGS / BALLS_PER_OVER;
export const MAX_WICKETS = 10;
export const MAX_OVERS_PER_BOWLER = 4;

// Runs the batters actually ran (or hit). An odd number swaps the strike.
export function runsRan({ extraType, batterRuns, extras }) {
  if (extraType === 'wide') return extras - 1; // the first wide run is a penalty
  if (extraType === 'bye' || extraType === 'legbye') return extras;
  return batterRuns;
}
