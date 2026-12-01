import { removeRetiredInventoryCards } from '../cards/card-compatibility.js';
import { migrateStoredUnityCards } from '../cards/stored-unity-card-revision.js';
import { sdtDefine } from '../core/sdt-facade.js';
import { createBaseState as def, normalizeBaseState as adopt } from './base-state.js';
import { validateBaseSaveNumbers } from './base-save-validation.js';

import { Random } from '../core/random.js';
import { characterFor } from '../core/characters.js';
import { planCountDebit } from '../core/stack-count-arithmetic.js';
import { DATA } from '../core/data-loader.js';
import { RUN_KEY, SLOT_COUNT, txPending, readPendingLegacyRun } from './game.storage.js';
import { createVersionedSlotReader } from './versioned-slot-reader.js';
import { commitBaseMutation } from './base-mutation.js';
import { createBaseEconomy } from './base-economy.js';
import { createBaseProgressionCommands } from './base-progression.commands.js';
import { createBaseDepartureCommands, departureStackKey } from './base-departure.commands.js';
import { createBasePetEggCommands } from './base-pet-egg.commands.js';
import { createBaseElapsedCommands } from './base-elapsed.commands.js';
import { createBaseMetaCommands } from './base-meta.commands.js';
import { isCollectionProtected as collectionProtection } from './collection-protection.js';
import { fishingRewardsLeft, isFishingReward } from './courtyard-fishing-rules.js';
import { stashSalePrice } from './stash-sale-price.js';
import { sameStoredCard, storedCardVariant } from './stored-card-identity.js';
import { assertSlotWriteLease, withSlotWriteLock } from './slot-write-lock.js';
import { fail } from './commands.shared.js';
import { metadataRevision, nextRevision } from './transaction-revision.js';

