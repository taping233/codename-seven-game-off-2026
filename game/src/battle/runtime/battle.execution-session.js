import { createActionQueue } from '../core/battle.actions.js';
import { createCardGenerationScope } from './battle.card-generation.js';

// 一场战斗的命令执行态；规则数据仍由 battle.runtime.js 持有。
/** @param {() => { game?: unknown; token?: unknown } | null} [readIdentity] */
export function createBattleExecutionSession(readIdentity = () => null) {
  const actionQueue = createActionQueue();
  const stagedDeathFx = new Set();
  const handSelectQueue = [];
  const choiceQueue = [];
  let stagedResolutionDepth = 0;
  let generation = 0;
  const generationScope = createCardGenerationScope(() => {
    const identity = readIdentity();
    return identity ? { ...identity, generation } : { generation };
  });
  let turnEndContinuation = null;
  let currentOwner = null;
  const ruleIterators = new Map();
  function createSyncOwner(kind, game, token) {
    return { kind, game, token, generation, pendingDefeat: false };
  }
  function ownerMatches(owner, game, token) {
    return !!owner && owner.game === game && owner.token === token &&
      owner.generation === generation && !!game?.battleActive;
  }
  function withSyncOwner(owner, action) {
    if (owner.generation !== generation) return action();
    const previous = currentOwner;
    currentOwner = owner;
    try { return action(); }
    finally {
      if (owner.generation === generation && currentOwner === owner)
        currentOwner = previous?.generation === generation ? previous : null;
    }
  }
  function registerRuleIterator(iterator, close = () => iterator.return?.()) {
    if (ruleIterators.has(iterator)) return ruleIterators.get(iterator);
    const record = { iterator, close, advancing: 0, pendingClose: false, closed: false };
    ruleIterators.set(iterator, record);
    return record;
  }
  function completeRuleIterator(record) {
    record.closed = true;
    ruleIterators.delete(record.iterator);
  }
  function closeRuleIterator(record) {
    if (record.closed) return;
    if (record.advancing) { record.pendingClose = true; return; }
    completeRuleIterator(record);
    try { record.close(); } catch (error) { console.error('Battle iterator cancellation failed', error); }
  }
  function advanceRuleIterator(record, advance) {
    if (record.closed) return { done: true, value: undefined };
    record.advancing++;
    try { return advance(); }
    finally {
      record.advancing--;
      if (!record.advancing && record.pendingClose) closeRuleIterator(record);
    }
  }
  const consumptionState = { events: [], commitDepth: 0, owner: null, scheduled: null, drain: null };

  // 回合结束属于整条出牌链：等待动作及其交互全部收口，且只续接一次。
  function deferTurnEnd(resume, isReady, cancel = () => {}) {
    if (turnEndContinuation) return false;
    turnEndContinuation = { generation, resume, isReady, cancel };
    return true;
  }

  function resumeTurnEnd() {
    const pending = turnEndContinuation;
    if (!pending || pending.generation !== generation || actionQueue.running ||
        actionQueue.length || stagedResolutionDepth || consumptionState.events.length || consumptionState.drain || !pending.isReady()) return false;
    turnEndContinuation = null;   // 先移交所有权，重入/重复点击不能再次续接。
    pending.resume();
    return true;
  }

  function reset(reason = 'battle replaced') {
    // 先使旧演出的收尾失效，再取消动作，避免跨战斗的 finally 清理新状态。
    const resetGeneration = ++generation;
    generationScope.reset();
    currentOwner = null;
    const cancelledIterators = [...ruleIterators.values()];
    ruleIterators.clear();
    consumptionState.events.length = 0;
    consumptionState.commitDepth = 0;
    consumptionState.owner = null;
    consumptionState.scheduled = null;
    consumptionState.drain = null;
    const cancelled = turnEndContinuation;
    turnEndContinuation = null;
    try { cancelled?.cancel(); } catch (error) { console.error('Battle continuation cancellation failed', error); }
    if (generation !== resetGeneration) { cancelledIterators.forEach(closeRuleIterator); return; }
    actionQueue.clear(reason);
    cancelledIterators.forEach(closeRuleIterator);
    if (generation !== resetGeneration) return;
    stagedDeathFx.clear();
    handSelectQueue.length = 0;
    choiceQueue.length = 0;
    stagedResolutionDepth = 0;
  }

  return {
    actionQueue,
    generationScope,
    get currentOwner() { return currentOwner; },
    createSyncOwner, ownerMatches, withSyncOwner,
    registerRuleIterator, advanceRuleIterator, completeRuleIterator, closeRuleIterator,
    consumptionState,
    stagedDeathFx,
    handSelectQueue,
    choiceQueue,
    get stagedResolutionDepth() { return stagedResolutionDepth; },
    set stagedResolutionDepth(value) { stagedResolutionDepth = value; },
    get generation() { return generation; },
    get turnEndPending() { return !!turnEndContinuation; },
    deferTurnEnd,
    resumeTurnEnd,
    reset,
    abort: (reason = 'battle ended') => reset(reason),
  };
}
