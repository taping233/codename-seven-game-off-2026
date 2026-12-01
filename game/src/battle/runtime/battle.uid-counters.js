/** @typedef {import('../battle.play-submission.types.js').CardPlayUid} Uid */
/** @typedef {import('../battle.snapshot.types.js').UidCounterSnapshot} UidCounterSnapshot */
/** @typedef {Record<string, number>} CounterRecord */
/** @typedef {{baseline: CounterRecord, values: Map<Uid, number>, projected: CounterRecord, snapshot?: UidCounterSnapshot}} CounterState */

/** @type {WeakMap<CounterRecord, CounterState>} */
const counters = new WeakMap();

/** @param {CounterRecord} record @param {string} key @param {number} value */
function ownValue(record, key, value) {
  Object.defineProperty(record, key, { value, writable: true, enumerable: true, configurable: true });
}

/** @param {CounterRecord} record */
function stateOf(record) {
  let state = counters.get(record);
  if (!state) {
    state = { baseline: { ...record }, values: new Map(), projected: { ...record } };
    counters.set(record, state);
  }
  return state;
}

// A property alias can represent a string UID and at most one canonical number.
/** @param {string} alias */
function numberAlias(alias) {
  const uid = Number(alias);
  return String(uid) === alias ? uid : null;
}

/** @param {CounterState} state @param {string} alias */
function clearTypedAlias(state, alias) {
  state.values.delete(alias);
  const numeric = numberAlias(alias);
  if (numeric !== null) state.values.delete(numeric);
}

/** @param {CounterRecord} record @param {string} alias @param {number} value */
function writeProjection(record, alias, value) {
  if (Object.hasOwn(record, alias)) {
    if (!Reflect.set(record, alias, value)) throw new TypeError(`Cannot write UID counter ${alias}`);
  } else ownValue(record, alias, value);
}

/** @param {CounterRecord} record @param {CounterState} state @param {string} alias */
function syncAlias(record, state, alias) {
  const present = Object.hasOwn(record, alias);
  if (present === Object.hasOwn(state.projected, alias)
    && (!present || Object.is(record[alias], state.projected[alias]))) return;
  if (present) {
    ownValue(state.baseline, alias, record[alias]);
    ownValue(state.projected, alias, record[alias]);
  } else {
    delete state.baseline[alias];
    delete state.projected[alias];
  }
  clearTypedAlias(state, alias);
  state.snapshot = undefined;
}

/** @param {CounterRecord} record @param {CounterState} state */
function syncRecord(record, state) {
  const aliases = new Set([...Object.getOwnPropertyNames(record), ...Object.keys(state.baseline), ...Object.keys(state.projected)]);
  for (const alias of aliases) syncAlias(record, state, alias);
}

/** @param {CounterState} state @param {Uid} uid */
function valueOf(state, uid) {
  if (state.values.has(uid)) return state.values.get(uid) ?? 0;
  const alias = String(uid);
  return Object.hasOwn(state.baseline, alias) ? state.baseline[alias] : 0;
}

/** @param {CounterRecord} record @param {Uid | null | undefined} uid */
export function readUidCounter(record, uid) {
  const state = stateOf(record);
  const alias = String(uid);
  syncAlias(record, state, alias);
  if (uid == null) return Object.hasOwn(record, alias) ? record[alias] : 0;
  return valueOf(state, uid);
}

/** @param {CounterRecord} record @param {Uid | null | undefined} uid @param {number} amount */
export function addUidCounter(record, uid, amount) {
  const state = stateOf(record);
  const alias = String(uid);
  syncAlias(record, state, alias);
  const previous = uid == null ? Object.hasOwn(record, alias) ? record[alias] : 0 : valueOf(state, uid);
  const next = (previous || 0) + amount;
  // Old missing identities and nonnumeric legacy counts keep their property protocol.
  if (uid == null || typeof next !== 'number') {
    writeProjection(record, alias, next);
    ownValue(state.baseline, alias, next);
    clearTypedAlias(state, alias);
    ownValue(state.projected, alias, next);
    state.snapshot = undefined;
    return;
  }
  const projection = typeof uid === 'string' || !state.values.has(alias) ? next : (state.values.get(alias) ?? 0);
  writeProjection(record, alias, projection);
  state.values.set(uid, next);
  ownValue(state.projected, alias, projection);
  state.snapshot = undefined;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function recordValue(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value @param {string} path
 * @returns {{ok: true} | {ok: false, path: string}}
 */
export function inspectUidCounterSnapshot(value, path) {
  if (!recordValue(value)) return { ok: false, path };
  if (!recordValue(value.baseline)) return { ok: false, path: `${path}.baseline` };
  if (!Array.isArray(value.entries)) return { ok: false, path: `${path}.entries` };
  for (let index = 0; index < value.entries.length; index++) {
    const entry = value.entries[index];
    const entryPath = `${path}.entries[${index}]`;
    if (!Array.isArray(entry) || entry.length !== 3 || !['string', 'number'].includes(entry[0])
      || typeof entry[1] !== 'string' || typeof entry[2] !== 'number') return { ok: false, path: entryPath };
    if (entry[0] === 'number' && String(Number(entry[1])) !== entry[1]) return { ok: false, path: entryPath };
  }
  return { ok: true };
}

/** @param {CounterRecord} record @returns {UidCounterSnapshot} */
export function snapshotUidCounter(record) {
  const state = stateOf(record);
  syncRecord(record, state);
  if (state.snapshot) return state.snapshot;
  /** @type {Readonly<['string' | 'number', string, number]>[]} */
  const entries = [];
  for (const [uid, value] of state.values) {
    entries.push(Object.freeze([typeof uid === 'number' ? 'number' : 'string', String(uid), value]));
  }
  state.snapshot = Object.freeze({ baseline: Object.freeze({ ...state.baseline }), entries: Object.freeze(entries) });
  return state.snapshot;
}

/** @param {CounterRecord} record @param {UidCounterSnapshot} [snapshot] @returns {CounterRecord} */
export function copyUidCounter(record, snapshot) {
  // A legacy spread input may also be nullish or a primitive at runtime.
  let source = snapshot;
  if (source === undefined) {
    source = counters.has(record) ? snapshotUidCounter(record) : { baseline: { ...record }, entries: [] };
  }
  const checked = inspectUidCounterSnapshot(source, 'instanceCounters');
  if (checked.ok === false) throw new TypeError(`Invalid UID counter snapshot ${checked.path}`);
  const baseline = { ...source.baseline };
  /** @type {Map<Uid, number>} */
  const values = new Map();
  for (const [kind, text, value] of source.entries) values.set(kind === 'number' ? Number(text) : text, value);
  const result = { ...baseline };
  // Number projections precede string overrides, independent of insertion order.
  for (const [uid, value] of values) if (typeof uid === 'number') ownValue(result, String(uid), value);
  for (const [uid, value] of values) if (typeof uid === 'string') ownValue(result, uid, value);
  counters.set(result, { baseline, values, projected: { ...result } });
  return result;
}
