/** Read the optional player-only debit while its curse is active. */
export function playerAttackLoss(status) {
  if (!(status?.atkDown > 0) || !Object.hasOwn(status, 'playerAtkDownAmount')) return 0;
  const amount = status.playerAtkDownAmount;
  return typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 ? amount : 0;
}

/** Base attack and reinforcement retain their existing numeric representation. */
export function attackValue(attacker) {
  const attack = ((attacker && attacker.atk) || 0) + ((attacker && attacker.status && attacker.status.atkUp) || 0);
  const loss = playerAttackLoss(attacker?.status);
  return loss > 0 ? attack - loss : attack;
}
