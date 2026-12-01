import { removeRetiredInventoryCards } from '../cards/card-compatibility.js';
import { migrateStoredUnityCards } from '../cards/stored-unity-card-revision.js';
import { migrateRunCharacter } from '../core/characters.js';
import { createVersionedSlotReader } from './versioned-slot-reader.js';
import { normalizeRunSaveNumbers } from './run-save-validation.js';
import { assertSlotWriteLease, withSlotWriteLock } from './slot-write-lock.js';
import { finiteNumber } from '../core/shared.js';
import { isStoredRevision, nextRevision } from './transaction-revision.js';
const SLOT_COUNT = 5;
const RUN_KEY = index => `sdt-save-v2-slot${index}`;
const OLD_SAVE_KEY = 'sdt-save-v1';
// A pending single-slot source reserves slot1 until migration or explicit replacement.
function readPendingLegacyRun(index, storage = globalThis.localStorage) {
  if (index !== 1 || storage.getItem(RUN_KEY(index))) return null;
  return storage.getItem(OLD_SAVE_KEY) || null;
}
// 坏档备份键：读档解析失败时原串转存于此，避免被下一次 write 无声覆盖
const CORRUPT_KEY = index => `sdt-run-${index}-corrupt`;
// 上一版好档备份键：write 覆盖主档前尽力转存原串（写基线只防并发不防逻辑坏档，
// 序列化成功但内容错时唯一好档会直接丢失）。尽力而为，备份失败绝不阻断主写。
// 备档只在完整预检、展示并明确确认后恢复；普通读取不覆盖主档。
const PREV_KEY = index => `sdt-run-${index}-prev`;
const TX_KEY = index => `sdt-tx-v1-slot${index}`;
const IMPORT_KEY = index => `sdt-import-v1-slot${index}`;
const txPending = index => { try { return localStorage.getItem(TX_KEY(index)) !== null || localStorage.getItem(IMPORT_KEY(index)) !== null; } catch { return true; } };
let runIdNonce = 0;
const newRunId = index => `run-${index}-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${(++runIdNonce).toString(36)}`}`;
// 对局存档 schema 版本：破坏性变更时 +1 并在 MIGRATIONS 补上一级纯函数迁移
const SAVE_VERSION = 2;
// 2026-09-19 老板令「彻底删除『杀』」：初始攻击内部 id builtin-sha → starter-attack。
// 深遍历而不是字段枚举：卡实例嵌在 ownedCards/cardBox/inventory/nestEquipped 及
// battle 序列化（牌库/手牌/检查点）多层结构里，按值改名对任意嵌套深度幂等成立。
const RENAME_CARD_IDS = { 'builtin-sha': 'starter-attack' };
const renameCardIds = (node) => {
  if (Array.isArray(node)) { node.forEach(renameCardIds); return; }
  if (node && typeof node === 'object') {
    if (typeof node.id === 'string' && RENAME_CARD_IDS[node.id]) node.id = RENAME_CARD_IDS[node.id];
    Object.values(node).forEach(renameCardIds);
  }
};
const MIGRATIONS = {
  // 0→1：首个显式版本。无 version 的旧档字段形状已由 migrateRunCharacter 兜底，盖章即可。
  // 示例：1→2 时追加 MIGRATIONS[1] = d => ({ ...d, 新字段: 默认值 })。
  // 1→2：「杀」id 统一改名（只动 id 值等于 builtin-sha 的节点，其它 id 值不受影响）。
  1: d => { renameCardIds(d); return d; },
};
// 读档异常原因存于 reader（index -> 'corrupt' | 'tooNew' | 'readFailed'），供 UI 查询展示
const writeIssues = new Map();
// readIdentity 的原串→结果 memo（审计 B-1）：同 raw 直出，省重复 JSON.parse。
const identityMemo = new Map();
const validRunIdentity = identity => identity && typeof identity === 'object' && !Array.isArray(identity)
  && typeof identity.runId === 'string' && identity.runId.trim() && isStoredRevision(identity.revision);

function cachedRunIdentity(index, raw) {
  const cached = identityMemo.get(index);
  return raw != null && cached?.raw === raw ? cached.result : null;
}

function rememberRunIdentity(index, raw, { runId, revision }) {
  const result = Object.freeze({ ok: true, value: Object.freeze({ runId, revision }) });
  identityMemo.set(index, { raw, result });
  return result;
}

// Backup cleanup reads each stored raw's identity with the existing permissive fallback.
function readStoredRunIdentity(index, raw) {
  return cachedRunIdentity(index, raw)?.value || JSON.parse(raw)?._r2 || null;
}

// 2026-09-07 留言：点「开始探索」会卡一下 = openSlotPicker 同步 readSlot×5 + Base.peek×5
// 全量 JSON.parse。对局存档大（ownedCards/eventLog），指纹缓存在 reader 内统一维护：
// 原始串被绕过 write 直写（旧版代码/另一标签页/测试）后指纹失配自动重解析，不会读到
// 脏缓存；省的是昂贵的 parse+迁移，getItem 照常执行。
const writeBaseline = new Map();
// Queued checkpoints belong to the adopted exploration, including an adopted empty slot.
const writeGenerations = new Map();
const advanceWriteGeneration = index => writeGenerations.set(index, (writeGenerations.get(index) || 0) + 1);
// 装载会修改卡实例与地图节点；缓存必须保留原串对应的迁移结果。
const publicRun = data => { const value = structuredClone(data); delete value._r2; return value; };
// Card presentation receives only primitive values from the validated private
// snapshot. String conversion preserves the view's handling of legacy classes.
function summarizeRun(data) {
  let myClass = '', myClassDisplayFailed = false;
  if (data.nestActive !== true) {
    try { myClass = String(data.myClass || '未选人物'); }
    catch { myClassDisplayFailed = true; }
  }
  return {
    hp: finiteNumber(data.hp),
    maxHp: finiteNumber(data.maxHp),
    coins: finiteNumber(data.coins),
    myClass,
    layerIdx: finiteNumber(data.layerIdx),
    nestActive: data.nestActive === true,
    elapsed: finiteNumber(data.elapsed),
    savedAt: finiteNumber(data.savedAt),
    // Issue cards skip class presentation. Defer its failure to the view so a
    // hidden legacy field cannot hide an existing recovery action.
    ...(myClassDisplayFailed ? { myClassDisplayFailed: true } : {}),
  };
}
const loadCandidates = new WeakMap();
/** @typedef {import('./battle-settlement.commands.types.js').RunSource} RunSource */
/** @typedef {import('./battle-settlement.commands.types.js').WriteSourceResult} WriteSourceResult */
/** @type {WeakMap<RunSource, {index:number, raw:string}>} */
const runSources = new WeakMap();
/** @type {Map<number, RunSource>} */
const latestSources = new Map();
/** @param {number} index @param {string} raw @returns {RunSource} */
function sourceFromRaw(index, raw) {
  const previous = latestSources.get(index);
  if (previous && runSources.get(previous)?.raw === raw) return previous;
  const data = JSON.parse(raw);
  const identity = Object.hasOwn(data, '_r2') ? data._r2 : null;
  if (Object.hasOwn(data, '_r2') && !validRunIdentity(identity)) throw new Error('invalid stored run identity');
  const source = Object.freeze({ slotId: index, identity: validRunIdentity(identity)
    ? Object.freeze({ runId: identity.runId, revision: identity.revision }) : null });
  runSources.set(source, { index, raw });
  latestSources.set(index, source);
  return source;
}
/** @returns {import('./battle-settlement.commands.types.js').BattleSettlementFailure} */
const sourceFailure = (code = 'STALE_RUN', message = code === 'REVISION_EXHAUSTED'
  ? '事务版本已达到当前精确写入范围，原存档已保留'
  : '对局来源已变化，请重新载入档位后继续') => ({ ok: false, code, message });
const loadFailure = (code, message) => ({ ok: false, code, message, preserveRun: true });
const pendingWrites = new Set();
function rememberWrite(task) {
  pendingWrites.add(task);
  task.finally(() => pendingWrites.delete(task));
  return task;
}
function lockedWrite(index, work) {
  return rememberWrite(withSlotWriteLock(index, work).then(result => {
    if (result.ok === false) { writeIssues.set(index, result.code); return false; }
    return result.value;
  }));
}

// 版本化读取管线唯一实现在 versioned-slot-reader.js；这里只注入对局档语义：
// E5 严格版本口径、拒数组顶层、迁移后 migrateRunCharacter 兜底、出口克隆隐藏 _r2。
const reader = createVersionedSlotReader({
  logTag: '[save]',
  maxVersion: SAVE_VERSION,
  migrations: MIGRATIONS,
  corruptKeyFor: CORRUPT_KEY,
  versionOf: (d) => {
    const v = Object.hasOwn(d, 'version') ? d.version : 0;
    return Number.isInteger(v) && v >= 0 ? v : NaN;
  },
  rejectArrays: true,
  postMigrate(data) {
    const run = migrateStoredUnityCards(migrateRunCharacter(data));
    removeRetiredInventoryCards(run, ['ownedCards', 'usedPocket']);
    removeRetiredInventoryCards(run.battle?.run, ['ownedCards', 'usedPocket']);
    return run;
  },
  validate: normalizeRunSaveNumbers,
  toPublic: publicRun,
  backupRaw: (index, raw) => lockedWrite(index, () => {
    if (localStorage.getItem(RUN_KEY(index)) !== raw) return false;
    localStorage.setItem(CORRUPT_KEY(index), raw);
    return true;
  }),
});

const RunStorage = Object.freeze({
  key: RUN_KEY,
  corruptKey: CORRUPT_KEY,
  SAVE_VERSION,
  has(index) {
    try { return !!localStorage.getItem(RUN_KEY(index)); } catch { return false; }
  },
  read(index) {
    let raw;   // 不做冗余初始化：try 内必赋值，catch 直接 return（下方 == null 判断兼容 undefined）
    try { raw = localStorage.getItem(RUN_KEY(index)); } catch { return null; }
    return reader.parse(index, raw);
  },
  // List reads share validation/backup handling, without adopting a load or
  // advancing the active exploration's write baseline or generation.
  readSummary(index) {
    let raw;
    try { raw = localStorage.getItem(RUN_KEY(index)); } catch { return null; }
    return reader.parse(index, raw, {}, summarizeRun);
  },
  // 菜单/装载共用预检读取；只记录候选原串，不授予旧运行态覆盖权限。
  readForPreflight(index) {
    let raw;
    try { raw = localStorage.getItem(RUN_KEY(index)); }
    catch { reader.markIssue(index, 'readFailed'); return null; }
    const run = reader.parse(index, raw);
    // 候选绑定实际读取的原串，完整预检成功后才能 acceptLoad。
    if (run) loadCandidates.set(run, { index, raw });
    return run;
  },
  // 全预检成功后，loadGame 在任何运行态副作用前采纳同一对象对应的原串。
  acceptLoad(index, run) {
    const candidate = loadCandidates.get(run);
    if (!candidate || candidate.index !== index) return loadFailure('STALE_SLOT', '档位已更新，请重新载入');
    let raw;
    try { raw = localStorage.getItem(RUN_KEY(index)); }
    catch { return loadFailure('STORAGE_READ_FAILED', '无法读取档位，请重试'); }
    if (raw !== candidate.raw) return loadFailure('STALE_SLOT', '档位已更新，请重新载入');
    let source;
    try { source = sourceFromRaw(index, raw); }
    catch { return loadFailure('INVALID_STATE', '对局身份无效，原存档已保留'); }
    advanceWriteGeneration(index);
    writeBaseline.set(index, raw);
    writeIssues.delete(index);
    candidate.source = source;
    return { ok: true };
  },
  /** @returns {WriteSourceResult} */
  acceptedSource(index, run) {
    const candidate = loadCandidates.get(run);
    return candidate?.index === index && candidate.source ? { ok: true, source: candidate.source } : sourceFailure();
  },
  /** @param {number} index @param {RunSource} source @returns {WriteSourceResult} */
  validateSource(index, source) {
    return runSources.get(source)?.index === index ? { ok: true, source } : sourceFailure();
  },
  /** @param {number} index @param {Record<string,unknown>} snapshot @param {import('./battle-settlement.commands.types.js').BattleSettlementRunIdentity} identity @returns {WriteSourceResult} */
  snapshotSource(index, snapshot, identity) {
    if (!validRunIdentity(identity)) return sourceFailure();
    try {
      const next = structuredClone(snapshot);
      next.version = SAVE_VERSION;
      next._r2 = { runId: identity.runId, revision: identity.revision };
      const raw = JSON.stringify(next);
      if (localStorage.getItem(RUN_KEY(index)) !== raw) return sourceFailure();
      return { ok: true, source: sourceFromRaw(index, raw) };
    } catch { return sourceFailure('STORAGE', '无法确认对局来源，请重新载入档位后继续'); }
  },
  // 兼容既有显式读取调用（含空档基线）；生产恢复走预检/采纳两步。
  readForLoad(index) {
    advanceWriteGeneration(index);
    const run = this.read(index);
    try { const raw = localStorage.getItem(RUN_KEY(index)); if (run || raw === null) writeBaseline.set(index, raw); else writeBaseline.delete(index); }
    catch { writeBaseline.delete(index); }
    writeIssues.delete(index);
    return run;
  },
  loadIssueMessage(index) {
    try { return reader.validationIssue(index, localStorage.getItem(RUN_KEY(index)))?.message || null; }
    catch { reader.markIssue(index, 'readFailed'); return null; }
  },
  lastWriteIssue(index) { return writeIssues.get(index) || null; },
  // 坏档处理：原串备份到 corrupt 键后返回 null（原键不动，由玩家决定是否覆盖重开）
  _corrupt(index, raw) { return reader.markCorrupt(index, raw); },
  // 读档异常原因：null=正常；'corrupt'=坏档原键保留（备份尽力）；'tooNew'=版本过新已拒读
  issue(index) { return reader.issue(index); },
  // R6 只读身份窄口：不迁移、不写回、不为旧档创建 runId。
  // 领域模块用它关联同一探索中的永久提交；私有 _r2 不进入 publicRun。
  // identity memo（10-02 审计 B-1）：结算链一次胜利最多重复 parse 13 次大 payload 只为取 _r2；
  // 以原串为键缓存 identity 结果——同 raw 必然同 identity，语义零变化，写侧天然失效（raw 变即 miss）。
  readIdentity(index) {
    if (!Number.isInteger(index) || index < 1 || index > SLOT_COUNT) return Object.freeze({ ok: false, code: 'INVALID_ARGUMENT', message: '档位必须是 1～5' });
    if (txPending(index)) return Object.freeze({ ok: false, code: 'RECOVERY_REQUIRED', message: '该档位存在待恢复事务' });
    let raw;
    try { raw = localStorage.getItem(RUN_KEY(index)); }
    catch { return Object.freeze({ ok: false, code: 'STORAGE_READ_FAILED', message: '无法读取对局身份，请重试' }); }
    const cached = cachedRunIdentity(index, raw);
    if (cached) return cached;
    let data;
    try { data = JSON.parse(raw || 'null'); }
    catch { return Object.freeze({ ok: false, code: 'RUN_UNREADABLE', message: '对局存档无法读取' }); }
    if (!data || typeof data !== 'object' || !Number.isInteger(data.version) || data.version < 1 || data.version > SAVE_VERSION) {
      return Object.freeze({ ok: false, code: 'INVALID_STATE', message: '对局存档版本或结构无效' });
    }
    const identity = data._r2;
    if (!validRunIdentity(identity)) {
      return Object.freeze({ ok: false, code: 'INVALID_STATE', message: '对局缺少稳定探索身份' });
    }
    return rememberRunIdentity(index, raw, identity);
  },
  write(index, value) {
    const generation = writeGenerations.get(index) || 0;
    let snapshot;
    try { snapshot = structuredClone(value); } catch { writeIssues.set(index, 'STORAGE'); return Promise.resolve(false); }
    return lockedWrite(index, lease => {
      if ((writeGenerations.get(index) || 0) !== generation) { writeIssues.set(index, 'STALE_SLOT'); return false; }
      return this._writeLocked(index, snapshot, lease);
    });
  },
  _writeLocked(index, value, lease) {
    return this._writeBody(index, value, lease);
  },
  /** @param {number} index @param {Record<string,unknown>} value @param {import('./battle-settlement.commands.types.js').WriteSourceHooks} hooks @returns {Promise<WriteSourceResult>} */
  writeWithSource(index, value, hooks) {
    const generation = writeGenerations.get(index) || 0;
    let snapshot;
    try { snapshot = structuredClone(value); }
    catch { writeIssues.set(index, 'STORAGE'); return Promise.resolve(sourceFailure('STORAGE')); }
    const task = withSlotWriteLock(index, lease => {
      const reject = failure => { writeIssues.set(index, failure.code); return failure; };
      if ((writeGenerations.get(index) || 0) !== generation) return reject(sourceFailure('STALE_SLOT'));
      /** @type {WriteSourceResult} */
      let admitted;
      try { admitted = hooks.beforeWrite(); }
      catch { return reject(sourceFailure('INVALID_STATE', '无法确认保存来源，请重新载入档位后继续')); }
      if (!admitted || admitted.ok !== true) return reject(admitted || sourceFailure());
      const proof = runSources.get(admitted.source);
      if (!proof || proof.index !== index) return reject(sourceFailure());
      const written = { source: admitted.source };
      const ok = this._writeBody(index, snapshot, lease, proof, source => { written.source = source; });
      if (!ok) return sourceFailure(writeIssues.get(index) || 'STORAGE');
      // A committed write remains successful even if a caller's notification throws.
      try { hooks.onWritten(written.source); } catch (error) { console.error('[save] source notification failed', error); }
      /** @type {WriteSourceResult} */
      const success = { ok: true, source: written.source };
      return success;
    }).then(result => {
      if (result.ok === false) { writeIssues.set(index, result.code); return sourceFailure(result.code, result.message); }
      return result.value;
    });
    rememberWrite(task.then(result => result.ok));
    return task;
  },
  /** @param {number} index @param {Record<string,unknown>} value @param {Parameters<typeof assertSlotWriteLease>[0]} lease
   * @param {{index:number,raw:string}|null} [proof] @param {((source:RunSource)=>void)|null} [onSource] */
  _writeBody(index, value, lease, proof = null, onSource = null) {
    assertSlotWriteLease(lease, index);
    if (txPending(index)) { writeIssues.set(index, 'RECOVERY_REQUIRED'); return false; }
    try {
      if (readPendingLegacyRun(index)) { writeIssues.set(index, 'LEGACY_PENDING'); return false; }
      const hasBaseline = writeBaseline.has(index);
      const expectedRaw = writeBaseline.get(index);
      const currentRaw = localStorage.getItem(RUN_KEY(index));
      if (proof && currentRaw !== proof.raw) { writeIssues.set(index, 'STALE_RUN'); return false; }
      if (hasBaseline && currentRaw !== expectedRaw) { writeIssues.set(index, 'STALE_SLOT'); return false; }
      if (!hasBaseline && currentRaw !== null) {
        // 新开档从列表页进入时可能没有读档基线；若现代对局已存在，
        // 不允许无基线覆盖既有主串；合法旧档需先显式装载再升级身份。
        writeIssues.set(index, 'STALE_SLOT'); return false;
      }
      const stored = currentRaw === null ? null : JSON.parse(currentRaw);
      const hasIdentity = stored !== null && Object.hasOwn(stored, '_r2');
      const identity = hasIdentity ? stored._r2 : null;
      if (hasIdentity && !validRunIdentity(identity)) { writeIssues.set(index, 'INVALID_STATE'); return false; }
      const revision = hasIdentity ? nextRevision(identity.revision) : 0;
      if (revision === null) { writeIssues.set(index, 'REVISION_EXHAUSTED'); return false; }
      const nextIdentity = { runId: hasIdentity ? identity.runId : newRunId(index), revision };
      const next = { ...value, _r2: nextIdentity, version: SAVE_VERSION };
      const serializesIdentity = !('toJSON' in next);
      const nextRaw = JSON.stringify(next);
      const serialized = JSON.parse(nextRaw);
      const exactIdentity = serialized?._r2;
      if (serialized?.version !== SAVE_VERSION || !validRunIdentity(exactIdentity) || exactIdentity.runId !== nextIdentity.runId || exactIdentity.revision !== nextIdentity.revision) {
        writeIssues.set(index, 'INVALID_STATE'); return false;
      }
      // 覆盖前把当前好档原串转存 prev 键（尽力而为：失败不影响本次主写）
      if (currentRaw) { try { localStorage.setItem(PREV_KEY(index), currentRaw); } catch { /* 尽力而为 */ } }
      // 空主键表示新对局：旧终局/中断清理留下的 prev 不得成为新局的回退来源。
      else localStorage.removeItem(PREV_KEY(index));
      localStorage.setItem(RUN_KEY(index), nextRaw);
      writeBaseline.set(index, nextRaw);
      // Reuse only an identity represented exactly by the successful write.
      if (serializesIdentity && validRunIdentity(nextIdentity)) rememberRunIdentity(index, nextRaw, nextIdentity);
      else identityMemo.delete(index);
      writeIssues.delete(index);
      reader.invalidate(index);
      try { localStorage.removeItem(CORRUPT_KEY(index)); } catch { /* 无关紧要 */ }
      if (onSource) onSource(sourceFromRaw(index, nextRaw));
      return true;
    } catch { writeIssues.set(index, 'STORAGE'); return false; }
  },
  remove(index) {
    return lockedWrite(index, lease => this._removeLocked(index, lease));
  },
  _removeLocked(index, lease, { includePendingLegacy = false } = {}) {
    assertSlotWriteLease(lease, index);
    if (txPending(index)) return false;
    try {
      // Existing modern slot1 already owns this source under migration's precedence.
      // Retire it first so terminal removal cannot resurrect a leftover legacy run.
      if (index === 1 && (localStorage.getItem(RUN_KEY(index)) || includePendingLegacy) &&
          localStorage.getItem(OLD_SAVE_KEY) !== null) localStorage.removeItem(OLD_SAVE_KEY);
      localStorage.removeItem(RUN_KEY(index));
      advanceWriteGeneration(index);
      identityMemo.delete(index);
      localStorage.removeItem(CORRUPT_KEY(index));
      try { localStorage.removeItem(PREV_KEY(index)); } catch { /* 尽力而为，不悬挂 */ }
    } catch { writeIssues.set(index, 'STORAGE'); return false; }
    reader.invalidate(index);
    writeBaseline.delete(index);
    writeIssues.delete(index);
    return true;
  },
  _invalidate(index) {
    advanceWriteGeneration(index);
    reader.invalidate(index);
    writeIssues.delete(index);
    // 仅事务恢复会调用此入口；恢复已按事务 revision 校验并提交，
    // 因而本标签可将后续写入基线推进到事务后的持久状态。
    let raw;
    try { raw = localStorage.getItem(RUN_KEY(index)); writeBaseline.set(index, raw); }
    catch { writeBaseline.delete(index); return; }
    // Backup cleanup must use the same lease as every ordinary write.
    lockedWrite(index, () => {
      try {
        const currentRaw = localStorage.getItem(RUN_KEY(index)), previous = localStorage.getItem(PREV_KEY(index));
        const currentId = currentRaw === null ? null : readStoredRunIdentity(index, currentRaw)?.runId;
        const previousId = previous === null ? null : readStoredRunIdentity(index, previous)?.runId;
        if (currentRaw === null || (currentId && previousId !== currentId)) localStorage.removeItem(PREV_KEY(index));
      } catch { /* 备份清理尽力而为，保留已确认的主档写基线 */ }
    });
  },
  invalidateForReplacement(index) {
    advanceWriteGeneration(index);
    reader.invalidate(index); writeBaseline.delete(index); writeIssues.delete(index); identityMemo.delete(index);
  },
  async flushWrites() {
    let ok = true;
    while (pendingWrites.size) ok = (await Promise.all([...pendingWrites])).every(value => value !== false) && ok;
    return { ok };
  },
  previousCandidate(index, validate) {
    try {
      const mainRaw = localStorage.getItem(RUN_KEY(index));
      const previousRaw = localStorage.getItem(PREV_KEY(index));
      if (!previousRaw || previousRaw === mainRaw || txPending(index)) return loadFailure('NO_VALID_BACKUP', '没有可恢复的上一有效检查点');
      let current = null;
      try { current = mainRaw == null ? null : JSON.parse(mainRaw); } catch { /* malformed primary may recover */ }
      if (current?.version > SAVE_VERSION) return loadFailure('RUN_TOO_NEW', '当前档来自更新版本，请使用兼容版本读取');
      const previous = reader.parse(index, previousRaw, { backupCorrupt: false });
      reader.invalidate(index);
      if (!previous) return loadFailure('NO_VALID_BACKUP', '上一检查点也无法读取');
      const checked = validate({ ...previous, _r2: JSON.parse(previousRaw)?._r2 });
      if (!checked.ok) return checked;
      return { ok: true, value: { mainRaw, previousRaw, savedAt: previous.savedAt || 0, elapsed: previous.elapsed || 0 } };
    } catch { return loadFailure('STORAGE_READ_FAILED', '无法读取检查点；原档已保留'); }
  },
  restorePrevious(index, candidate, validate) {
    return lockedWrite(index, () => {
      const checked = this.previousCandidate(index, validate);
      if (!checked.ok || !candidate || checked.value.mainRaw !== candidate.mainRaw || checked.value.previousRaw !== candidate.previousRaw) {
        writeIssues.set(index, 'STALE_SLOT'); return false;
      }
      try {
        if (candidate.mainRaw != null) {
          localStorage.setItem(CORRUPT_KEY(index), candidate.mainRaw);
          localStorage.setItem(`sdt-run-${index}-preserved`, candidate.mainRaw);
        }
        localStorage.setItem(RUN_KEY(index), candidate.previousRaw);
        advanceWriteGeneration(index);
        identityMemo.delete(index);
        reader.invalidate(index); writeBaseline.delete(index); writeIssues.delete(index);
        return true;
      } catch { writeIssues.set(index, 'STORAGE'); return false; }
    });
  },
  migrateLegacy() {
    return lockedWrite(1, () => {
    try {
      const old = localStorage.getItem(OLD_SAVE_KEY);
      if (old && txPending(1)) return false;
      if (old && !localStorage.getItem(RUN_KEY(1))) localStorage.setItem(RUN_KEY(1), old);
      localStorage.removeItem(OLD_SAVE_KEY);
      reader.invalidateAll();
      return true;
    } catch { return false; }
    });
  },
});

export { RUN_KEY, RunStorage, SAVE_VERSION, SLOT_COUNT, TX_KEY, txPending, readPendingLegacyRun };
