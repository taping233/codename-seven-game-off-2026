import { requireFiniteResult } from '../../core/finite-result.js';

const UNKNOWN = Symbol('indeterminate duration clock');
const VALUE_KEYS = new Set(['atkUp', 'spellUp', 'reduce', 'dodge']);
const arrayMethods = {
  forEach: Array.prototype.forEach,
  filter: Array.prototype.filter,
  concat: Array.prototype.concat,
};
const arraySpecies = Object.getOwnPropertyDescriptor(Array, Symbol.species);

// Descriptor reads avoid ordinary getters. Proxy traps remain outside this contract.
function data(object, key) {
  if (object == null) return UNKNOWN;
  let current = object;
  while (current !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (descriptor) return Object.hasOwn(descriptor, 'value') ? descriptor.value : UNKNOWN;
    current = Object.getPrototypeOf(current);
  }
  return undefined;
}

function ordinary(object) {
  if (!object || typeof object !== 'object') return false;
  const prototype = Object.getPrototypeOf(object);
  return prototype === null || prototype === Object.prototype;
}

function arrayValues(array, methods) {
  if (!Array.isArray(array) || Object.getPrototypeOf(array) !== Array.prototype) return UNKNOWN;
  for (const method of methods) {
    if (data(array, method) !== arrayMethods[method]) return UNKNOWN;
  }
  if (data(array, 'constructor') !== Array) return UNKNOWN;
  const species = Object.getOwnPropertyDescriptor(Array, Symbol.species);
  if (species?.get !== arraySpecies.get || species?.set !== arraySpecies.set
      || Object.hasOwn(species, 'value')) return UNKNOWN;
  // filter/concat create ordinary arrays and consult the ordinary spreadability path.
  if (data(Array.prototype, Symbol.isConcatSpreadable) !== undefined) return UNKNOWN;
  const length = data(array, 'length');
  const values = [];
  for (let index = 0; index < length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(array, String(index));
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return UNKNOWN;
    values.push(descriptor.value);
  }
  return values;
}

