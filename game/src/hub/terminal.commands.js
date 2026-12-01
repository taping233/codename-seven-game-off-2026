import { characterFor } from '../core/characters.js';
import { addXpToProgress } from './meta.js';
import { clone, fail } from './commands.shared.js';
import { sameStoredCard, storedCardVariant } from './stored-card-identity.js';

function applyCards(base, cards, isSha) {
  let stashed = 0;
  for (const item of cards || []) {
    const card = item && item.card;
    if (!card || isSha(card)) continue;
    const count = Math.max(1, Number(item.count) || 1);
    const stack = base.stash.find(x => sameStoredCard(x, item));
    if (stack) stack.count = (Number(stack.count) || 0) + count;
    else base.stash.push({ card: clone(card), count, ...storedCardVariant(item) });
    stashed += count;
  }
  if (stashed) {
    base.stats ||= {};
    base.stats.stashTotal = (Number(base.stats.stashTotal) || 0) + stashed;
  }
}

/** 死亡结算唯一实现（2026-09-25 F01 收敛）：deaths +1 与死亡职业熟练度 +5。
 * projectEphemeral（内存预演）与 createAttempt（持久化尝试）都从这里取数，
 * 不再各留一份手抄块；只改本函数即可同时改变两条终局路径。 */
function applyDeathOutcome(target, deathClass) {
  target.stats ||= {};
  target.stats.deaths = (Number(target.stats.deaths) || 0) + 1;
  if (!deathClass) return 0;
  const character = characterFor(deathClass);
  const progressMap = character ? (target.characters ||= {}) : (target.classes ||= {});
  const progressKey = character ? character.id : deathClass;
  progressMap[progressKey] ||= { lv: 1, xp: 0 };
  const progress = addXpToProgress(progressMap[progressKey], 5);
  progressMap[progressKey] = { ...progress.after };
  return progress.levelsGained;
}

