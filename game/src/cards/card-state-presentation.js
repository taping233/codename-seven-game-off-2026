// Read-only live card presentation; definitions and execution rules stay unchanged.
import { copyAstrolabes, readAstrolabeState } from './astrolabe-instance-state.js';
/** @typedef {Readonly<{turn: number, firstTurn: number, triggeredThisTurn: boolean}>} CardAstrolabeState
 * @typedef {Readonly<{
 *   battleValues?: import('./battle-value-context.js').BattleValues | null,
 *   effCostOf?: (card: any, uid: string | number) => number,
 *   damageGrowthOf?: (uid: string | number) => number,
 *   astrolabeOf?: (uid: string | number) => CardAstrolabeState | null,
 *   snapshot?: {turn: number, astrolabeInstances?: import('../battle/battle.snapshot.types.js').AstrolabeInstances, pstat?: {requestedCards?: {astrolabes?: import('../battle/battle.snapshot.types.js').AstrolabeTable}}}
 * }>} CardDisplayContext
 */
/** @type {(() => CardDisplayContext | null) | null} */
let provider = null;
/** @param {(() => CardDisplayContext | null) | null} read */
export function registerCardStateProvider(read) {
  const previous = provider;
  provider = read;
  return previous;
}
export function cardStateContext() { return provider?.() || null; }

const DISPLAY_NUMBER_UNAVAILABLE = Symbol('display number unavailable');

/** @param {*} value */
export function isDisplayNumberUnavailable(value) {
  return value === DISPLAY_NUMBER_UNAVAILABLE;
}

/** Preserve the original conversion at each display consumer.
 * @param {*} value @param {'number' | 'unary'} [mode]
 * @returns {number | null} */
export function readDisplayNumber(value, mode = 'number') {
  if (isDisplayNumberUnavailable(value)) return null;
  try { return mode === 'unary' ? +value : Number(value); }
  catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

/** Read only the live display service call; its property getter stays with the caller.
 * @param {Function} readCost @param {*} receiver @param {*} card @param {*} uid */
function readDisplayCost(readCost, receiver, card, uid) {
  try { return Reflect.apply(readCost, receiver, [card, uid]); }
  catch (error) {
    if (error instanceof TypeError) return DISPLAY_NUMBER_UNAVAILABLE;
    throw error;
  }
}

/** @param {*} text @param {*} card @param {string | number} [uid]
 * @param {CardDisplayContext | null} [context] */
export function currentCardDescription(text, card, uid = card?._presentation?.uid, context) {
  if (card?.rules?.battle?.damageGrowthPerTurn) {
    const state = uid == null ? null : (context === undefined ? cardStateContext() : context);
    const growth = uid == null ? 0 : Number(state?.damageGrowthOf?.(uid)) || 0;
    const damage = readDisplayNumber(card.dmg, 'number');
    if (damage === null) return text;
    return `造成 ${(damage || 0) + growth} 点法术伤害。回合开始时，本牌伤害增加 ${card.rules.battle.damageGrowthPerTurn} 点。`;
  }
  const rule = card?.rules?.equip?.passive?.alternatingRefund
    || (card?.id === 'tt13-astrolabe' ? { types: ['武术', '法术'], amount: 1 } : null);
  if (!rule?.types?.length) return text;
  const types = rule.types;
  const general = `装备后首回合为${types[0]}相位，之后每回合依次切换（${types.join('→')}）。本回合首次打出相位对应的招式后，回复 ${rule.amount} 点能量。`;
  if (uid == null) return general;
  const source = context === undefined ? cardStateContext() : context;
  let phase;
  if (source?.astrolabeOf) phase = source.astrolabeOf(uid);
  else {
    const snapshot = source?.snapshot;
    const table = snapshot?.pstat?.requestedCards?.astrolabes;
    const state = snapshot ? readAstrolabeState(snapshot.astrolabeInstances === undefined
      ? table || {} : copyAstrolabes({}, snapshot.astrolabeInstances), uid) : undefined;
    if (snapshot) phase = { turn: snapshot.turn, firstTurn: state?.firstTurn ?? snapshot.turn,
      triggeredThisTurn: state?.turn === snapshot.turn && !!state.triggered };
  }
  if (!phase) return general;
  const index = Math.abs(phase.turn - phase.firstTurn) % types.length;
  const used = phase.triggeredThisTurn;
  return `本回合：${types[index]}相位，${used ? '回能已触发' : `首次打出${types[index]}招式后回复 ${rule.amount} 点能量`}；下回合：${types[(index + 1) % types.length]}相位。${general}`;
}

/** @param {*} card @param {*} [options] @param {CardDisplayContext | null} [context] */
export function liveCardOptions(card, options, context) {
  if (options?.costOverride != null) return options;
  const uid = card?._presentation?.uid;
  const source = uid == null ? null : (context === undefined ? cardStateContext() : context);
  if (!source?.effCostOf) return options;
  return { ...options, costOverride: { v: readDisplayCost(source.effCostOf, source, card, uid), base: card._baseCost ?? card._presentation.baseCost ?? card.cost } };
}