function scalar(value) {
  return value === undefined || value === null || typeof value === 'boolean'
    || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function numeric(value) {
  return (!value && scalar(value)) || (typeof value === 'number' && Number.isFinite(value));
}

function feedbackMetadata(rules, key) {
  for (const table of ['CURSE_META', 'BUFF_META']) {
    const meta = data(data(rules, table), key);
    if (meta === undefined) continue;
    if (!ordinary(meta) || !scalar(data(meta, 'name'))) return false;
  }
  return true;
}

function recognizeRules(rules, preserveBlessings, clock) {
  const curses = data(rules, 'CURSES');
  const curseMeta = data(rules, 'CURSE_META');
  const buffs = data(rules, 'BUFFS');
  const buffMeta = data(rules, 'BUFF_META');
  for (const object of [rules, curses, curseMeta, buffs, buffMeta]) clock.metadata.add(object);
  const curseKeys = arrayValues(curses, ['filter']);
  if (curseKeys === UNKNOWN || !ordinary(curseMeta) || !ordinary(buffMeta)) return UNKNOWN;
  const timedKeys = [];
  for (const key of curseKeys) {
    if (typeof key !== 'string') return UNKNOWN;
    const meta = data(curseMeta, key);
    clock.metadata.add(meta);
    if (!ordinary(meta) || !scalar(data(meta, 'stack')) || !scalar(data(meta, 'name'))) return UNKNOWN;
    if (!data(meta, 'stack')) timedKeys.push(key);
  }
  if (!preserveBlessings) {
    const buffKeys = arrayValues(buffs, ['filter']);
    if (buffKeys === UNKNOWN) return UNKNOWN;
    for (const key of buffKeys) {
      if (typeof key !== 'string') return UNKNOWN;
      const meta = data(buffMeta, key);
      clock.metadata.add(meta);
      if (!ordinary(meta) || !scalar(data(meta, 'timed')) || !scalar(data(meta, 'name'))) return UNKNOWN;
      if (data(meta, 'timed')) timedKeys.push(key);
    }
  }
  // Duplicate or value-key duration declarations need the original mutable consumption.
  if (new Set(timedKeys).size !== timedKeys.length || timedKeys.some(key => VALUE_KEYS.has(key))) return UNKNOWN;
  if (data(Array.prototype, 'concat') !== arrayMethods.concat
      || data(Array.prototype, 'forEach') !== arrayMethods.forEach) return UNKNOWN;
  return timedKeys;
}

function claim(object, clock, role) {
  const previous = clock.roles.get(object);
  if (previous && previous !== role) return false;
  if (previous) clock.aliased = true;
  clock.roles.set(object, role);
  return true;
}

function recognizeTarget(target, preserveBlessings, rules, clock) {
  if (!target) return { records: [], values: new Map() };
  if (!ordinary(target) || !claim(target, clock, 'target')) return UNKNOWN;
  const status = data(target, 'status');
  if (!status && scalar(status)) return { records: [], values: new Map() };
  if (!ordinary(status) || !claim(status, clock, 'status')) return UNKNOWN;
  const timedKeys = recognizeRules(rules, preserveBlessings, clock);
  if (timedKeys === UNKNOWN) return UNKNOWN;
  const values = new Map();
  for (const key of timedKeys) {
    if (!numeric(data(status, key)) || !feedbackMetadata(rules, key)) return UNKNOWN;
    values.set(key, data(status, key));
  }
  const records = [];
  const projection = { target, status, timedKeys, records, values, preserveBlessings, timed: null };
  if (preserveBlessings) return projection;
  const timed = data(target, '__timedBuffs');
  if (!timed && scalar(timed)) return projection;
  const entries = arrayValues(timed, ['forEach']);
  if (entries === UNKNOWN || !claim(timed, clock, 'array')) return UNKNOWN;
  projection.timed = timed;
  for (const record of entries) {
    if (!ordinary(record) || !claim(record, clock, 'record')) return UNKNOWN;
    const key = data(record, 'key');
    const rawAmount = data(record, 'amount');
    const amount = scalar(rawAmount) ? Number(rawAmount) : UNKNOWN;
    const turns = data(record, 'turns');
    if (!VALUE_KEYS.has(key) || !Number.isFinite(amount)
        || typeof turns !== 'number' || !Number.isFinite(turns)) return UNKNOWN;
    if (!feedbackMetadata(rules, key)) return UNKNOWN;
    const current = data(status, key);
    if (!numeric(current)) return UNKNOWN;
    values.set(key, current);
    records.push({ identity: record, key, amount, turns });
  }
  return projection;
}

function writable(object, key) {
  const own = Object.getOwnPropertyDescriptor(object, key);
  if (own) return Object.hasOwn(own, 'value') && own.writable;
  let prototype = Object.getPrototypeOf(object);
  while (prototype) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
    if (descriptor && (!Object.hasOwn(descriptor, 'value') || !descriptor.writable)) return false;
    if (descriptor) break;
    prototype = Object.getPrototypeOf(prototype);
  }
  return Object.isExtensible(object);
}

function recognizeAliasWrites(projections, clock) {
  for (const object of clock.roles.keys()) {
    if (clock.metadata.has(object)) return false;
  }
  for (const projection of projections) {
    const { target, status, timedKeys = [], records } = projection;
    for (const key of timedKeys) {
      if (!(projection.values.get(key) > 0)) continue;
      if (!writable(status, key)) return false;
      if (key === 'atkDown' && Object.getOwnPropertyDescriptor(status, 'playerAtkDownAmount')?.configurable === false) return false;
    }
    if (records.length && !writable(target, '__timedBuffs')) return false;
    for (const record of records) {
      if (!writable(record.identity, 'turns') || !writable(status, record.key)) return false;
    }
  }
  return true;
}

