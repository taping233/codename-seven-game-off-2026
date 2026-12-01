import { isRandomObtainableCard } from '../cards/card-obtainability.js';
import { isLegacyDropExcluded } from '../cards/card-compatibility.js';

export const FISHING_REWARD_LIMIT = 5;

export function fishingRewardsLeft(base) {
  const caught = base?.fishingCaught;
  return Math.max(0, FISHING_REWARD_LIMIT - (Number.isSafeInteger(caught) && caught > 0 ? caught : 0));
}

export function isFishingReward(card) {
  return ['武术', '法术', '装备'].includes(card?.type) &&
    isRandomObtainableCard(card) && !isLegacyDropExcluded(card);
}

export function rollFishingReward(catalog, random = Math.random) {
  const pool = catalog.all().filter(isFishingReward);
  const tiers = Object.entries(catalog.DROP_WEIGHTS).map(([rarity, weight]) => ({
    weight,
    cards: pool.filter(card => card.rarity === rarity),
  })).filter(tier => tier.weight > 0 && tier.cards.length);
  if (!tiers.length) return null;
  const total = tiers.reduce((sum, tier) => sum + tier.weight, 0);
  let roll = random() * total;
  const selected = tiers.find(tier => (roll -= tier.weight) < 0) || tiers.at(-1);
  return selected.cards[Math.floor(random() * selected.cards.length)];
}
