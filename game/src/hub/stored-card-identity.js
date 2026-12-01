// Warehouse cards retain stable identity even when their display names match.
// Older cards without an ID can still merge with other ID-less cards by name.
const variantOf = stack => stack.variantKey || stack.card?.variantKey || '';

export function sameStoredCard(left, right) {
  const a = left?.card, b = right?.card;
  if (!a || !b || variantOf(left) !== variantOf(right)) return false;
  return a.id || b.id ? !!a.id && a.id === b.id : a.name === b.name;
}

export function storedCardVariant(stack) {
  if (Number.isInteger(stack.heroRoadBattles) && stack.heroRoadBattles >= 1 && stack.heroRoadBattles <= 3) {
    const variant = variantOf(stack);
    return { variantKey: `hero-road:${stack.heroRoadBattles}:${variant}` };
  }
  return stack.variantKey ? { variantKey: stack.variantKey } : {};
}

// Departure puts the warehouse key on the card snapshot. Restore the instance
// countdown and the original variant when unpacking that snapshot.
export function unpackHeroRoadVariant(card) {
  const { variantKey, ...base } = card;
  const match = typeof variantKey === 'string' && /^hero-road:([1-3]):(.*)$/s.exec(variantKey);
  if (!match) return { card:{ ...card } };
  if (match[2]) base.variantKey = match[2];
  return { card:base, heroRoadBattles:Number(match[1]) };
}
