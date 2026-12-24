import { inningsJustEnded } from '../domain/predictions.js';

// Sends live fans the highlights when an innings ends. It listens to "recent",
// after the live server, so the last ball has always been sent first, and it
// also works when another server bowls. The ball never waits for it.
export function createSummaryUpdates({ recent, live }) {
  let queue = Promise.resolve();

  recent.onBall((ball) => {
    if (!inningsJustEnded(recent.ballsOfRound(ball.round))) return;
    const { round, innings } = ball;
    queue = queue
      .then(async () => {
        const game = (await recent.games()).find((g) => g.round === round);
        const summary = game?.summaries?.find((s) => s.innings === innings);
        if (!summary) return;
        const { highlights, by } = summary;
        live.broadcast({ type: 'summary', round, innings, highlights, by });
      })
      .catch((err) => console.error('Could not send the summary:', err.message));
  });

  // Resolves when every summary queued so far has been dealt with.
  return { settled: () => queue };
}
