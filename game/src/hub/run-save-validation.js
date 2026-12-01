// 只校验恢复消费者的结构前提；不查卡库、不修剪资产、不改变标量默认。
import { finiteNumber as finiteSaveNumber } from '../core/shared.js';
import { findNonFiniteStoredCountPath } from '../core/stored-asset-count.js';
import { restoreChestReward, validNodeChestRewards, matchingChestRewards } from '../run/chest-reward-save.js';
import { validEntrySupply, validNodeRewards } from '../run/node-reward-state.js';
import { inspectLegacyBattleEnergy } from '../battle/runtime/battle.energy.js';
import { inspectLegacyBattleDefense } from '../battle/runtime/battle.legacy-defense-input.js';
import { inspectLegacyBattleStatus } from '../battle/runtime/battle.legacy-status-input.js';
import { inspectUidCounterSnapshot } from '../battle/runtime/battle.uid-counters.js';
import { hasAstrolabeInstancesAccessor, inspectAstrolabeInstancesDescriptor } from '../cards/astrolabe-instance-state.js';
const record = value => value !== null && typeof value === 'object' &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const bad = path => ({ ok: false, code: 'INVALID_RUN_STRUCTURE', message: `对局存档字段 ${path} 结构无效`, preserveRun: true });

// 保留存档域既有导出与本地调用名称，解析口径由 core/shared.js 维护。
export { finiteSaveNumber };

const RUN_NUMBERS = ['hp', 'maxHp', 'atk', 'spellPower', 'coins', 'turn', 'layerIdx', 'trackPos',
  'elapsed', 'elapsedTimeBaseline', 'savedAt', 'fragments', 'bossPlan',
  'nestPos', 'nestKills', 'nestTargetedBox'];

function projectSaveNumbers(data, keys, prefix, preserveAttackZero = false) {
  if (!record(data)) return bad(prefix || 'run');
  const value = { ...data };
  for (const key of keys) {
    if (data[key] == null) continue;
    const number = finiteSaveNumber(data[key]);
    if (number === null) return bad(prefix + key);
    // 战斗入口 atk || 2 将 number 0 当默认、字符串 '0' 当零攻击。
    // 保留后者的真值表示，使重复读取投影与旧存档的有效攻击一致。
    value[key] = preserveAttackZero && key === 'atk' && number === 0 && typeof data[key] === 'string' ? '0' : number;
  }
  return { ok: true, value };
}

function projectCombatants(data, key, keys) {
  if (data[key] == null) return { ok: true, value: data[key] };
  if (!Array.isArray(data[key])) return bad(`battle.${key}`);
  const value = [];
  for (let index = 0; index < data[key].length; index++) {
    const item = projectSaveNumbers(data[key][index], keys, `battle.${key}[${index}].`, true);
    if (!item.ok) return item;
    value.push(item.value);
  }
  return { ok: true, value };
}

// Restart checkpoints do not consume mid-battle metadata. Skip only its unused
// accessor while retaining spread's enumerable-key order and own-data writes.
function copyBattleFields(battle, restart) {
  if (!restart || !hasAstrolabeInstancesAccessor(battle)) return { ...battle };
  const copy = {};
  for (const key of Reflect.ownKeys(battle)) {
    const descriptor = Object.getOwnPropertyDescriptor(battle, key);
    if (!descriptor?.enumerable) continue;
    if (key === 'astrolabeInstances') continue;
    Object.defineProperty(copy, key, { value: battle[key], enumerable: true, writable: true, configurable: true });
  }
  return copy;
}