/** Build stable death/abandonment attempts without capturing Base or storage during module evaluation. */
export function createTerminalCommands({ getBase, getRunStorage, getRecovery, getActiveSlot, syncPlayTime = () => {} }) {
  const currentSlot = slotId => getActiveSlot() === slotId;

  function projectEphemeral({ command, cards = [], deathClass = null }) {
    const base = getBase().data;
    base.stash ||= [];
    applyCards(base, cards, getBase().isSha);
    const levelsGained = command === 'run.death' ? applyDeathOutcome(base, deathClass) : 0;
    return Object.freeze({ levelsGained });
  }

  async function createAttempt({ slotId, command, cards = [], deathClass = null, battleDefeat = false, previousAttempt = null }) {
    if (!Number.isInteger(slotId) || slotId < 1 || slotId > 5 || !['run.death', 'run.abandon'].includes(command)) {
      return fail('INVALID_ARGUMENT', '终局结算参数无效');
    }
    if (!currentSlot(slotId)) return fail('STALE_SLOT', '档位已切换，请重新进入当前对局');
    const recovery = getRecovery();
    const runStore = getRunStorage();
    if (previousAttempt) {
      if (previousAttempt.context?.slotId !== slotId || previousAttempt.command !== command) {
        return fail('INVALID_ARGUMENT', '终局重试请求无效');
      }
      // Another caller may have finished while the retry page was open.
      // Read the old request's receipt before requiring its run to still exist.
      const prior = await recovery.readSettlementReceipt(previousAttempt.context, {
        command, payload: previousAttempt.payload, runId: previousAttempt.runId,
      });
      if (!currentSlot(slotId)) return fail('STALE_SLOT', '档位已切换，旧结算已取消');
      if (!prior.ok) return prior;
      if (prior.value) return { ok: true, replay: true, receipt: prior.value, attempt: null };
      cards = previousAttempt.payload.cards;
      deathClass = previousAttempt.payload.deathClass;
      battleDefeat = previousAttempt.payload.battleDefeat === true;
    }
    // Capture identity before recovery; a reprepare also pins its original run.
    // A same-slot new run must never inherit this call's old card payload.
    const startingIdentity = runStore.readIdentity(slotId);
    if (!startingIdentity.ok) {
      if (startingIdentity.code === 'STORAGE_READ_FAILED') return startingIdentity;
      const recovered = await recovery.recoverSlot(slotId);
      if (!recovered.ok) return recovered;
      return fail('RETRY_REQUIRED', '存档已恢复，请重新确认终局操作');
    }
    if (previousAttempt && (startingIdentity.value.runId !== previousAttempt.runId ||
        startingIdentity.value.revision !== previousAttempt.context.expectedRunRevision)) {
      return fail('STALE_RUN', '对局已变化，旧结算已取消');
    }
    const recovered = await recovery.recoverSlot(slotId);
    if (!recovered.ok) return recovered;
    if (!currentSlot(slotId)) return fail('STALE_SLOT', '档位已切换，旧结算已取消');

    const runIdentity = runStore.readIdentity(slotId);
    if (!runIdentity.ok || runIdentity.value.runId !== startingIdentity.value.runId ||
        runIdentity.value.revision !== startingIdentity.value.revision) return fail('STALE_RUN', '对局已变化，旧结算已取消');
    // Keep the legacy elapsed-time checkpoint, after recovery and same-run validation so it cannot write across runs.
    await syncPlayTime();
    if (!currentSlot(slotId)) return fail('STALE_SLOT', '档位已切换，旧结算已取消');
    const base = getBase();
    let afterBase;
    try { afterBase = base._readForCommit(slotId); }
    catch { return fail('STORAGE_READ_FAILED', '无法读取基地结算快照', true); }
    if (!afterBase || !Number.isInteger(afterBase._m01?.revision)) return fail('RECOVERY_BLOCKED', '基地事务版本不可用');

    const safeCards = clone(cards);
    const runId = runIdentity.value.runId;
    const payload = { cards: safeCards, deathClass: command === 'run.death' ? (deathClass || null) : null,
      ...(command === 'run.death' && battleDefeat ? { battleDefeat:true } : {}) };
    const requestId = `terminal:${command}:${runId}`;
    const context = {
      slotId, requestId, expectedBaseRevision: afterBase._m01.revision,
      expectedRunRevision: runIdentity.value.revision,
    };
    const receipt = await recovery.readSettlementReceipt(context, { command, payload, runId });
    if (!receipt.ok) return receipt;
    if (receipt.value) return { ok: true, replay: true, receipt: receipt.value, attempt: null };

    // readSettlementReceipt is lock-protected; reject a slot/run switch before returning the attempt.
    if (!currentSlot(slotId)) return fail('STALE_SLOT', '档位已切换，旧结算已取消');
    const stillCurrent = runStore.readIdentity(slotId);
    if (!stillCurrent.ok || stillCurrent.value.runId !== runId || stillCurrent.value.revision !== runIdentity.value.revision) {
      return fail('STALE_RUN', '对局已变化，旧结算已取消');
    }
    if (receipt.revision !== afterBase._m01.revision) return fail('STALE_REVISION', '基地已变化，请重试终局结算', true);

    try {
      afterBase = clone(afterBase);
      afterBase.shopRunId = runId;
      afterBase.shopSold = [];
      if (payload.battleDefeat) afterBase.fishingCaught = 0;
      afterBase.stash ||= [];
      applyCards(afterBase, safeCards, base.isSha);
      const levelsGained = command === 'run.death' ? applyDeathOutcome(afterBase, deathClass) : 0;
      const attempt = Object.freeze({
        context: Object.freeze(context), command, runId, payload: Object.freeze(payload),
        afterBase: Object.freeze(afterBase), output: Object.freeze({ levelsGained }),
      });
      return { ok: true, replay: false, attempt };
    } catch { return fail('INVALID_ARGUMENT', '终局数据无法序列化'); }
  }

  async function commitAttempt(attempt) {
    if (!attempt || !attempt.context || !attempt.runId) return fail('INVALID_ARGUMENT', '终局结算请求无效');
    const slotId = attempt.context.slotId;
    if (!currentSlot(slotId)) return fail('STALE_SLOT', '档位已切换，旧结算已取消');
    const recovery = getRecovery();
    const recovered = await recovery.recoverSlot(slotId);
    if (!recovered.ok) return recovered;
    if (!currentSlot(slotId)) return fail('STALE_SLOT', '档位已切换，旧结算已取消');

    // A retry may already have removed the run. Check its stable receipt before requiring a live run identity.
    const prior = await recovery.readSettlementReceipt(attempt.context, {
      command: attempt.command, payload: attempt.payload, runId: attempt.runId,
    });
    if (!prior.ok) return prior;
    if (prior.value) return { ok: true, replay: true, receipt: prior.value };

    const runStore = getRunStorage();
    const liveRun = runStore.readIdentity(slotId);
    if (!liveRun.ok || liveRun.value.runId !== attempt.runId ||
        liveRun.value.revision !== attempt.context.expectedRunRevision) {
      return fail('STALE_RUN', '对局已变化，旧结算已取消');
    }
    if (!currentSlot(slotId)) return fail('STALE_SLOT', '档位已切换，旧结算已取消');
    const result = await recovery.commitBaseAndRun(attempt.context, {
      command: attempt.command, runId: attempt.runId, payload: attempt.payload,
      afterBase: attempt.afterBase, afterRun: null, output: attempt.output,
    });
    if (!result.ok) {
      // The pair rejects stale revisions before creating a journal. Only a
      // Base-only change may discard this uncommitted snapshot for preparation.
      const live = /** @type {{runId?:string, runRevision?:number, baseRevision?:number}|undefined} */ (result.details);
      if (result.code === 'STALE_REVISION' && live?.runId === attempt.runId &&
          live.runRevision === attempt.context.expectedRunRevision &&
          Number.isInteger(live.baseRevision) && live.baseRevision !== attempt.context.expectedBaseRevision) {
        return { ...result, reprepare: true };
      }
      return result;
    }
    return { ok: true, replay: false, receipt: result.value };
  }

  return Object.freeze({ createAttempt, commitAttempt, projectEphemeral });
}
