// Sacrifice payments use ordinary carried cards; protected and contained cards stay out.
export function canSacrificeCard(owned, filterType) {
  return !!owned?.card && !owned.safe && !owned.stored && !owned.pouchOf && !(owned.heroRoadBattles > 0)
    && (!filterType || owned.card.type === filterType);
}

export function emergencyExitPaymentState(cardCount) {
  const available = Math.max(0, Number(cardCount) || 0);
  return { required: 3, available, canPay: available >= 3 };
}