// 独立于结构校验的输入边界。缺省/null交给既有恢复默认，未知JSON扩展原样保留。
// 返回浅复制投影，原始串及调用者对象不改写；检查点的回滚状态使用同一约束。
export function normalizeRunSaveNumbers(data, prefix = '') {
  const projected = projectSaveNumbers(data, RUN_NUMBERS, prefix);
  if (!projected.ok) return projected;
  for (const collection of ['usedPocket', 'inventory']) {
    const field = findNonFiniteStoredCountPath(data, collection);
    if (field) return bad(prefix + field);
  }
  const value = projected.value;
  if (!prefix && record(data.battle)) {
    const battle = data.battle;
    const restart = battle.restartVersion === 1 && Array.isArray(battle.enemyDefs) && battle.opts;
    if (!restart) {
      const astrolabes = inspectAstrolabeInstancesDescriptor(battle, 'battle.astrolabeInstances');
      if (astrolabes.ok === false) return bad(astrolabes.path);
    }
    if (record(battle.run)) {
      const checkpoint = normalizeRunSaveNumbers(battle.run, 'battle.run.');
      if (!checkpoint.ok) return checkpoint;
      value.battle = { ...copyBattleFields(battle, restart), run: checkpoint.value };
    }
    if (!restart) {
      // Input-only preflight. Actual defaults remain read at the lifecycle call site.
      const energy = inspectLegacyBattleEnergy(battle, 0);
      if (energy.ok === false) return bad(`battle.${energy.field}`);
    }
    const collections = restart ? ['enemyDefs'] : ['foes', 'allies'];
    value.battle = copyBattleFields(value.battle, restart);
    for (const key of collections) {
      if (battle[key] == null) continue;
      const combatants = projectCombatants(battle, key, restart ? ['hp', 'atk'] : ['hp', 'maxHp', 'atk']);
      if (!combatants.ok) return combatants;
      value.battle[key] = combatants.value;
    }
    if (!restart) {
      const defense = inspectLegacyBattleDefense(value.battle);
      if (!defense.ok) return bad(`battle.${defense.field}`);
      value.battle = defense.value;
      const status = inspectLegacyBattleStatus(value.battle);
      if (!status.ok) return bad(`battle.${status.field}`);
      value.battle = status.value;
    }
  }
  return { ok: true, value };
}

function arrayField(value, path, itemCheck, nullable = true) {
  if (value === undefined || (nullable && value === null)) return null;
  if (!Array.isArray(value)) return bad(path);
  for (let i = 0; i < value.length; i++) {
    const issue = itemCheck?.(value[i], `${path}[${i}]`);
    if (issue) return issue;
  }
  return null;
}
const recordItem = (value, path) => record(value) ? null : bad(path);
const cardItem = (value, path) => recordItem(value, path) || recordItem(value.card, `${path}.card`);
const instanceItem = (value, path) => cardItem(value, path) ||
  (value.uid != null && typeof value.uid !== 'string' && typeof value.uid !== 'number' ? bad(`${path}.uid`) : null) ||
  (value.heroRoadBattles !== undefined && (!Number.isInteger(value.heroRoadBattles)
    || value.heroRoadBattles < 1 || value.heroRoadBattles > 3) ? bad(`${path}.heroRoadBattles`) : null);
const runeItem = (value, path) => recordItem(value, path) ||
  (!Array.isArray(value.attrs) ? bad(`${path}.attrs`) : null);
const entryItem = (value, path) => Array.isArray(value) && value.length >= 2 ? null : bad(path);
const shopItem = (value, path) => recordItem(value, path) ||
  (value.card != null || (!value.empty && !value.sold && !value.mystery) ? recordItem(value.card, `${path}.card`) : null);

function runFields(data, prefix = '', checkpoint = false) {
  const collections = {
    inventory: recordItem, ownedCards: instanceItem, usedPocket: cardItem, cardBox: recordItem,
    cardOrder: null, eventLog: null, discovered: null,
  };
  for (const [key, check] of Object.entries(collections)) {
    const issue = arrayField(data[key], prefix + key, check, !checkpoint);
    if (issue) return issue;
  }
  for (const key of ['visited', 'seen', 'shopStocks']) {
    if (data[key] != null && !record(data[key])) return bad(prefix + key);
  }
  if (!checkpoint && data.chestReward != null && !restoreChestReward(data, data.chestReward)) return bad(prefix + 'chestReward');
  if (!checkpoint && data.nodeChestRewards != null && !validNodeChestRewards(data, data.nodeChestRewards)) return bad(prefix + 'nodeChestRewards');
  const currentReward = data.nodeChestRewards?.[`${data.layerIdx},${data.trackPos}`];
  if (!checkpoint && data.chestReward && currentReward && !matchingChestRewards(data, data.chestReward, currentReward)) return bad(prefix + 'chestReward/nodeChestRewards');
  if (!checkpoint && data.entrySupply != null && !validEntrySupply(data.entrySupply)) return bad(prefix + 'entrySupply');
  if (!checkpoint && data.altarRules !== undefined && data.altarRules !== 2) return bad(prefix + 'altarRules');
  if (!checkpoint && data.nodeRewards != null && !validNodeRewards(data.nodeRewards)) return bad(prefix + 'nodeRewards');
  for (const [key, stock] of Object.entries(data.shopStocks || {})) {
    const issue = arrayField(stock, `${prefix}shopStocks.${key}`, shopItem);
    if (issue) return issue;
  }
  // 与地图恢复相同：仅严格 true 进入龙巢；字符串 "false" 仍走普通图。
  if (data.nestActive === true || checkpoint) {
    if (data.nestKills != null && (!Number.isSafeInteger(data.nestKills) || data.nestKills < 0)) return bad(prefix + 'nestKills');
    if (data.nestBossDown != null && typeof data.nestBossDown !== 'boolean') return bad(prefix + 'nestBossDown');
    if (data.nestAltarChoice != null && (!record(data.nestAltarChoice) || data.nestAltarChoice.position !== 9
      || !Number.isInteger(data.nestAltarChoice.remaining) || data.nestAltarChoice.remaining < 0 || data.nestAltarChoice.remaining > 2)) return bad(prefix + 'nestAltarChoice');
    if (data.nestShopStocks != null) {
      if (!record(data.nestShopStocks)) return bad(prefix + 'nestShopStocks');
      for (const [position, stock] of Object.entries(data.nestShopStocks)) {
        const path = `${prefix}nestShopStocks.${position}`;
        if (!['3', '8'].includes(position) || !record(stock)) return bad(path);
        for (const [field, length] of [['cardSlots', 4], ['classSlots', 3], ['runeSlots', 3]]) {
          const slots = stock[field];
          if (!Array.isArray(slots) || slots.length !== length) return bad(`${path}.${field}`);
          for (const slot of slots) {
            if (!record(slot) || !Number.isFinite(slot.price) || slot.price < 0 || typeof slot.sold !== 'boolean') return bad(`${path}.${field}`);
            const itemIssue = field === 'runeSlots' ? runeItem(slot.rune, `${path}.${field}.rune`)
              : slot.card !== null && recordItem(slot.card, `${path}.${field}.card`);
            if (itemIssue) return itemIssue;
          }
        }
      }
    }
    for (const key of ['nestRunes', 'nestEquipped', 'pendingRunePick']) {
      const issue = arrayField(data[key], prefix + key, runeItem, !checkpoint || key === 'pendingRunePick');
      if (issue) return issue;
    }
  }
  return null;
}