const resetSaveToken = Symbol('reset base');

  const SLOT_KEY = (i) => 'sdt-base-v2-slot' + i;
  const LEGACY_KEY = 'sdt-base-v1';   // 旧版全局基地（v0.20 及之前），启动时迁移
  // 坏档备份键：解析失败时原串转存于此（基地是跨局数据，损坏比对局档更严重）
  const CORRUPT_KEY = (i) => 'sdt-base-' + i + '-corrupt';
  const PRESERVED_KEY = i => `sdt-base-${i}-preserved`;
  // 基地 schema 版本：破坏性变更时 +1 并在 BASE_MIGRATIONS 补纯函数迁移
  const BASE_VERSION = 2;
  const BASE_MIGRATIONS = {
    // 0→1：首个显式版本，字段缺省由 mergeDef/adopt 兜底，盖章即可
    // 1→2：保险升级改为宠物升级（2026-09-09 需求#2）——旧 safeUp 折算成初始宠物旺财的等级
    1: (s) => {
      s.pets = (s.pets && typeof s.pets === 'object') ? s.pets : {};
      if (!Object.keys(s.pets).length) {
        // 迁移必须可重复；历史数据没有获得时间时使用稳定哨兵值，不能每次读取写入新时间。
        s.pets.dog = { lv: Math.max(1, Math.min(5, 1 + (s.safeUp || 0))), ts: 0 };
      }
      if (!s.petSel || !s.pets[s.petSel]) s.petSel = Object.keys(s.pets)[0] || 'dog';
      return s;
    },
  };

  // ---------- 宠物（2026-09-09 需求 #2/#4/#14）----------
  // 初始宠物旺财进入基地自动获得；其余只能用宠物蛋 + 50 币在仓库孵化（随机、不重复）。
  // effect 字段在「携带」该宠物时生效（见 game.session newRun / chests / shop / safeCap）。
  // 数据外置 game/data/pets.json（2026-09-11 架构批次 2：中央数据源）。
  const PET_EGG_ID = DATA.pets.eggId;
  const HATCH_COST = DATA.pets.hatchCost;          // 孵化消耗的储备币
  const PET_LEVEL_MAX = DATA.pets.levelMax;
  const PET_UP_COSTS = DATA.pets.upCosts;          // 升到 Lv.2/3/4/5 各需的口粮（递增）
  const PETS = DATA.pets.list;
  const petById = (id) => PETS.find(p => p.id === id) || null;
  const petLevel = (id) => Math.max(1, Math.min(PET_LEVEL_MAX, (data.pets[id] && data.pets[id].lv) || 1));
  const ownedPets = () => Object.keys(data.pets || {});
  // 当前携带的宠物（出发后各效果按此生效）；没有宠物时返回 null
  const carriedPet = () => petById(data.petSel) || null;
  // 读档异常（档位 -> 'corrupt' | 'tooNew' | 'readFailed'）由 reader 统一维护，供 UI 查询
  const rules = () => window.SDT.MAP.rules;
  // 基地成长接音（迭代评审 09-20）：升级成功=levelup；base.js 无 UI/Sound 静态导入，
  // 循 window.SDT 晚读惯例（同 :41 MAP），失败分支不播 deny（调用层 UI 已有 deny 职责）
  const playBaseSound = event => {
    // Optional feedback runs after persistence; it cannot turn a committed operation into a failure.
    try { window.SDT?.Sound?.sfx?.(event); } catch { /* sound unavailable */ }
  };
  // 「初始攻击」初始牌：能进消耗区（对局中复原用），但永远不入卡牌仓库
  const isSha = (card) => !!card && (card.id === 'starter-attack' ||
    (card.id === undefined && card.name === '初始攻击'));

  let slot = null;      // 当前游玩的档位（1..5）；标题界面未选档时为 null
  let data = def();
  let selectionGeneration = 0;
  let checkpointVersion = 0;
  let savedCheckpointVersion = 0;
  let activeWriteLease = null;
  const pendingWrites = new Set();

  function physicalWrite(i, key, value, lease = activeWriteLease) {
    assertSlotWriteLease(lease, i);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }

  function rememberWrite(promise) {
    pendingWrites.add(promise);
    promise.finally(() => pendingWrites.delete(promise));
    return promise;
  }

  async function flushWrites() {
    let ok = true;
    while (pendingWrites.size) {
      const results = await Promise.all([...pendingWrites]);
      ok &&= results.every(result => result !== false && result?.persisted !== false && result?.ok !== false);
    }
    return { ok };
  }

  // peek 指纹缓存（2026-09-08 性能，管线现居 versioned-slot-reader.js）：选档页每次打开
  // peek×5，基地档含全量卡牌/收藏数据，逐槽 JSON.parse 不便宜。raw 串指纹失配自动
  // 重解析，绕过 write 直写 localStorage（旧代码/另一标签页）也不会读到脏缓存。
  // 2026-09-28 代码线收敛：管线骨架（缓存/版本门/迁移/坏档备份）上移到
  // versioned-slot-reader.js，这里只注入基地档历史语义（宽松版本解析、放行数组顶层、
  // 克隆出口后由 adopt 规范化）；issue 标记随之改按 run 侧语义在可读路径清除，
  // 修复「坏档被外部修复后 issue 粘滞、阻塞 save」的旧缺陷。
  // 标签页所见的基地原始串。普通 save 以原始串做乐观并发检查，
  // 避免旧内存状态把另一标签页已保存的进度覆盖。
  const writeBaseline = new Map();
  // 选档页确认为空的基地槽快照；newSlot/reset 时防止基于过期空槽判断清空新档。
  const emptySlotObservation = new Map();

  const reader = createVersionedSlotReader({
    logTag: '[base]',
    maxVersion: BASE_VERSION,
    migrations: BASE_MIGRATIONS,
    corruptKeyFor: CORRUPT_KEY,
    versionOf: (d) => +d.version || 0,
    rejectArrays: false,
    postMigrate: data => removeRetiredInventoryCards(migrateStoredUnityCards(data), ['stash', 'pocket']),
    validate: validateBaseSaveNumbers,
    // 持久快照仅归缓存所有；预览、装载及命令读取各取得独立副本。
    toPublic: structuredClone,
    backupRaw: (i, raw) => {
      const backup = () => {
        if (localStorage.getItem(SLOT_KEY(i)) !== raw) return false;
        physicalWrite(i, CORRUPT_KEY(i), raw);
        return true;
      };
      if (activeWriteLease) {
        try { return backup(); } catch { return false; }
      }
      return rememberWrite(withSlotWriteLock(i, lease => {
        activeWriteLease = lease;
        try { return backup(); } finally { activeWriteLease = null; }
      }).then(result => result.ok && result.value));
    },
  });

  function pendingLegacyTarget(i, baseRaw) {
    try {
      if (readPendingLegacyRun(i)) return 'legacyPending';
      if (baseRaw === undefined) baseRaw = localStorage.getItem(SLOT_KEY(i));
      if (baseRaw !== null) return null;
      const runRaw = localStorage.getItem(RUN_KEY(i));
      if (i !== 1 && !runRaw) return null;
      if (!localStorage.getItem(LEGACY_KEY)) return null;
      if (runRaw) return 'legacyPending';
      for (let target = 2; target <= SLOT_COUNT; target++) {
        if (localStorage.getItem(RUN_KEY(target))) return null;
      }
      return 'legacyPending';
    } catch { return 'readFailed'; }
  }

  function readSlot(i) {
    let raw;
    try { raw = localStorage.getItem(SLOT_KEY(i)); }
    catch { reader.markIssue(i, 'readFailed'); return null; }
    const pending = pendingLegacyTarget(i, raw);
    if (pending) { reader.markIssue(i, pending); return null; }
    return { raw, value: reader.parse(i, raw) };
  }
  function parseRaw(i) { return readSlot(i)?.value || null; }
  function issue(i) {
    const pending = pendingLegacyTarget(i);
    if (pending) return pending;
    if (reader.issue(i) === 'legacyPending') reader.clearIssue(i);
    return reader.issue(i);
  }

  // 启动迁移：旧全局基地 → 每一个已有对局存档的档位（都没有则给档位 1）
  async function migrateLegacy(existingSlots) {
    try {
      const legacy = localStorage.getItem(LEGACY_KEY);
      if (!legacy) return true;
      const targets = (Array.isArray(existingSlots) && existingSlots.length) ? existingSlots : [1];
      for (const i of targets) {
        const result = await withSlotWriteLock(i, lease => {
          if (txPending(i)) return false;
          if (!localStorage.getItem(SLOT_KEY(i))) physicalWrite(i, SLOT_KEY(i), legacy, lease);
          return true;
        });
        if (!result.ok || !result.value) return false;
      }
      const cleaned = await withSlotWriteLock(targets[0], lease => {
        if (localStorage.getItem(LEGACY_KEY) !== legacy) return false;
        physicalWrite(targets[0], LEGACY_KEY, null, lease);
        return true;
      });
      return cleaned.ok && cleaned.value;
    } catch { return false; }
  }

  // 进入档位：加载该档独立的基地数据（没有则用初始值 = 新档案）
  function use(s) {
    selectionGeneration++;
    checkpointVersion = savedCheckpointVersion = 0;
    slot = s;
    const found = readSlot(s);
    // 装载与写基线使用同一次读取；读取失败不能获得空档的写权限。
    if (found) writeBaseline.set(s, found.raw);
    else writeBaseline.delete(s);
    data = found?.value ? adopt(found.value) : def();
    ensureStarterPet();
    return data;
  }

  // 初始宠物「旺财」进入基地自动获得（需求 #4）；老档迁移也走这里兜底
  function ensureStarterPet() {
    if (!data.pets || typeof data.pets !== 'object') data.pets = {};
    if (!data.pets.dog) data.pets.dog = { lv: 1, ts: Date.now() };
    if (!data.petSel || !data.pets[data.petSel]) data.petSel = 'dog';
  }

  // 写失败警示去重（迭代评审 09-20 G-P1）：失败连击只提示一次，成功即复位——
  // 玩家腾出存储空间后的下一次失败会立即再报（有「已恢复」信号）
  let saveWarned = false;
  function save(candidate = data, snapshot = candidate, includedCheckpointVersion = checkpointVersion, allowLegacyReplacement = false, replacementToken = null) {
    if (!slot) return true;   // 未选档不落盘（标题界面的数据只读）
    try { assertSlotWriteLease(activeWriteLease, slot); } catch { return false; }
    if (txPending(slot)) return false;
    // 显式重开仅在本次同步保存中允许替换待迁移基地。
    if (!allowLegacyReplacement && pendingLegacyTarget(slot)) return false;
    // 损坏档／未来版本只允许显式 reset 覆盖，普通旧流程不得把兜底默认值写回原键。
    if (reader.issue(slot)) return false;
    // 失败装载后的 peek/命令预读可清除 issue，但没有采纳运行态，仍不能保存兜底值。
    if (!writeBaseline.has(slot)) return false;
    try {
      const currentRaw = localStorage.getItem(SLOT_KEY(slot));
      if (writeBaseline.has(slot) && currentRaw !== writeBaseline.get(slot)) {
        if (!saveWarned) {
          saveWarned = true;
          try { if (window.SDT && window.SDT.UI) window.SDT.UI.log('[[icon:cross]] 基地存档已被其他标签页更新，请重新载入档位后继续', 'warn'); } catch { /* 门面未就绪 */ }
        }
        return false;
      }
      if (!validateBaseSaveNumbers(candidate).ok || !validateBaseSaveNumbers(snapshot).ok) return false;
      const replacing = replacementToken === resetSaveToken && candidate === data && snapshot === candidate;
      const durable = replacing ? { ok: true, value: 0 } : durableRevision(currentRaw);
      if (!durable.ok || (!replacing && (metadataRevision(candidate) !== durable.value || metadataRevision(snapshot) !== durable.value))) return false;
      const revision = nextRevision(durable.value);
      if (revision === null) {
        if (!saveWarned) {
          saveWarned = true;
          try { window.SDT?.UI?.log('[[icon:cross]] 事务版本已达到当前精确写入范围，原存档已保留', 'warn'); } catch { /* 门面未就绪 */ }
        }
        return false;
      }
      const next = { ...snapshot, version: BASE_VERSION,
        _m01: { ...(snapshot._m01 || {}), revision, requests: { ...((snapshot._m01 && snapshot._m01.requests) || {}) } } };
      const raw = JSON.stringify(next);
      const serialized = JSON.parse(raw);
      if (serialized?.version !== BASE_VERSION || metadataRevision(serialized) !== revision) return false;
      physicalWrite(slot, SLOT_KEY(slot), raw);
      writeBaseline.set(slot, raw);
      data = candidate;
      data.version = BASE_VERSION;
      data._m01 = next._m01;
      savedCheckpointVersion = includedCheckpointVersion;
      reader.poke(slot, raw, JSON.parse(raw));
      reader.clearIssue(slot);
      saveWarned = false;
      try { physicalWrite(slot, CORRUPT_KEY(slot), null); } catch { /* 无关紧要 */ }
      return true;
    } catch {
      // 写失败不再静默：仓库配额满时玩家以为卡牌已入库，重开档无声丢失。
      // base.js 无 UI 静态导入，循 window.SDT 晚读惯例（同 rules()）
      if (!saveWarned) {
        saveWarned = true;
        try { if (window.SDT && window.SDT.UI) window.SDT.UI.log('[[icon:cross]] 基地存档写入失败（存储空间可能已满），入库/升级可能未保存', 'warn'); } catch { /* 门面未就绪 */ }
      }
      return false;
    }
  }

  // 普通游玩时间保持旧checkpoint策略：先推进Base内存，再尝试保存；失败由
  // 命令结果显式标记，后续Base保存可落盘该值。此操作不属于跨档journal原子事务。
  function persistPlaySeconds(next, checkpoint = null) {
    data.stats.playSeconds = next;
    if (checkpoint) data.stats.playTimeCheckpoint = checkpoint;
    if (!slot) return false;
    return save();
  }
  const elapsedCommands = createBaseElapsedCommands({ read: () => data, persistPlaySeconds });

  // 旧同步接口保留返回口径；所有资源变更先在草稿上完成，保存失败不污染运行态。
  /** @template T, F @overload @param {(draft: typeof data) => T} prepare @param {F} failure @returns {T | F} */
  /** @template T @overload @param {(draft: typeof data) => T} prepare @returns {T | false} */
  /** @param {(draft: typeof data) => unknown} prepare @param {unknown} [failure] */
  function mutate(prepare, failure = false) {
    if (!slot) return failure;
    const result = commitBaseMutation(data, prepare, save);
    return result.ok ? result.value : failure;
  }

  // Pet-egg counters retain their checkpoint contract: a failed durable write
  // advances only the relevant in-memory field and does not weaken mutate.
  /** @param {'eggPity'|'eggBattles'} field @param {number} next */
  function persistEggCounter(field, next) {
    if (!slot) {
      data[field] = next;
      return false;
    }
    const saved = mutate(draft => { draft[field] = next; return true; }, false);
    if (saved === true) return true;
    data[field] = next;
    return false;
  }
  const petEggCommands = createBasePetEggCommands({
    read: () => data,
    persistPity: next => persistEggCounter('eggPity', next),
    persistBattles: next => persistEggCounter('eggBattles', next),
  });

  // Meta 进度端口（2026-09-29 收敛）：战斗统计/熟练度/收藏回填的规则在草稿上准备，
  // 保存成功才替换运行态；失败时同一规则在运行态补应用一次（仅内存推进，persisted:false）。
  // 局内/战斗中调用频繁，与 elapsed/pet-egg 同属 checkpoint 旧语义家族。
  function persistMetaProgress(prepare) {
    if (!slot) return { value: prepare(data), persisted: false };
    const result = commitBaseMutation(data, prepare, save);
    if (result.ok) return { value: result.value, persisted: true };
    return { value: prepare(data), persisted: false };
  }
  function unlockAltarMemory(characterId, stage) {
    const character = characterFor(characterId);
    if (character?.id !== characterId || !Number.isInteger(stage) || stage < 1 || stage > 4) return false;
    const current = data.altarMemories[characterId] || 0;
    if (stage <= current) return true;
    if (stage !== current + 1) return false;
    return mutate(draft => {
      draft.altarMemories[characterId] = stage;
      return true;
    });
  }

  const metaCommands = createBaseMetaCommands({ read: () => data, persistProgress: persistMetaProgress });
  function recordNestBoss(name) {
    const result = persistMetaProgress(draft => {
      const kills = draft.stats.nestBossKills ||= [];
      if (!name || kills.includes(name)) return false;
      kills.push(name);
      return true;
    });
    return { changed: result.value, persisted: result.persisted };
  }

  // 「卡牌是消耗品」一次性教学旗（2026-09-29 收敛，原 game.bag.settle teachAmmoOnce 直写）。
  // 旧语义：先内存推进再尝试保存——保存失败重试层依赖旗子只弹一次，故不做严格事务。
  function markAmmoTaught() {
    data.ammoTaught = true;
    if (!slot) return false;
    return save();
  }

  // 仓库收藏经验的容器兜底（原 meta.js onCollect 直改 data.collXp；仅内存初始化，
  // 持久化随下一次命令保存，同 ensureStarterPet 惯例）。
  function ensureCollXp() {
    if (!data.collXp || typeof data.collXp !== 'object') data.collXp = {};
  }

  // 术语迁移（2026-09-29 收敛，原 game.menu launch 直改仓库/口袋卡对象后保存）：
  // 能力卡更名与重复名修复逐字应用到仓库/口袋副本。旧语义=先内存后保存；
  // 迁移幂等，保存失败下次进档自动重跑。
  function applyStoredCardRenames() {
    const cards = (data.stash || []).concat(data.pocket || []).map(st => st.card);
    // 与原 game.menu 写法同口径：两个改名函数都要执行（不能短路），任一有改动才保存
    const abilityChanged = window.SDT.Cards.applyAbilityRename(cards);
    const duplicateChanged = window.SDT.Cards.applyDuplicateRenames(cards);
    const changed = abilityChanged || duplicateChanged;
    return { changed: !!changed, persisted: !changed || save() };
  }

  // 重开档位：基地回到初始状态（覆盖开新档 / 空档开新档时调用）
  // 新档案仓库预置 5 张随机卡牌（按稀有度权重抽取，不重复），让第一局就有牌可带
  function reset(s, { overwrite = false } = {}) {
    if (txPending(s)) return false;
    const pending = pendingLegacyTarget(s);
    if (pending === 'readFailed' || (pending && !overwrite)) return false;
    const previous = { slot, data, random: Random.snapshot(), issue: issue(s),
      baselinePresent: writeBaseline.has(s), baseline: writeBaseline.get(s), checkpointVersion, savedCheckpointVersion };
    try {
      const currentRaw = localStorage.getItem(SLOT_KEY(s));
      if (currentRaw !== null) {
        readSlot(s);
        if (issue(s)) {
          if (!overwrite) return false;
          // Explicit replacement still keeps the original bytes available to export.
          physicalWrite(s, PRESERVED_KEY(s), currentRaw);
        }
      }
      if (emptySlotObservation.has(s) && (currentRaw !== emptySlotObservation.get(s) || localStorage.getItem(RUN_KEY(s)) !== null)) {
        try { if (window.SDT && window.SDT.UI) window.SDT.UI.log('[[icon:cross]] 档位已在其他标签页创建，请返回选档重新进入', 'warn'); } catch { /* 门面未就绪 */ }
        return false;
      }
      writeBaseline.set(s, currentRaw);
    } catch { return false; }
    slot = s;
    reader.clearIssue(s); // reset 是玩家明确的新开档动作，允许覆盖先前不可读档。
    data = def();
    ensureStarterPet();
    seedStarterStash();
    const saved = save(data, data, checkpointVersion, overwrite, resetSaveToken);
    if (saved) { emptySlotObservation.delete(s); selectionGeneration++; checkpointVersion = savedCheckpointVersion = 0; }
    else {
      slot = previous.slot;
      data = previous.data;
      Random.restore(previous.random);
      checkpointVersion = previous.checkpointVersion;
      savedCheckpointVersion = previous.savedCheckpointVersion;
      if (previous.baselinePresent) writeBaseline.set(s, previous.baseline);
      else writeBaseline.delete(s);
      if (previous.issue) reader.markIssue(s, previous.issue);
    }
    return saved;
  }

  function seedStarterStash() {
    const C = window.SDT.Cards;
    if (!C || typeof C.all !== 'function') return;
    // 2026-09-19 老板拍板：新手预置 5 张只发武术/法术（招式开局，道具/装备/资源靠局内获取）
    const pool = C.all().filter(c =>
      c.rarity !== '衍生' && c.name !== '初始攻击' && C.isRandomObtainable(c) &&
      (c.type === '武术' || c.type === '法术'));
    if (!pool.length) return;
    const weights = C.SHOP_WEIGHTS ? Object.entries(C.SHOP_WEIGHTS) : null;
    const totalW = weights ? weights.reduce((a, b) => a + b[1], 0) : 0;
    const taken = new Set();
    let guard = 0;
    while (stashUsed() < 5 && guard++ < 200) {
      let card = null;
      if (weights) {
        for (let t = 0; t < 30 && !card; t++) {
          let roll = Random.random('card', 'reward') * totalW, rar = null;
          for (const [r, w] of weights) { roll -= w; if (roll <= 0) { rar = r; break; } }
          if (!rar) rar = weights[0][0];
          const sub = pool.filter(c => c.rarity === rar && !taken.has(c.id));
          if (sub.length) card = sub[Math.floor(Random.random('card', 'reward') * sub.length)];
        }
      }
      if (!card) {
        const sub = pool.filter(c => !taken.has(c.id));
        if (!sub.length) break;
        card = sub[Math.floor(Random.random('card', 'reward') * sub.length)];
      }
      taken.add(card.id);
      data.stash.push({ card: { ...card }, count: 1 });
    }
  }

  // 只读概览：读取某档位的基地数据但不切换当前档位（选档界面展示用）
  function peek(i) {
    const found = readSlot(i);
    if (found && found.raw === null) emptySlotObservation.set(i, null);
    else emptySlotObservation.delete(i);
    return found?.value ? adopt(found.value) : null;
  }

  // M01 命令门面的内部窄接口。领域/UI 不应直接调用；单键写成功后才替换当前内存。
  function _readForCommit(i) {
    const raw = parseRaw(i);
    return raw ? adopt(raw) : (issue(i) ? null : def());
  }
  function durableRevision(raw) {
    if (raw === null) return { ok: true, value: 0 };
    try {
      const stored = JSON.parse(raw);
      if (!stored || typeof stored !== 'object' || (Number(stored.version) || 0) > BASE_VERSION) return fail('RECOVERY_BLOCKED', '基地存档结构或版本无效');
      const revision = metadataRevision(stored);
      return revision === null ? fail('RECOVERY_BLOCKED', '基地事务元数据无效') : { ok: true, value: revision };
    } catch { return fail('RECOVERY_BLOCKED', '基地事务元数据无法读取'); }
  }
  function _preflightCommitRevision(i, expectedBaseRaw) {
    let raw;
    try { raw = localStorage.getItem(SLOT_KEY(i)); }
    catch { return fail('STORAGE_READ_FAILED', '无法读取基地事务版本', true); }
    if (raw !== expectedBaseRaw) return fail('STALE_REVISION', '基地原存档已变化');
    const durable = durableRevision(raw);
    if (!durable.ok) return durable;
    const checkpointPending = slot === i && checkpointVersion !== savedCheckpointVersion;
    if (checkpointPending) {
      if (!writeBaseline.has(i) || writeBaseline.get(i) !== raw || issue(i)) return fail('STALE_REVISION', '基地检查点来源已变化');
      if (metadataRevision(data) !== durable.value) return fail('STALE_REVISION', '基地检查点版本与原存档不一致');
    }
    return { ok: true, value: { revision: durable.value, checkpointPending } };
  }
  // Departure needs the same accepted raw baseline as save(), before preparing both keys.
  function _readDepartureBaseline(i) {
    if (slot !== i || issue(i) || !writeBaseline.has(i)) return { ok: false };
    try {
      const raw = localStorage.getItem(SLOT_KEY(i));
      return raw === writeBaseline.get(i) ? { ok: true, raw } : { ok: false };
    } catch { return { ok: false }; }
  }
  function _writeCommitted(i, next, lease) {
    assertSlotWriteLease(lease, i);
    if (slot === i && checkpointVersion !== savedCheckpointVersion) throw new Error('unsaved checkpoint must be flushed before replacing Base');
    if (txPending(i)) throw new Error('pending cross-key transaction');
    const numbers = validateBaseSaveNumbers(next);
    if (!numbers.ok) throw new RangeError(numbers.message);
    const durable = durableRevision(localStorage.getItem(SLOT_KEY(i)));
    if (!durable.ok) throw new Error('invalid durable base revision');
    const revision = nextRevision(durable.value);
    if (revision === null || metadataRevision(next) !== revision) throw new RangeError('base revision must be an exact successor');
    const normalized = adopt(next);
    normalized.version = BASE_VERSION;
    const raw = JSON.stringify(normalized);
    const serialized = JSON.parse(raw);
    if (serialized?.version !== BASE_VERSION || metadataRevision(serialized) !== revision) throw new RangeError('serialized base revision changed');
    physicalWrite(i, SLOT_KEY(i), raw, lease);
    writeBaseline.set(i, raw);
    reader.poke(i, raw, JSON.parse(raw));
    reader.clearIssue(i);
    try { physicalWrite(i, CORRUPT_KEY(i), null, lease); } catch { /* 无关紧要 */ }
    if (slot === i) data = normalized;
    return normalized;
  }
  // Prepared transactions read durable snapshots; flush newer in-memory facts before checking their revision.
  function _flushCheckpointForCommit(i, lease) {
    assertSlotWriteLease(lease, i);
    if (slot !== i || checkpointVersion === savedCheckpointVersion) return true;
    const previousLease = activeWriteLease;
    activeWriteLease = lease;
    try { return save(); } finally { activeWriteLease = previousLease; }
  }
  function _refreshExternal(i, { replacement = false } = {}) {
    if (replacement && slot === i) selectionGeneration++;
    reader.invalidate(i);
    const found = readSlot(i);
    if (found) writeBaseline.set(i, found.raw);
    else writeBaseline.delete(i);
    if ((found?.value || found?.raw === null) && slot === i) {
      data = found.value ? adopt(found.value) : def();
      if (found.raw === null) { ensureStarterPet(); if (!replacement) selectionGeneration++; }
      checkpointVersion = savedCheckpointVersion = 0;
    }
    return found?.value ? adopt(structuredClone(found.value)) : null;
  }

  // 删除某档位的基地数据
  function wipe(i) { if (txPending(i)) return false; try { physicalWrite(i, SLOT_KEY(i), null); return true; } catch { return false; } }
  function _wipeLocked(i, lease) {
    assertSlotWriteLease(lease, i);
    if (txPending(i)) return false;
    try { physicalWrite(i, SLOT_KEY(i), null, lease); emptySlotObservation.set(i, null); return true; } catch { return false; }
  }
  const hasSlot = (i) => { try { return !!localStorage.getItem(SLOT_KEY(i)); } catch { return false; } };

  // ---------- 卡背（v0.21） ----------
  const isBackUnlocked = (id) => !!(data.backs && data.backs[id]);
  function unlockBack(id) {
    if (data.backs?.[id]) return false;
    return mutate(draft => { (draft.backs ||= {})[id] = true; return true; });
  }
  function setBack(id) {
    if (!isBackUnlocked(id)) return false;
    return mutate(draft => { draft.backSel = id; return true; });
  }
  // 当前装备的卡背 id（异常时回退默认）
  const backSel = () => (isBackUnlocked(data.backSel) ? data.backSel : 'classic');

  // ---------- 容量与升级 ----------
  const bagCap = () => Math.min(rules().bagMax, rules().bagSize + data.bagUp);
  // 安全（保护）格容量：由「携带宠物」的等级决定（2026-09-09 需求 #2/#4）——
  // Lv.N 提供 safeStart+N-1 格（上限 6），小企鹅咕嘎额外 +2（范围 4-8）
  const safeCap = () => {
    const pet = carriedPet();
    const lv = pet ? petLevel(pet.id) : 1;
    const bonus = (pet && pet.effect && pet.effect.safeBonus) || 0;
    return Math.min(rules().safeMax, rules().safeStart + lv - 1) + bonus;
  };
  // 卡牌仓库容量：按张计（每张卡占 1 格容量），同名堆叠不省容量
  const stashCap = () => Math.min(rules().stashMax,
    rules().stashStart + data.stashUp * rules().stashUpgradeSlots);
  const stashUsed = () => (data.runes ? data.runes.length : 0) + data.stash.reduce((a, b) => a + (b.count || 0), 0);   // 符文也占仓库格（Item 17 龙巢）
  const stashRoom = () => Math.max(0, stashCap() - stashUsed());
  const canUpgradeBag = () => data.bagUp < rules().bagMax - rules().bagSize &&
    data.wood >= rules().bagUpgradeWood;
  // 保险升级改为宠物升级（需求 #2/#14）：每个宠物单独升级，口粮递增 2-3-4-5，上限 Lv.5
  const petUpCost = (id) => PET_UP_COSTS[Math.min(petLevel(id), PET_LEVEL_MAX) - 1];
  const canUpgradePet = (id) => !!data.pets[id] && petLevel(id) < PET_LEVEL_MAX &&
    data.rations >= petUpCost(id);
  const canUpgradeStash = () => stashCap() < rules().stashMax &&
    data.wood >= rules().stashUpgradeWood &&
    (stashCap() < (rules().stashRuneSlotFrom || 50) ||
      (data.runes || []).length >= (rules().stashRuneSlotCost || 2));

  function commitUpgrade(allowed, prepare) {
    if (!allowed) return false;
    const ok = mutate(draft => { prepare(draft); return true; });
    if (ok) playBaseSound('levelup');
    return ok;
  }

  function upgradeBag() {
    return commitUpgrade(canUpgradeBag(), draft => {
      draft.wood -= rules().bagUpgradeWood;
      draft.bagUp++;
    });
  }

  function upgradePet(id) {
    return commitUpgrade(canUpgradePet(id), draft => {
      draft.rations -= petUpCost(id);
      draft.pets[id].lv = petLevel(id) + 1;
    });
  }

  function upgradeStash() {
    return commitUpgrade(canUpgradeStash(), draft => {
      draft.wood -= rules().stashUpgradeWood;
      if (stashCap() >= (rules().stashRuneSlotFrom || 50)) {
        draft.runes.splice(0, rules().stashRuneSlotCost || 2);
      }
      draft.stashUp++;
    });
  }

  // 龙巢：符文背包升级（2 符文 + 5 币升级 1 格，10 → 25）
  function nestBagCap() { return 10 + (data.nestBagUp || 0); }
  function canUpgradeNestBag() { return nestBagCap() < 25 && (data.runes || []).length >= 2 && data.coins >= 5; }
  function upgradeNestBag() {
    return commitUpgrade(canUpgradeNestBag(), draft => {
      draft.runes.splice(0, 2);
      draft.coins -= 5;
      draft.nestBagUp = (draft.nestBagUp || 0) + 1;
    });
  }

  // ---------- 运回结算 ----------
  // 物资入库：只收木材/口粮（基地升级资源），其余物资按撤离战利品计分不落库
  function deposit(items) {
    return mutate(draft => {
      (items || []).forEach(it => {
        if (it.name === '木材') draft.wood += it.count || 1;
        else if (it.name === '口粮') draft.rations += it.count || 1;
      });
      return true;
    });
  }

  // 卡牌入库按稳定 ID 与 variant 合堆，防止同名卡相互替换。toPocket=true 进基地消耗区。
  // 「初始攻击」不进卡牌仓库；需求 #6：职业卡与初始牌不进消耗区（撤离回收时直接消散）。
  function depositCards(cards, toPocket) {
    return mutate(draft => { appendCards(draft, cards, toPocket); return true; });
  }

  // 只操作给定草稿，复原等复合操作不会嵌套落盘。
  function appendCards(draft, cards, toPocket) {
    const list = toPocket ? draft.pocket : draft.stash;
    (cards || []).forEach(c => {
      if (isSha(c.card)) return;
      if (toPocket && c.card.rarity === '职业') return;
      const stack = list.find(x => sameStoredCard(x, c));
      if (stack) stack.count += c.count || 1;
      else list.push({ card: { ...c.card }, count: c.count || 1, ...storedCardVariant(c) });
    });
  }

  function claimFishingReward(card) {
    if (!isFishingReward(card)) return { ok:false, msg:'这张卡不在钓鱼奖励池中' };
    const remaining = fishingRewardsLeft(data);
    if (!remaining) return { ok:false, msg:'本轮钓鱼奖励已领完' };
    if (!stashRoom()) return { ok:false, msg:'仓库已满，腾出一格后可领取' };
    const saved = mutate(draft => {
      appendCards(draft, [{ card, count:1 }], false);
      draft.fishingCaught = (draft.fishingCaught || 0) + 1;
      return true;
    });
    return saved ? { ok:true } : { ok:false, msg:'钓鱼奖励保存失败，请重试' };
  }

  function refreshFishingRewards() {
    if (!data.fishingCaught) return true;
    return mutate(draft => { draft.fishingCaught = 0; return true; });
  }

  // ---------- 消耗区复原（需求 #1/#11）：在仓库中使用钥匙，按稀有度计价 ----------
  // 古朴 1 / 稀有 2 / 史诗 3 / 传说 4；整堆复原 = 单张价 × 张数。钥匙不足则无法复原。
  const POCKET_KEY_COST = { '古朴': 1, '稀有': 2, '史诗': 3, '传说': 4 };
  const pocketKeyCost = (stack) => {
    if (!stack) return 0;
    const per = POCKET_KEY_COST[stack.card.rarity] || 1;
    return per * (stack.count || 1);
  };

  // 复原：消耗区 → 卡牌仓库（消耗数量不等的钥匙）。
  // 返回 true=成功；'sha'=初始牌无需入库（已销毁，每局自动重带）；
  // 'full'=仓库容量不足；'nokey'=钥匙不足（cost 里带所需数量）；false=无效序号
  function restore(i) {
    const stack = data.pocket[i];
    if (!stack) return false;
    if (isSha(stack.card)) {
      return mutate(draft => { draft.pocket.splice(i, 1); return 'sha'; });
    }
    const cost = pocketKeyCost(stack);
    if ((data.keys || 0) < cost) return { why: 'nokey', cost };
    const room = stashRoom();
    if (room < (stack.count || 1)) return 'full';
    return mutate(draft => {
      const [restored] = draft.pocket.splice(i, 1);
      draft.keys -= cost;
      appendCards(draft, [restored], false);
      return true;
    });
  }

  // ---------- 宠物操作（需求 #2/#4）----------
  // 携带宠物：出发携带效果与安全格数量随之切换
  function setPet(id) {
    if (!data.pets[id]) return false;
    return mutate(draft => { draft.petSel = id; return true; });
  }
  // 孵化：仓库中的 1 张宠物蛋 + 50 币 → 随机获得 1 只未拥有的宠物
  /** @returns {{ok: false, why: string} | {ok: true, pet: typeof PETS[number]}} */
  function hatchPet() {
    const i = data.stash.findIndex(x => x.card.id === PET_EGG_ID);
    if (i < 0) return { ok: false, why: 'noegg' };
    if ((data.coins || 0) < HATCH_COST) return { ok: false, why: 'poor' };
    const unowned = PETS.filter(p => !data.pets[p.id]);
    if (!unowned.length) return { ok: false, why: 'all' };
    const debit = planCountDebit(+data.stash[i].count, 1);
    if (!debit.ok) return { ok: false, why: 'save' };
    const pet = unowned[Math.floor(Random.random('pet', 'reward') * unowned.length)];
    const result = mutate(draft => {
      const stack = draft.stash[i];
      stack.count = debit.next;
      if (stack.count <= 0) draft.stash.splice(i, 1);
      draft.coins -= HATCH_COST;
      draft.pets[pet.id] = { lv: 1, ts: Date.now() };
      if (!draft.petSel) draft.petSel = pet.id;
      return { ok: /** @type {true} */ (true), pet };
    }, { ok: /** @type {false} */ (false), why: 'save' });
    if (result.ok) playBaseSound('eggHatch');
    return result;
  }

  // 按名从仓库取出 n 张（出发准备页选择携带时用）；返回实际取出的张数
  function takeStashCards(name, n) {
    const i = data.stash.findIndex(x => x.card.name === name);
    if (i < 0 || n <= 0) return 0;
    const stack = data.stash[i];
    const take = Math.min(n, stack.count || 0);
    const debit = planCountDebit(+stack.count, take);
    if (!debit.ok) return 0;
    return mutate(draft => {
      draft.stash[i].count = debit.next;
      if (draft.stash[i].count <= 0) draft.stash.splice(i, 1);
      return take;
    }, 0);
  }

  // ---------- 仓库物品操作：卖出 / 收藏 ----------
  // 材料卡判定（设计者 2026-09-08 定版）：资源类型中的 木材/口粮/钥匙 是「材料」——
  // 可在仓库直接使用折入真实物资，但不可卖出换币；货币类资源卡（金币/银币/钻石等）仍可出售。
  const MATERIAL_KINDS = [
    { re: /木材/, kind: 'wood', label: '木材', icon: 'wood' },
    { re: /口粮/, kind: 'rations', label: '口粮', icon: 'bread' },
    { re: /钥匙/, kind: 'keys', label: '钥匙', icon: 'key' },
  ];
  const baseMaterialRule = (card) => {
    const baseRules = card && card.rules && card.rules.base;
    if (baseRules && Object.prototype.hasOwnProperty.call(baseRules, 'material')) {
      const material = baseRules.material;
      const id = card.id || '<missing id>';
      const invalid = (reason) => { throw new Error(`Invalid base.material for card ${id}: ${reason}`); };
      if (!material || typeof material !== 'object' || Array.isArray(material)) invalid('material must be an object');
      if (!Object.prototype.hasOwnProperty.call(material, 'kind')) invalid('missing kind');
      if (!MATERIAL_KINDS.some(m => m.kind === material.kind)) invalid(`unknown kind ${String(material.kind)}`);
      if (!Object.prototype.hasOwnProperty.call(material, 'amount')) invalid('missing amount');
      if (!Number.isInteger(material.amount) || material.amount <= 0) invalid('amount must be a positive integer');
      if (card.type !== '资源') invalid('material rules require a resource card');
      return { present: true, value: material };
    }
    return { present: false, value: null };
  };
  const structuredMaterialAmount = (rule) => rule.amount;
  const materialInfo = (card) => {
    const structured = baseMaterialRule(card);
    if (structured.present) {
      return MATERIAL_KINDS.find(m => m.kind === structured.value.kind);
    }
    if (!card || card.type !== '资源') return null;
    return MATERIAL_KINDS.find(m => m.re.test(card.name || '')) || null;
  };
  // 每张卡折入的数量：描述「×N」优先，缺省 1
  const materialAmount = (card) => {
    const structured = baseMaterialRule(card);
    if (structured.present) return structuredMaterialAmount(structured.value);
    const m = String(card.desc || '').match(/×\s*(\d+)/);
    return m ? +m[1] : 1;
  };

  // 使用仓库材料卡：折入真实物资（木材/口粮/钥匙）。all = true 时整堆使用。
  /** @returns {{ok: boolean, why?: string, qty?: number, total?: number, label?: string, msg?: string}} */
  function useStashMaterial(name, all) {
    const i = data.stash.findIndex(x => x.card.name === name);
    if (i < 0) return { ok: false, why: 'empty' };
    const stack = data.stash[i];
    const info = materialInfo(stack.card);
    if (!info) return { ok: false, why: 'notmaterial' };
    const per = materialAmount(stack.card);
    const qty = all ? (stack.count || 1) : 1;
    const total = per * qty;
    return mutate(draft => {
      draft.stash[i].count -= qty;
      if (draft.stash[i].count <= 0) draft.stash.splice(i, 1);
      if (info.kind === 'keys') draft.keys = (draft.keys || 0) + total;
      else draft[info.kind] += total;
      return { ok: true, qty, total, label: info.label,
        msg: `[[icon:${info.icon}]] 使用【<b>${name}</b>】×${qty}，折入<b>${info.label} ×${total}</b>` };
    }, { ok: false, why: 'save', msg: '基地存档未保存，请重新载入后重试' });
  }

  // 卖出仓库中某卡牌堆的 n 张（受保护的堆需先取消保护；
  // 材料卡不可卖出换币）。返回 { ok, msg, coins } 或 { ok:false, why }
  function sellStashCards(name, n, stackKey) {
    // Existing name-only callers retain their legacy behavior. New UI passes a full identity.
    const matching = stackKey === undefined ? [] : data.stash
      .map((stack, index) => ({ stack, index }))
      .filter(({ stack }) => departureStackKey(stack) === stackKey && stack.card.name === name);
    if (stackKey !== undefined && matching.length !== 1) return { ok: false, why: 'identity' };
    const i = stackKey === undefined ? data.stash.findIndex(x => x.card.name === name) : matching[0].index;
    if (i < 0) return { ok: false, why: 'empty' };
    const stack = data.stash[i];
    if (isCollectionProtected(stack.card)) return { ok: false, why: 'collected' };
    if (materialInfo(stack.card)) return { ok: false, why: 'material' };
    const price = stashSalePrice(window.SDT.Cards, stack.card);
    const qty = Math.min(Math.max(1, n || 1), stack.count || 1);
    const debit = planCountDebit(+stack.count, qty);
    if (!debit.ok) return { ok: false, why: 'save', msg: '当前卡堆数量无法精确扣减，本次出售未执行' };
    return mutate(draft => {
      draft.stash[i].count = debit.next;
      if (draft.stash[i].count <= 0) draft.stash.splice(i, 1);
      draft.coins += price * qty;
      return { ok: true, qty, coins: price * qty,
        msg: `[[icon:coin]] 卖出【<b>${name}</b>】×${qty}，+ ${price * qty} 币（储备 ${draft.coins}）` };
    }, { ok: false, why: 'save', msg: '基地存档未保存，请重新载入后重试' });
  }

  // 切换收藏保护；取消保护保留图鉴记录，不消耗卡牌或发放经验。
  function collectToggle(card) {
    if (!card || !card.id) return false;
    const protect = !isCollectionProtected(card);
    return mutate(draft => {
      const record = draft.collection[card.id];
      draft.collection[card.id] = { ...(record && typeof record === 'object' ? record
        : { name: card.name, rarity: card.rarity || '?', ts: Date.now() }), protected: protect };
      return protect;
    }, null); // null=保存失败；false 仍只表示成功取消保护。
  }
  const isCollected = (card) => !!card && !!card.id && !!data.collection[card.id];
  const isCollectionProtected = card => collectionProtection(data, card);

  // ---------- 宝藏大门 ----------
  // 钥匙计数：真实钥匙储备 + 仓库里的钥匙类卡牌（「两把钥匙」= 2 把，其余钥匙 = 1 把）
  const KEY_NEEDED = 10;
  const progressionCommands = createBaseProgressionCommands({
    read: () => data,
    mutate,
    keyNeeded: KEY_NEEDED,
  });
  const departureCommands = createBaseDepartureCommands({ read: () => data, mutate });
  // 钥匙计数（迭代评审 09-20 B-P1）：数量读 desc 的「×N」标记——「三把钥匙」「两把钥匙」
  // 改名后按卡名/「一串」识别只计 1，与卡面「钥匙 ×3」矛盾；与 materialAmount 同款解析，
  // 无 ×N 标记（「一把钥匙」）按 1 计；中文数词不参与解析（×N 只认数字，无 NaN 静默路径）
  const keyCount = () => (data.keys || 0) + data.stash.reduce((a, b) => {
    const structured = baseMaterialRule(b.card);
    if (structured.present) {
      if (!structured.value || structured.value.kind !== 'keys') return a;
      return a + structuredMaterialAmount(structured.value) * (b.count || 0);
    }
    if (!/钥匙/.test(b.card.name || '')) return a;
    const m = String(b.card.desc || '').match(/×\s*(\d+)/);
    return a + (m ? +m[1] : 1) * (b.count || 0);
  }, 0);

  const api = {
    ...createBaseEconomy({ read: () => data, mutate, appendCards, room: stashRoom }),
    ...progressionCommands,
    ...departureCommands,
    ...petEggCommands,
    ...elapsedCommands,
    ...metaCommands,
    unlockAltarMemory,
    markAmmoTaught, ensureCollXp, applyStoredCardRenames, recordNestBoss,
    SLOT_KEY, LEGACY_KEY,
    migrateLegacy, use, save, reset, peek, wipe, hasSlot,
    issue, CORRUPT_KEY, PRESERVED_KEY, BASE_VERSION,
    _readForCommit, _writeCommitted, _preflightCommitRevision, _refreshExternal, _readDepartureBaseline, _flushCheckpointForCommit, _wipeLocked,
    get _selectionGeneration() { return selectionGeneration; },
    get slot() { return slot; },
    get data() { return data; },
    bagCap, safeCap, stashCap, stashUsed, stashRoom,
    canUpgradeBag, canUpgradePet, canUpgradeStash, upgradeBag, upgradePet, upgradeStash,
    nestBagCap, canUpgradeNestBag, upgradeNestBag,
    petUpCost, petLevel, PET_LEVEL_MAX, PET_UP_COSTS,
    claimFishingReward, refreshFishingRewards,
    deposit, depositCards, restore, pocketKeyCost, takeStashCards,
    sellStashCards, collectToggle, isCollected, isCollectionProtected,
    useStashMaterial, materialInfo, materialAmount,
    keyCount, KEY_NEEDED,
    isSha,
    isBackUnlocked, unlockBack, setBack, backSel,
    // —— 宠物（2026-09-09 需求 #2/#4）——
    PETS, petById, ownedPets, carriedPet, setPet, hatchPet, HATCH_COST, PET_EGG_ID,
    flushWrites,
  };

  const economicFailure = { ok: false, why: 'save', msg: '基地存档未保存，请重试' };
  const failures = {
    save: false, reset: false, wipe: false,
    purchase: economicFailure, openCardPack: economicFailure, grantReward: economicFailure,
    upgradeBag: false, upgradePet: false, upgradeStash: false, upgradeNestBag: false,
    claimFishingReward: economicFailure, refreshFishingRewards: false,
    deposit: false, depositCards: false, restore: false, setPet: false,
    hatchPet: economicFailure, takeStashCards: 0, useStashMaterial: economicFailure,
    sellStashCards: economicFailure, collectToggle: null, unlockBack: false, setBack: false,
    selectMode: { ok: false, code: 'SAVE_FAILED' }, unlockNestGate: { ok: false, code: 'SAVE_FAILED' },
    unlockNestLegacy: { ok: false, code: 'SAVE_FAILED' }, prepareDeparture: { ok: false, why: 'save' },
    markAmmoTaught: false, applyStoredCardRenames: { changed: false, persisted: false },
    syncPlayTime: { changed: false, delta: 0, checkpoint: 0, persisted: false },
    migrateElapsed: { changed: false, checkpoint: 0, persisted: false },
    recordPetEggChestResult: { persisted: false }, recordEggBattle: { persisted: false },
    recordMetaEvent: { changed: false, xp: null, gained: null, persisted: false },
    addClassXp: { changed: false, levels: [], checkpoints: [], persisted: false },
    markCollXpSettled: { changed: false, persisted: false },
    unlockAltarMemory: false,
    recordNestBoss: { changed: false, persisted: false },
  };
  const memoryCheckpoints = new Set(['markAmmoTaught', 'applyStoredCardRenames', 'syncPlayTime', 'migrateElapsed',
    'recordPetEggChestResult', 'recordEggBattle', 'recordMetaEvent', 'addClassXp', 'markCollXpSettled', 'recordNestBoss']);
  for (const [name, failure] of Object.entries(failures)) {
    const command = api[name];
    api[name] = (...args) => {
      const targetSlot = name === 'reset' || name === 'wipe' ? args[0] : slot;
      const generation = selectionGeneration;
      const current = () => generation === selectionGeneration &&
        (name === 'reset' || name === 'wipe' || slot === targetSlot);
      if (!targetSlot) return Promise.resolve(memoryCheckpoints.has(name) || name === 'save' ? command(...args) : failure);
      if (memoryCheckpoints.has(name)) {
        // Checkpoint facts affect the current game immediately. Only their durable write waits for the lock.
        // This preserves egg-pity/elapsed/meta semantics when several rewards happen in one synchronous batch.
        const previousLease = activeWriteLease;
        activeWriteLease = null;
        let staged;
        try { staged = command(...args); } finally { activeWriteLease = previousLease; }
        const changed = !(staged && typeof staged === 'object' && staged.changed === false);
        if (!changed && (name !== 'applyStoredCardRenames' || checkpointVersion === savedCheckpointVersion)) return Promise.resolve(staged);
        if (name === 'addClassXp' && (!args[0] || !(Number(args[1]) > 0))) return Promise.resolve(staged);
        if (changed) checkpointVersion++;
        const stagedVersion = checkpointVersion;
        return rememberWrite(withSlotWriteLock(targetSlot, lease => {
          if (savedCheckpointVersion >= stagedVersion) return true;
          activeWriteLease = lease;
          try { return save(); } finally { activeWriteLease = null; }
        }, { isCurrent: current }).then(result => {
          const persisted = result.ok && result.value === true;
          if (!persisted) {
            try { window.SDT?.UI?.log(`[[icon:cross]] ${/** @type {typeof result & {message?:string}} */ (result).message || '本次内存进度尚未保存，请重试保存'}`, 'warn'); } catch { /* 页面尚未就绪 */ }
          }
          return staged && typeof staged === 'object' ? { ...staged, persisted, ...(!result.ok ? { code: /** @type {Extract<typeof result,{ok:false}>} */ (result).code } : {}) } : persisted;
        }));
      }
      const candidate = name === 'save' ? (args[0] || data) : null;
      let snapshot = null;
      try {
        if (candidate) {
          if (!validateBaseSaveNumbers(candidate).ok) return Promise.resolve(false);
          snapshot = JSON.parse(JSON.stringify(candidate));
        }
      }
      catch { return Promise.resolve(false); }
      const baseline = name === 'save' ? writeBaseline.get(targetSlot) : undefined;
      const snapshotCheckpointVersion = checkpointVersion;
      const task = withSlotWriteLock(targetSlot, lease => {
        activeWriteLease = lease;
        try {
          if (name === 'save') {
            if (writeBaseline.get(targetSlot) !== baseline) return false;
            return save(candidate, snapshot, snapshotCheckpointVersion);
          }
          return command(...args);
        } finally { activeWriteLease = null; }
      }, { isCurrent: current }).then(result => {
        if (result.ok) return /** @type {Extract<typeof result,{ok:true}>} */ (result).value;
        let value = failure;
        try { window.SDT?.UI?.log(`[[icon:cross]] ${/** @type {Extract<typeof result,{ok:false}>} */ (result).message}`, 'warn'); } catch { /* 页面尚未就绪 */ }
        return value && typeof value === 'object' ? { ...value, code: /** @type {Extract<typeof result,{ok:false}>} */ (result).code, persisted: false } : value;
      });
      return rememberWrite(task);
    };
  }
  api.migrateLegacy = (...args) => rememberWrite(migrateLegacy(...args));
  sdtDefine('Base', api);

export { bagCap, hasSlot, safeCap, api as Base };