function projectAliasClock(projections) {
  const statuses = new Map();
  const turns = new Map();
  const arrays = new Map();
  const links = new Map();
  for (const projection of projections) {
    if (!projection.status) continue;
    const values = statuses.get(projection.status) || new Map();
    for (const [key, value] of projection.values) values.set(key, value);
    statuses.set(projection.status, values);
    for (const record of projection.records) turns.set(record.identity, record.turns);
    if (projection.timed) {
      arrays.set(projection.timed, projection.records);
      links.set(projection.target, projection.timed);
    }
  }
  for (let unitIndex = 0; unitIndex < projections.length; unitIndex++) {
    const projection = projections[unitIndex];
    if (!projection.status) continue;
    const values = statuses.get(projection.status);
    for (const key of projection.timedKeys) {
      if ((values.get(key) || 0) > 0) {
        values.set(key, values.get(key) - 1);
        if (key === 'atkDown' && values.get(key) === 0) values.delete('playerAtkDownAmount');
      }
    }
    const records = arrays.get(links.get(projection.target));
    if (projection.preserveBlessings || !records?.length) continue;
    const keep = [];
    for (let recordIndex = 0; recordIndex < records.length; recordIndex++) {
      const record = records[recordIndex];
      const remaining = turns.get(record.identity) - 1;
      turns.set(record.identity, remaining);
      if (remaining > 0) keep.push(record);
      else {
        const next = Math.max(0, (values.get(record.key) || 0) - record.amount);
        requireFiniteResult(next, `durationClock[${unitIndex}].status.${record.key} timed[${recordIndex}] expiry result`);
        values.set(record.key, next);
      }
    }
    // Replacing one target's link leaves other targets on their shared old array.
    arrays.set(keep, keep);
    links.set(projection.target, keep.length ? keep : null);
  }
}

/** Entire-clock recognition precedes arithmetic rejection. False retains original consumption. */
export function preflightDurationTicks(participants, rules) {
  const clock = { roles: new Map(), metadata: new Set(), aliased: false };
  const projections = [];
  for (const { target, preserveBlessings = false } of participants) {
    const projection = recognizeTarget(target, preserveBlessings, rules, clock);
    if (projection === UNKNOWN) return false;
    projections.push(projection);
  }
  if (clock.aliased) {
    // These write checks apply only to the newly recognized alias subset.
    if (!recognizeAliasWrites(projections, clock)) return false;
    projectAliasClock(projections);
    return true;
  }
  for (let unitIndex = 0; unitIndex < projections.length; unitIndex++) {
    const { records, values } = projections[unitIndex];
    for (let recordIndex = 0; recordIndex < records.length; recordIndex++) {
      const { key, amount, turns } = records[recordIndex];
      if (turns - 1 > 0) continue;
      const next = Math.max(0, (values.get(key) || 0) - amount);
      requireFiniteResult(next, `durationClock[${unitIndex}].status.${key} timed[${recordIndex}] expiry result`);
      values.set(key, next);
    }
  }
  return true;
}

/** Collect the same occurrences as the shared clock without invoking getters or iterators. */
export function preflightSharedDurationTicks(runtime, combat) {
  const reader = Object.getOwnPropertyDescriptor(runtime, 'readDurationClockSnapshot')?.value;
  const adapter = Object.getOwnPropertyDescriptor(combat, 'preflightDurationTicks')?.value;
  const actualTick = Object.getOwnPropertyDescriptor(combat, 'tickDurations')?.value;
  if (typeof reader !== 'function' || typeof adapter !== 'function' || typeof actualTick !== 'function') return false;
  // The factory reader captures its private state, avoiding the public live-binding getters.
  const snapshot = reader();
  if (!ordinary(snapshot)) return false;
  const player = data(snapshot, 'pstat');
  const foes = arrayValues(data(snapshot, 'foes'), ['forEach']);
  const allies = arrayValues(data(snapshot, 'allies'), ['forEach']);
  const timeRune = data(snapshot, 'timeRune');
  if (player === UNKNOWN || foes === UNKNOWN || allies === UNKNOWN || !scalar(timeRune)) return false;
  /** @type {{target: unknown, preserveBlessings?: boolean}[]} */
  const participants = [{ target: player, preserveBlessings: !!timeRune }];
  for (const foe of foes) {
    if (!ordinary(foe) || !scalar(data(foe, 'dead')) || !scalar(data(foe, 'name'))) return false;
    if (!data(foe, 'dead')) participants.push({ target: foe });
  }
  for (const ally of allies) {
    if (!ordinary(ally) || !scalar(data(ally, 'dead')) || !scalar(data(ally, 'statless'))
        || !scalar(data(ally, 'name'))) return false;
    if (!data(ally, 'dead') && !data(ally, 'statless')) participants.push({ target: ally });
  }
  return adapter(participants, actualTick);
}