function battleFields(data) {
  if (data == null) return null;
  if (!record(data)) return bad('battle');
  if (data.opts != null && !record(data.opts)) return bad('battle.opts');
  if (data.opts?.eventLoot !== undefined) {
    const loot = data.opts.eventLoot;
    if (!record(loot) || typeof loot.text !== 'string' || !Array.isArray(loot.chests)
      || !loot.chests.length || loot.chests.some(kind => !['small', 'medium', 'large'].includes(kind))) {
      return bad('battle.opts.eventLoot');
    }
  }
  if (data.opts?.nest != null) {
    if (!record(data.opts.nest)) return bad('battle.opts.nest');
    const issue = arrayField(data.opts.nest.runes, 'battle.opts.nest.runes', runeItem);
    if (issue) return issue;
  }
  if (data.restartVersion === 1 && data.enemyDefs != null) {
    const enemies = arrayField(data.enemyDefs, 'battle.enemyDefs', recordItem);
    if (enemies) return enemies;
  }
  if (data.restartVersion === 1 && Array.isArray(data.enemyDefs) && data.opts) {
    if (data.run != null) {
      if (!record(data.run)) return bad('battle.run');
      const issue = runFields(data.run, 'battle.run.', true);
      if (issue) return issue;
    }
    return arrayField(data.selectedDeck, 'battle.selectedDeck');
  }
  // 旧格式 restore 直接展开这些牌区、构造 Map/Set，再逐个访问参战者。
  const astrolabes = inspectAstrolabeInstancesDescriptor(data, 'battle.astrolabeInstances');
  if (astrolabes.ok === false) return bad(astrolabes.path);
  if (data.instanceCounters !== undefined) {
    if (!record(data.instanceCounters)) return bad('battle.instanceCounters');
    for (const key of ['growth', 'handInfuseCounts']) {
      if (data.instanceCounters[key] === undefined) continue;
      const checked = inspectUidCounterSnapshot(data.instanceCounters[key], `battle.instanceCounters.${key}`);
      if (checked.ok === false) return bad(checked.path);
    }
  }
  for (const key of ['hand', 'drawPile', 'discard', 'grave', 'played', 'consumed', 'lastDrawnUids', 'growthNames']) {
    const issue = arrayField(data[key], `battle.${key}`);
    if (issue) return issue;
  }
  for (const key of ['foes', 'allies', 'delayed']) {
    const issue = arrayField(data[key], `battle.${key}`, recordItem);
    if (issue) return issue;
  }
  const granted = arrayField(data.granted, 'battle.granted', instanceItem);
  if (granted) return granted;
  for (const key of ['zeroFeeUntil', 'cardOverrides']) {
    const issue = arrayField(data[key], `battle.${key}`, entryItem);
    if (issue) return issue;
  }
  return null;
}

export function validateRunSave(data) {
  if (!record(data)) return bad('run');
  return runFields(data) || battleFields(data.battle) || { ok: true };
}
