import { checkSentence } from './checkSentence.js';
import { inningsScorecard } from './scorecard.js';

// The 3 highlights of an innings. Code picks the facts and writes a sentence for
// each; the AI may only reword them.

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// "balls" are the balls of one innings, in order.
export function highlightFacts(balls) {
  const card = inningsScorecard(balls);

  const total =
    `${card.battingTeam} scored ${plural(card.runs, 'run')} for ` +
    `${plural(card.wickets, 'wicket')} in ${card.overs} overs.`;

  // Most runs, then fewest balls.
  const [batter] = card.batters.toSorted((a, b) => b.runs - a.runs || a.balls - b.balls);
  const scorer = `${batter.name} scored ${plural(batter.runs, 'run')} from ${plural(batter.balls, 'ball')}.`;

  return [
    { kind: 'total', sentence: total },
    { kind: 'batter', sentence: scorer },
    bowlingFact(card, balls),
  ];
}

// The best bowler, or the biggest over if no bowler took a wicket.
function bowlingFact(card, balls) {
  const [best] = card.bowlers.toSorted((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  if (best.wickets > 0) {
    const sentence =
      `${best.name} took ${plural(best.wickets, 'wicket')} and conceded ` +
      `${plural(best.runs, 'run')}.`;
    return { kind: 'bowler', sentence };
  }
  const overs = new Map();
  for (const ball of balls) overs.set(ball.over, (overs.get(ball.over) ?? 0) + ball.runs);
  const [over, runs] = [...overs].toSorted((a, b) => b[1] - a[1])[0];
  return { kind: 'over', sentence: `Over ${over} brought ${plural(runs, 'run')}.` };
}

// The AI sentences that still fit the facts, with null for the others.
export function checkHighlights(sentences, facts) {
  return facts.map((fact, i) =>
    checkSentence(sentences?.[i], fact.sentence) ? sentences[i] : null,
  );
}

// What is saved for an innings and shown to fans.
export function inningsSummary(innings, balls, aiSentences) {
  const facts = highlightFacts(balls);
  const checked = checkHighlights(aiSentences, facts);
  const fromAI = checked.filter(Boolean).length;
  return {
    innings,
    highlights: facts.map((fact, i) => checked[i] ?? fact.sentence),
    by: fromAI === 3 ? 'ai' : fromAI === 0 ? 'ready-made' : 'mixed',
  };
}
