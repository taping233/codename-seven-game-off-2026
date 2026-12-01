/** @typedef {import('../battle/battle.play-submission.types.js').CardPlayUid} Uid */
/** @typedef {import('../battle/battle.snapshot.types.js').SnapshotCardValue} DataValue */
/** @typedef {import('../battle/battle.snapshot.types.js').AstrolabeState} AstrolabeState */
/** @typedef {import('../battle/battle.snapshot.types.js').AstrolabeTable} AstrolabeTable */
/** @typedef {import('../battle/battle.snapshot.types.js').AstrolabeInstances} AstrolabeInstances */

/** @typedef {{
 * baseline: AstrolabeTable,
 * values: Map<Uid, AstrolabeState>,
 * projected: Map<string, {value: DataValue, fields: Map<string, unknown>}>,
 * versions: Map<string, number>,
 * captureMemo: AstrolabeInstances | null,
 * captureWriteDepth: number
 * }} TableState */
/** @type {WeakMap<AstrolabeTable, TableState>} */
const tables = new WeakMap();

function ownValue(object, key, value) {
  Object.defineProperty(object, key, { value, writable: true, enumerable: true, configurable: true });
}
function copySlot(value) {
  return value && typeof value === 'object' ? { ...value } : value;
}
function fingerprint(value) {
  const fields = new Map();
  if (value && typeof value === 'object') {
    for (const key of Object.getOwnPropertyNames(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      fields.set(key, descriptor && 'value' in descriptor ? descriptor.value : descriptor?.get);
    }
  }
  return { value, fields };
}
function sameFingerprint(value, previous) {
  if (!previous || !Object.is(value, previous.value)) return false;
  const current = fingerprint(value).fields;
  return current.size === previous.fields.size && [...current].every(([key, field]) => previous.fields.has(key) && Object.is(field, previous.fields.get(key)));
}
/** @param {AstrolabeTable} table */
function stateOf(table) {
  let state = tables.get(table);
  if (!state) {
    state = { baseline: {}, values: new Map(), projected: new Map(), versions: new Map(), captureMemo: null, captureWriteDepth: 0 };
    for (const key of Object.keys(table)) {
      ownValue(state.baseline, key, copySlot(table[key]));
      state.projected.set(key, fingerprint(table[key]));
    }
    tables.set(table, state);
  }
  return state;
}
function numericAlias(alias) {
  const uid = Number(alias);
  return String(uid) === alias ? uid : null;
}
function clearAlias(state, alias) {
  state.values.delete(alias);
  const numeric = numericAlias(alias);
  if (numeric !== null) state.values.delete(numeric);
}
function syncAlias(table, state, alias) {
  const present = Object.hasOwn(table, alias);
  if (present === state.projected.has(alias) && (!present || sameFingerprint(table[alias], state.projected.get(alias)))) return;
  state.captureMemo = null;
  state.captureWriteDepth++;
  try {
    if (present) {
      ownValue(state.baseline, alias, copySlot(table[alias]));
      state.projected.set(alias, fingerprint(table[alias]));
    } else {
      delete state.baseline[alias];
      state.projected.delete(alias);
    }
    clearAlias(state, alias);
    state.versions.set(alias, (state.versions.get(alias) || 0) + 1);
  } finally {
    state.captureWriteDepth--;
    state.captureMemo = null;
  }
}
function writePublic(table, alias, value) {
  if (Object.hasOwn(table, alias)) {
    if (!Reflect.set(table, alias, value)) throw new TypeError(`Cannot write astrolabe ${alias}`);
  } else ownValue(table, alias, value);
}

/** @param {AstrolabeTable} table @param {Uid | null | undefined} uid @returns {AstrolabeState | undefined} */
export function readAstrolabeState(table, uid) {
  const state = stateOf(table), alias = String(uid);
  syncAlias(table, state, alias);
  const baseline = uid == null ? table : state.baseline;
  const value = uid != null && state.values.has(uid) ? state.values.get(uid)
    : Object.hasOwn(baseline, alias) ? baseline[alias] : undefined;
  if (!value) return undefined;
  // Box old scalar slots as their former object spread did, without cleaning them.
  return { ...Object(value) };
}

/** @param {AstrolabeTable} table @param {Uid | null | undefined} uid @param {AstrolabeState} nextState */
export function prepareAstrolabeWrite(table, uid, nextState) {
  const state = stateOf(table), alias = String(uid);
  syncAlias(table, state, alias);
  const previousVersion = state.versions.get(alias) || 0;
  const previousDescriptor = Object.getOwnPropertyDescriptor(table, alias);
  const previousBaseline = Object.getOwnPropertyDescriptor(state.baseline, alias);
  const previousString = state.values.get(alias), hadString = state.values.has(alias);
  const numeric = numericAlias(alias);
  const previousNumber = numeric === null ? undefined : state.values.get(numeric);
  const hadNumber = numeric !== null && state.values.has(numeric);
  const next = { ...nextState };
  let publishedVersion = null;
  return {
    publish() {
      syncAlias(table, state, alias);
      if (publishedVersion !== null || (state.versions.get(alias) || 0) !== previousVersion) throw new TypeError('Astrolabe state changed before publication');
      const projection = uid != null && typeof uid === 'number' && hadString ? previousString : next;
      const publicValue = { ...projection };
      state.captureMemo = null;
      state.captureWriteDepth++;
      try {
        writePublic(table, alias, publicValue);
        if (uid == null) {
          ownValue(state.baseline, alias, { ...next });
          clearAlias(state, alias);
        } else state.values.set(uid, next);
        state.projected.set(alias, fingerprint(publicValue));
        publishedVersion = previousVersion + 1;
        state.versions.set(alias, publishedVersion);
      } finally {
        state.captureWriteDepth--;
        state.captureMemo = null;
      }
    },
    restoreIfCurrent() {
      if (publishedVersion === null) return false;
      syncAlias(table, state, alias);
      if (state.versions.get(alias) !== publishedVersion) return false;
      state.captureMemo = null;
      state.captureWriteDepth++;
      try {
        try {
          if (previousDescriptor) writePublic(table, alias, previousDescriptor.value);
          else if (!Reflect.deleteProperty(table, alias)) return false;
        } catch { return false; }
        clearAlias(state, alias);
        if (hadString && previousString !== undefined) state.values.set(alias, previousString);
        if (hadNumber && numeric !== null && previousNumber !== undefined) state.values.set(numeric, previousNumber);
        if (previousBaseline) ownValue(state.baseline, alias, previousBaseline.value);
        else delete state.baseline[alias];
        if (previousDescriptor) state.projected.set(alias, fingerprint(table[alias]));
        else state.projected.delete(alias);
        state.versions.set(alias, publishedVersion + 1);
        return true;
      } finally {
        state.captureWriteDepth--;
        state.captureMemo = null;
      }
    },
  };
}

// Metadata validation only observes own data descriptors, including nested state.
function inspectData(value, path, ancestors = new Set()) {
  if (value === null || value === undefined || ['string', 'number', 'boolean'].includes(typeof value)) return null;
  if (typeof value !== 'object' || ancestors.has(value)) return path;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null && !(Array.isArray(value) && prototype === Array.prototype)) return path;
  if (Object.getOwnPropertySymbols(value).length) return path;
  ancestors.add(value);
  for (const key of Object.getOwnPropertyNames(value)) {
    if (Array.isArray(value) && key === 'length') continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor)) { ancestors.delete(value); return `${path}.${key}`; }
    const invalid = inspectData(descriptor.value, `${path}.${key}`, ancestors);
    if (invalid) { ancestors.delete(value); return invalid; }
  }
  ancestors.delete(value);
  return null;
}
function plainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
/** The restart path ignores this new mid-battle field without invoking it.
 * @param {object} battle @returns {boolean} */
