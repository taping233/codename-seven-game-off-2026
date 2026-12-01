import { hasLegacyMindControlTarget, isLegacyScaleArmor, isLegacyAstrolabe } from '../../cards/card-legacy-battle-policy.js';
import { clone } from '../../core/shared.js';
import { readAstrolabeState, prepareAstrolabeWrite } from '../../cards/astrolabe-instance-state.js';
import { hasAllyCapacity } from '../core/battle.ally-capacity.js';
import { chooseMissingCurse, transformChaosDeck, canMindControl, advanceBiphasicAstrolabe,
  soulContractTargets } from './requested-card-batch.js';
import { createM2Domain } from './effect-steps.m2.domain.js';
import { createBattleFacts, recordDamageFact, hasEnemyDamageFact, recordCardCompletedFact } from '../core/battle.facts.js';
import { hasStructuredEquipField } from '../../cards/card-trigger-contract.js';

/** Instance-owned state and host services are captured explicitly. */
export function createRequestedDomain(context) {
const instanceRuntime = context.runtime;
const Combat = context.combat;
const Random = context.random;
const { applyAtkDown } = createM2Domain(context);
/** Runtime integration for the 2026-10-20 card batch. All state belongs to this battle. */

const random = (purpose = 'generation') => Random.random('battle', purpose);
function requestedBattleState() {
  const state = instanceRuntime.pstat.requestedCards ||= { damageTurn: -1, flameForms: [], astrolabes: {} };
  state.history ||= createBattleFacts(state.damageTurn);
  return state;
}
function recordCompletedBattleCard(card, uid) {
  return recordCardCompletedFact(requestedBattleState().history, {
    turn: instanceRuntime.turn, uid, card, movesBefore: instanceRuntime.playedMovesThisTurn, martialBefore: instanceRuntime.playedMartialThisTurn,
  });
}
function recordPlayerDamageFact(amount) {
  recordDamageFact(requestedBattleState().history, { turn: instanceRuntime.turn, targetSide: 'player', amount,
    target: { name: '玩家', hp: instanceRuntime.G.hp } });
}
function requestedTargetReason(card, target, foes) {
  const recruit = card?.rules?.triggers?.onPlay?.find(operation => operation.op === 'recruitEnemy');
  if (!recruit && !hasLegacyMindControlTarget(card)) return null;
  if (!hasAllyCapacity(instanceRuntime.allies)) return { code:'INVALID_MIND_CONTROL_TARGET', message:'普通随从位已满，无法控制敌人' };
  if (!foes.some(canMindControl)) return { code:'INVALID_MIND_CONTROL_TARGET', message:'没有受伤的非BOSS敌人可以控制' };
  return target && !canMindControl(target) ? { code:'INVALID_MIND_CONTROL_TARGET', message:'只能选择受伤的非BOSS敌人' } : null;
}
function recordRequestedDamage(foe, amount, card, { alive, hitFoe }) {
  if (!(amount > 0)) return;
  const state = requestedBattleState();
  recordDamageFact(state.history, { turn: instanceRuntime.turn, targetSide: 'enemy', amount, target: foe, card });
  state.damageTurn = instanceRuntime.turn;
  const response = foe.damageEcho || (foe.soulContractMarked ? { amount: 2, dmgType: Combat.TYPES.TRUE } : null);
  const targets = soulContractTargets(foe, alive(), { isMarked: () => !!response, chain: !!card?._soulEcho });
  if (!targets.length) return;
  hitFoe(targets[Math.floor(random('target') * targets.length)], { name:'灵魂契约', _soulEcho:true }, response.amount,
    response.dmgType, '', { preserveBaseDamage:true });
}
function requestedPlayerDamaged(amount, { alive, hitFoe, drawCards }) {
  if (!(amount > 0) || instanceRuntime.G.hp <= 0) return;
  context.equipmentSemantics?.playerDamaged(amount);
  for (const equipment of instanceRuntime.equipped.filter(e => !hasStructuredEquipField(e.card, 'passive') && isLegacyScaleArmor(e.card))) {
    const targets = alive();
    if (targets.length) hitFoe(targets[Math.floor(random('target') * targets.length)], equipment.card, 3,
      Combat.TYPES.FIXED, '', { preserveBaseDamage:true });
    if (random() < 0.5) drawCards(1);
  }
}
function requestedCardPlayed(card) {
  context.equipmentSemantics?.cardPlayed(card);
  if (card.type === '武术' && instanceRuntime.playedMartialThisTurn > 0) return;
  if (card.type === '法术' && instanceRuntime.playedMovesThisTurn - instanceRuntime.playedMartialThisTurn > 0) return;
  const state = requestedBattleState();
  for (const equipment of instanceRuntime.equipped.filter(e => !hasStructuredEquipField(e.card, 'passive') && isLegacyAstrolabe(e.card))) {
    const owner = instanceRuntime.pstat, turn = instanceRuntime.turn, uid = equipment.uid, wornCard = equipment.card;
    const table = state.astrolabes;
    const old = readAstrolabeState(table, uid) || { firstTurn:turn };
    const result = advanceBiphasicAstrolabe(old, { turn: instanceRuntime.turn, type:card.type, firstType:'武术', firstTurn:old.firstTurn });
    const ticket = prepareAstrolabeWrite(table, uid, { ...result.state, firstTurn:old.firstTurn });
    ticket.publish();
    if (result.refund) {
      const before = instanceRuntime.energy;
      try { instanceRuntime.set$energy(before + result.refund); }
      catch (error) {
        if (instanceRuntime.pstat === owner && instanceRuntime.turn === turn && owner.requestedCards?.astrolabes === table
          && instanceRuntime.equipped.includes(equipment) && equipment.uid === uid && equipment.card === wornCard && Object.is(instanceRuntime.energy, before)) ticket.restoreIfCurrent();
        throw error;
      }
    }
  }
}
/** @param {{isCurrent?: () => boolean}} [options] */
function requestedInfusion({ isCurrent = () => true } = {}) {
  if (!isCurrent()) return;
  for (const form of requestedBattleState().flameForms) {
    if (!isCurrent()) return;
    form.fuel++;
    if (form.fuel % (form.every || 2) === 0) Combat.addBlessing(instanceRuntime.pstat, form.key || 'spellUp', form.stacks || 1);
  }
}

/** Return true when this batch owns the card's complete resolution. */
function* resolveRequestedCard(card, target, ports) {
  const id = card.id;
  if (!card.rules?.battle?.hosted?.some(name => name.startsWith('batch13-'))) return false;
  const { hitFoe, drawCards, addArmor, addEnergy, queueDiscover, getAllCards, isRandomObtainable,
    findCard, restoreHeroSkill } = ports;
  if (id === 'tt13-spring') { restoreHeroSkill(); drawCards(1); }
  else if (id === 'tt13-snipe' || id === 'tt13-mercy') {
    if (target && !target.dead && target.hp > 0) {
      yield { kind:'windup', targets:[target] };
      const before = target.hp;
      try {
        hitFoe(target, card, id === 'tt13-snipe' ? 9 : 3, id === 'tt13-snipe' ? 'fixed' : 'attack', '',
          { preserveBaseDamage:id === 'tt13-snipe' });
      } finally {
        // Boss defeat can end staged resolution immediately; the on-kill rider is atomic.
        if (id === 'tt13-snipe' && before > 0 && target.dead && target.hp <= 0) addEnergy(1);
      }
      yield { kind:'hit', segment:1 };
    }
  } else if (id === 'tt13-guard') {
    addArmor(hasEnemyDamageFact(requestedBattleState().history, instanceRuntime.turn) ? 6 : 10);
  } else if (id === 'tt13-bitter-rain' && target && !target.dead) {
    const cursed = Combat.hasCurse(target);
    Combat.addCurse(target, 'poison', 2);
    if (cursed) {
      const kind = chooseMissingCurse(target.status, Combat.CURSES, random);
      if (kind) { Combat.addCurse(target, kind, 1); if (kind === 'atkDown') applyAtkDown(target, 1); }
    }
  } else if (id === 'tt13-mind-control' && canMindControl(target) && hasAllyCapacity(instanceRuntime.allies)) {
    const ally = clone(target);
    delete ally.intent; delete ally.soulContractMarked; delete ally.rotSeedMarked;
    ally.dead = false; ally.boss = false; ally.controlBoss = false;
    instanceRuntime.allies.push(ally);
    // Removal by conversion deliberately bypasses defeat and on-kill rewards.
    target.dead = true; target.controlled = true;
  } else if (id === 'tt13-soul-contract' && target && !target.dead) target.soulContractMarked = true;
  else if (id === 'tt13-stellar-divination') queueDiscover({ n:1, pred:c => c.type === '法术' && isRandomObtainable(c), act:'stellarCopies' });
  else if (id === 'tt13-chaos-deck') {
    const entries = instanceRuntime.drawPile.map(uid => ({ uid, card:instanceRuntime.cardOverrides.get(uid) || findCard(uid)?.card })).filter(e => e.card);
    const transformed = transformChaosDeck(entries.map(e => e.card), getAllCards(), { random, eligible:isRandomObtainable });
    entries.forEach((entry,index) => { instanceRuntime.cardOverrides.set(entry.uid, clone(transformed[index])); });
    instanceRuntime.discard.push(...instanceRuntime.hand); instanceRuntime.set$hand([]);
  } else if (id === 'cmtn1ntxzoc4') {
    requestedBattleState().flameForms.push({ fuel:0 });
    return false;
  }
  return true;
}
return { requestedBattleState, recordCompletedBattleCard, recordPlayerDamageFact, requestedTargetReason, recordRequestedDamage, requestedPlayerDamaged, requestedCardPlayed, requestedInfusion, resolveRequestedCard };
}
