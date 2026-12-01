import { CORE_CURSE_KEYS, CORE_BLESSING_KEYS } from '../core/combat.status-keys.js';
import { finiteNumber } from '../../core/shared.js';

const coreKeys = [...CORE_CURSE_KEYS, ...CORE_BLESSING_KEYS];
const timedValueKeys = new Set(['atkUp', 'spellUp', 'reduce', 'dodge']);

/** Read captured legacy enemy values produced by applyAtkDown without mutating input.
 * Invalid metadata keeps the existing attack default. A recognized record must
 * also have a finite attack baseline for the first restart checkpoint.
 */
export function projectLegacyEnemyAtkDown(foe, field = 'foes[].atk') {
  if (!foe || !Object.prototype.propertyIsEnumerable.call(foe, '_atkDownAmount') ||
      !Object.prototype.propertyIsEnumerable.call(foe, '_atkDownPending')) return null;
  const amount = foe._atkDownAmount;
  const pending = foe._atkDownPending;
  const duration = foe.status?.atkDown;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 ||
      typeof pending !== 'number' || !Number.isFinite(pending) || pending < 0 || pending > amount ||
      typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) return null;
  const atk = finiteNumber(foe.atk);
  if (atk === null) return null;
  const restartAtk = atk + pending;
  if (!Number.isFinite(restartAtk)) throw new RangeError(`battle.${field} must be a finite number`);
  return { atk, amount, pending, restartAtk };
}

function copyPlayer(source) {
  const value = {};
  for (const key of Reflect.ownKeys(Object(source))) {
    if (key === 'requestedCards' || !Object.prototype.propertyIsEnumerable.call(source, key)) continue;
    Object.defineProperty(value, key, {
      value: source[key], enumerable: true, configurable: true, writable: true,
    });
  }
  // Status getters may create this field before runtime consumption. Always
  // forward direct reads, preserving the source receiver and truthy read count.
  const requested = Object.getOwnPropertyDescriptor(Object(source), 'requestedCards');
  Object.defineProperty(value, 'requestedCards', {
    enumerable: requested?.enumerable ?? false, configurable: true,
    get() { return source.requestedCards; },
  });
  return value;
}

function inspectTimedBuffs(value, path) {
  if (value.dead || value.statless) return null;
  const timed = value.__timedBuffs;
  if (!timed || typeof timed === 'function') return null;
  const field = `${path}.__timedBuffs`;
  if (!Array.isArray(timed)) {
    if (typeof timed === 'object') {
      const prototype = Object.getPrototypeOf(timed);
      if (prototype !== Object.prototype && prototype !== null) return null;
      for (const method of ['forEach', 'push', Symbol.iterator]) {
        const descriptor = Object.getOwnPropertyDescriptor(timed, method);
        if (descriptor && (!Object.hasOwn(descriptor, 'value') || typeof descriptor.value === 'function')) return null;
      }
    }
    return { ok: false, field, error: new TypeError(`battle.${field} has an invalid timed-buff container`) };
  }
  // Own data slots cover JSON arrays without consuming direct-input getters,
  // inherited entries or iterators. Enumerating keys also keeps sparse arrays cheap.
  for (const key of Reflect.ownKeys(timed)) {
    if (typeof key !== 'string') continue;
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= 4294967295 || String(index) !== key) continue;
    const descriptor = Object.getOwnPropertyDescriptor(timed, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) continue;
    const entry = descriptor.value;
    const member = `${field}[${key}]`;
    if (entry === null || (typeof entry !== 'object' && typeof entry !== 'function')) {
      return { ok: false, field: member, error: new TypeError(`battle.${member} must be a non-null object or function`) };
    }
    if (typeof entry !== 'object') continue;
    const prototype = Object.getPrototypeOf(entry);
    if (prototype !== Object.prototype && prototype !== null) continue;
    const entryKey = Object.getOwnPropertyDescriptor(entry, 'key');
    if (!entryKey || !Object.hasOwn(entryKey, 'value') || !timedValueKeys.has(entryKey.value)) continue;
    const amount = Object.getOwnPropertyDescriptor(entry, 'amount');
    if (!amount || !Object.hasOwn(amount, 'value')) continue;
    // Only primitive scalar amounts are checked. Preserve their representation
    // and leave dynamic conversions and record writes to the original consumer.
    const amountType = typeof amount.value;
    if (amountType !== 'number' && amountType !== 'string' && amountType !== 'undefined') continue;
    const number = amountType === 'string' ? Number(amount.value) : amount.value;
    if (!Number.isFinite(number)) {
      const amountField = `${member}.amount`;
      return { ok: false, field: amountField, error: new RangeError(`battle.${amountField} must be a finite number`) };
    }
  }
  return null;
}

function inspectCombatant(source, path, inspectTimed = false) {
  if (source == null) return { ok: true, value: source };
  const value = path === 'pstat' ? copyPlayer(source) : { ...source };
  // Accessors captured by spread are read once. Restore also accepts an inherited
  // status container, whose own enumerable fields become the runtime status bag.
  const supplied = Object.hasOwn(value, 'status') ? value.status : source.status;
  if (inspectTimed) {
    const issue = inspectTimedBuffs(value, path);
    if (issue) return issue;
  }
  if (!supplied) return { ok: true, value };
  const status = { ...supplied };
  for (const key of coreKeys) {
    if (!Object.hasOwn(status, key)) continue;
    const number = status[key];
    if (typeof number === 'number' && !Number.isFinite(number)) {
      const field = `${path}.status.${key}`;
      return { ok: false, field, error: new RangeError(`battle.${field} must be a finite number`) };
    }
  }
  value.status = status;
  return { ok: true, value };
}

/** Pure preflight for consumed legacy core values and known timed amounts.
 * Core non-number values retain existing defaults and first-read behavior.
 */
export function inspectLegacyBattleStatus(data) {
  const value = { ...data };
  if (Object.hasOwn(value, 'pstat')) {
    const player = inspectCombatant(value.pstat, 'pstat');
    if (!player.ok) return player;
    value.pstat = player.value;
  }
  for (const key of ['foes', 'allies']) {
    if (!Array.isArray(value[key])) continue;
    const projected = value[key].slice();
    for (let index = 0; index < projected.length; index++) {
      if (!(index in projected)) continue;
      const combatant = inspectCombatant(projected[index], `${key}[${index}]`, key === 'allies');
      if (!combatant.ok) return combatant;
      if (key === 'foes') {
        const field = `foes[${index}].atk`;
        let reduction;
        try { reduction = projectLegacyEnemyAtkDown(combatant.value, field); }
        catch (error) { return { ok: false, field, error }; }
        if (reduction) combatant.value.atk = reduction.atk;
      }
      projected[index] = combatant.value;
    }
    value[key] = projected;
  }
  return { ok: true, value };
}