export function hasAstrolabeInstancesAccessor(battle) {
  const descriptor = Object.getOwnPropertyDescriptor(battle, 'astrolabeInstances');
  return !!descriptor && !('value' in descriptor);
}
/** @param {object} battle @param {string} path
 * @returns {{ok: false, path: string} | {ok: true, value?: AstrolabeInstances}}
 */
export function inspectAstrolabeInstancesDescriptor(battle, path) {
  const descriptor = Object.getOwnPropertyDescriptor(battle, 'astrolabeInstances');
  if (!descriptor) return { ok: true };
  if (!('value' in descriptor)) return { ok: false, path };
  const value = descriptor.value;
  if (value === undefined) return { ok: true };
  const invalid = inspectData(value, path);
  if (invalid) return { ok: false, path: invalid };
  if (!plainRecord(value)) return { ok: false, path };
  if (!Object.hasOwn(value, 'baseline') || !plainRecord(value.baseline)) return { ok: false, path: `${path}.baseline` };
  if (!Object.hasOwn(value, 'entries') || !Array.isArray(value.entries)) return { ok: false, path: `${path}.entries` };
  for (let index = 0; index < value.entries.length; index++) {
    const entry = value.entries[index], entryPath = `${path}.entries[${index}]`;
    if (!Object.hasOwn(value.entries, index) || !Array.isArray(entry) || entry.length !== 3
      || ![0, 1, 2].every(key => Object.hasOwn(entry, key)) || !['string', 'number'].includes(entry[0])
      || typeof entry[1] !== 'string' || !plainRecord(entry[2])) return { ok: false, path: entryPath };
    if (entry[0] === 'number' && String(Number(entry[1])) !== entry[1]) return { ok: false, path: entryPath };
  }
  return { ok: true, value };
}

