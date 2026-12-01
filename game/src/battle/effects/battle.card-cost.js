/* Card-cost rules preserve numeric state inputs; an optional consumed-count reader
 * defers runtime pocket inspection until that discount wins the priority chain. */
import { targetTurnCardCost } from './battle.cost-modifiers.js';

/** Check the actual payment operation without rewriting legacy card values.
 * @param {number} energy
 * @param {*} effectiveCost
 * @param {boolean} freeCost
 * @returns {{ok: true, nextEnergy: number} | {ok: false, reason: {code: string, message: string}}}
 */
export function inspectCardEnergyPayment(energy, effectiveCost, freeCost = false) {
  if (freeCost) return { ok: true, nextEnergy: energy };
  try {
    const nextEnergy = energy - effectiveCost;
    if (Number.isFinite(nextEnergy)) return { ok: true, nextEnergy };
  } catch {
    // Malformed saved objects may fail numeric coercion before subtraction.
  }
  return { ok: false, reason: { code: 'INVALID_CARD_COST', message: '当前有效费用无法用于能量支付' } };
}

export function pocketSpellDiscountFor(card) {
  const modifiers = card && card.rules && card.rules.battle && card.rules.battle.costModifiers;
  if (Array.isArray(modifiers)) {
    const rule = modifiers.find(item => item.kind === 'consumedSpellDiscount');
    return rule ? (+rule.amount || 0) : 0;
  }
  const match = String(card.desc || '').match(/消耗(?:区|口袋)中每有一张法术牌[，,]?\s*本牌费用\s*-\s*(\d+)/);
  return match ? +match[1] : 0;
}

export function decayEffectiveCardCost(card, amount = 1) {
  if (!card) return card;
  const currentCost = Math.max(0, +(card.cost || 0));
  const nextCost = Math.max(0, currentCost - Math.max(0, +amount || 0));
  if (nextCost === currentCost) return card;
  return { ...card, cost: nextCost, _baseCost: card._baseCost != null ? card._baseCost : currentCost };
}

export function calculateEffectiveCardCost(card, uid, state, readConsumedSpellCount = null) {
  if (card._mysteryPotion) return 0;
  // Infinite Rune applies only to battle-acquired moves and has the highest priority.
  if (state.unlimitedRune && ['武术', '法术'].includes(card.type) && uid &&
      (String(uid).startsWith('bts') || String(uid).startsWith('btd'))) {
    return Math.max(0, (+(card.cost || 0)) - 1);
  }
  // This slot keeps Nature Staff's existing priority and exact target-turn lifetime.
  // zeroFeeTurn remains accepted for callers using the earlier numeric contract.
  const modifier = (uid || uid === 0) ? state.temporaryCostModifier ?? state.zeroFeeTurn : undefined;
  const temporaryCost = targetTurnCardCost(card.cost, modifier, state.turn);
  if (temporaryCost !== null && !modifier?.onlyReduce) return temporaryCost;
  const cost = calculateConditionalCardCost(card, state, readConsumedSpellCount);
  // A reduce-only record cannot raise a lower-priority condition's already cheaper result.
  return targetTurnCardCost(cost, modifier, state.turn) ?? cost;
}

function calculateConditionalCardCost(card, state, readConsumedSpellCount) {
  if (state.cosmosForm > 0) return 1;
  if (state.spellCost1 && card.type === '法术') return 1;
  if (state.meleeCost1 && card.type === '武术') return 1;

  const modifiers = card && card.rules && card.rules.battle && card.rules.battle.costModifiers;
  if (Array.isArray(modifiers)) {
    if (modifiers.some(item => item.kind === 'stealthFree') && state.stealthed) return 0;
    const infusedDiscount = modifiers.find(item => item.kind === 'infusedFuelDiscount');
    if (infusedDiscount) return Math.max(0, (+card.cost || 0) - (state.infuseFuels || 0) * (+infusedDiscount.amount || 0));
    const deaths = modifiers.find(item => item.kind === 'enemyDeathsThisTurnDiscount');
    if (deaths) return Math.max(0, (+card.cost || 0) - (state.enemyDeathsThisTurn || 0) * (+deaths.amount || 0));
    const previousFree = modifiers.find(item => item.kind === 'previousCardTypeFree');
    if (previousFree && state.lastPlayedType === (previousFree.type || '武术')) return 0;
    const martialDiscount = modifiers.find(item => item.kind === 'martialPlayedDiscount');
    if (martialDiscount) {
      return Math.max(0, (+card.cost || 0) - state.playedMartialThisTurn * (+martialDiscount.amount || 0));
    }
    // M2（2026-09-27）：movesPlayedDiscount——「本回合每打出一张招式，本牌费用 -N」
    //（招式＝武术+法术，与 playedMovesThisTurn 打出侧计数同口径）
    const movesDiscount = modifiers.find(item => item.kind === 'movesPlayedDiscount');
    if (movesDiscount) {
      return Math.max(0, (+card.cost || 0) - (state.playedMovesThisTurn || 0) * (+movesDiscount.amount || 0));
    }
    if (modifiers.some(item => item.kind === 'armorZeroFree') && state.armor === 0) return 0;
    const consumedDiscount = modifiers.find(item => item.kind === 'consumedSpellDiscount');
    if (consumedDiscount) {
      const count = readConsumedSpellCount ? readConsumedSpellCount() : state.consumedSpellCount;
      if (count > 0) return Math.max(0, (+card.cost || 0) - count * (+consumedDiscount.amount || 0));
    }
    return card.cost;
  }

  const desc = String(card.desc || '');
  if (/上一张牌是武术/.test(desc) && state.lastPlayedType === '武术') return 0;
  if (/本回合每打出一张其他武术/.test(desc)) {
    return Math.max(0, (+card.cost || 0) - state.playedMartialThisTurn);
  }
  if (/护甲为\s*0[.。，,]?\s*本牌变为\s*0\s*费/.test(desc) && state.armor === 0) return 0;
  if (/没有护甲[，,]?\s*该牌变为\s*0\s*费/.test(desc) && state.armor === 0) return 0;
  if (state.pocketDiscount) {
    const count = readConsumedSpellCount ? readConsumedSpellCount() : state.consumedSpellCount;
    if (count > 0) return Math.max(0, (+card.cost || 0) - count * state.pocketDiscount);
  }
  return card.cost;
}
