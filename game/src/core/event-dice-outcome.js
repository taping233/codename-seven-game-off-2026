export function eventDiceOutcome(step) {
  if (step?.result == null) return null;
  const index = Math.floor((step.result - 1) * step.outcomes.length / step.sides);
  return step.outcomes[index] ?? null;
}