/** @overload @param {AstrolabeInstances} value @param {boolean} [freeze] @returns {AstrolabeInstances} */
/** @overload @param {AstrolabeState} value @param {boolean} [freeze] @returns {AstrolabeState} */
/** @overload @param {AstrolabeTable} value @param {boolean} [freeze] @returns {AstrolabeTable} */
/** @overload @param {DataValue} value @param {boolean} [freeze] @returns {DataValue} */
/** @param {DataValue} value @param {boolean} [freeze] @returns {DataValue} */
function copyData(value, freeze = false) {
  if (!value || typeof value !== 'object') return value;
  const copy = Array.isArray(value) ? new Array(value.length) : {};
  for (const key of Object.keys(value)) ownValue(copy, key, copyData(Object.getOwnPropertyDescriptor(value, key)?.value, freeze));
  return freeze ? Object.freeze(copy) : copy;
}
// Certification stays shallow. The complete pure gate still validates misses,
// including fields that the enumerable-data copier leaves out.
/** @param {DataValue} value @returns {boolean} */
function isFlatState(value) {
  if (value === null || typeof value !== 'object') return true;
  if (!plainRecord(value)) return false;
  return Object.getOwnPropertyNames(value).every(key => {
    const field = Object.getOwnPropertyDescriptor(value, key)?.value;
    return field === null || typeof field !== 'object';
  });
}
/** @param {unknown} input @param {boolean} readonly @returns {AstrolabeInstances} */
function collectAstrolabes(input, readonly) {
  const inspected = inspectAstrolabeInstancesDescriptor({ astrolabeInstances: { baseline: input, entries: [] } }, 'astrolabeInstances');
  if (inspected.ok === false) throw new TypeError(`Invalid ${inspected.path}`);
  if (!inspected.value) throw new TypeError('Invalid astrolabeInstances');
  const table = inspected.value.baseline;
  const state = stateOf(table);
  for (const alias of new Set([...Object.keys(table), ...state.projected.keys(), ...Object.keys(state.baseline)])) syncAlias(table, state, alias);
  if (readonly && state.captureWriteDepth === 0 && state.captureMemo) return state.captureMemo;
  /** @type {Array<readonly ['string' | 'number', string, AstrolabeState]>} */
  const entries = [];
  for (const [uid, value] of state.values) entries.push([typeof uid === 'number' ? 'number' : 'string', String(uid), value]);
  // Decide before traversing nested data, whose proxy traps could reenter writes.
  const memoizable = readonly && state.captureWriteDepth === 0
    && Object.getOwnPropertyNames(state.baseline).every(key => isFlatState(Object.getOwnPropertyDescriptor(state.baseline, key)?.value))
    && entries.every(([, , value]) => isFlatState(value));
  const checked = inspectAstrolabeInstancesDescriptor({ astrolabeInstances: { baseline: state.baseline, entries } }, 'astrolabeInstances');
  if (checked.ok === false) throw new TypeError(`Invalid ${checked.path}`);
  const metadata = copyData({ baseline: state.baseline, entries }, readonly);
  if (memoizable) state.captureMemo = metadata;
  return metadata;
}
/** Returns fresh mutable data for public export and copying.
 * @param {unknown} input @returns {AstrolabeInstances} */
export function snapshotAstrolabes(input) {
  return collectAstrolabes(input, false);
}
/** Captures an isolated readonly tree before snapshot signature evaluation.
 * @param {unknown} input @returns {AstrolabeInstances} */
export function captureAstrolabes(input) {
  return collectAstrolabes(input, true);
}
/** @param {AstrolabeTable} table @param {AstrolabeInstances} [metadata] @returns {AstrolabeTable} */
export function copyAstrolabes(table, metadata) {
  const source = metadata === undefined ? snapshotAstrolabes(table) : metadata;
  const checked = inspectAstrolabeInstancesDescriptor({ astrolabeInstances: source }, 'astrolabeInstances');
  if (checked.ok === false) throw new TypeError(`Invalid ${checked.path}`);
  const baseline = copyData(source.baseline), result = copyData(source.baseline);
  /** @type {Map<Uid, AstrolabeState>} */
  const values = new Map();
  for (const [kind, text, value] of source.entries) values.set(kind === 'number' ? Number(text) : text, copyData(value));
  for (const [uid, value] of values) if (typeof uid === 'number') ownValue(result, String(uid), { ...value });
  for (const [uid, value] of values) if (typeof uid === 'string') ownValue(result, uid, { ...value });
  const projected = new Map(Object.keys(result).map(alias => [alias, fingerprint(result[alias])]));
  tables.set(result, { baseline, values, projected, versions: new Map(), captureMemo: null, captureWriteDepth: 0 });
  return result;
}
