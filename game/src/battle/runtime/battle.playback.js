



export const STAGED_BOSS_DEFEAT = Symbol('staged boss defeat');

export function actionCancellationError(signal) {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  const error = new Error(String(reason || 'battle action cancelled'));
  error.name = 'BattleActionCancelledError';
  return error;
}

export function throwIfActionCancelled(signal) {
  if (signal?.aborted) throw actionCancellationError(signal);
}

// requestBattleRender coalesces work into RAF. Its callback must run before we
// sample feedbackTail or the live actor clock; otherwise both still describe
// the previous render. Registering after render() preserves RAF callback order.


// Walk a rule generator one presentation beat at a time. Battle logic stays in
// the generator; this module owns only waits, cues and cancellation boundaries.
export function createStagedPlayback({ session, getBattleToken, getFloats, foeIdx, render, finish, presentation, consumption = null, getGame = null }) {
  const adapted = new WeakSet();
  const readGame = getGame || (() => null);
  function* withConsumptions(source) {
    let sourceDone = false;
    try {
      // Each boundary returns to this invocation's signal guard before invoking a hook.
      yield { kind: 'consumptionCheckpoint' };
      yield* consumption.drain();
      yield { kind: 'consumptionCheckpoint' };
      while (true) {
        const next = source.next();
        if (next.done) {
          sourceDone = true;
          yield { kind: 'consumptionCheckpoint' };
          yield* consumption.drain();
          yield { kind: 'consumptionCheckpoint' };
          return next.value;
        }
        yield next.value;
        if (next.value.kind === 'consumptionCheckpoint') {
          yield* consumption.drain();
          yield { kind: 'consumptionCheckpoint' };
        }
      }
    } finally {
      if (!sourceDone) {
        try { source.return?.(); } catch { /* Preserve the source/notification failure identity. */ }
      }
    }
  }
  const { clearFeedback, waitForFeedback, waitMs, demoMs, actionImpactRemaining, waitForRenderedFrame } = presentation;
  return async function runStagedSteps(steps, signal) {
    const battleToken = getBattleToken();
    const generation = session.generation;
    const game = readGame();
    const owner = getGame ? session.createSyncOwner?.('playback', game, battleToken) : null;
    const ownSync = action => owner ? session.withSyncOwner(owner, action) : action();
    const ensureCurrentBattle = () => {
      throwIfActionCancelled(signal);
      if (readGame() !== game || getBattleToken() !== battleToken || session.generation !== generation) {
        throw actionCancellationError(signal);
      }
    };
    const waitForCommit = consumption && !adapted.has(steps) &&
      session.consumptionState?.commitDepth > 0 && consumption.hasPending();
    if (consumption && !adapted.has(steps)) {
      // Resume keeps this adapter while each invocation owns its current signal guard.
      steps = withConsumptions(steps);
      adapted.add(steps);
    }
    const iteratorRecord = session.registerRuleIterator?.(steps, () => ownSync(() => steps.return?.()));
    const renderAndWait = async () => {
      render();
      await waitForRenderedFrame(signal);
      ensureCurrentBattle();
    };
    const releaseDeathFx = async () => {
      if (!session.stagedDeathFx.size) return;
      await waitMs(demoMs(180), signal);
      ensureCurrentBattle();
      session.stagedDeathFx.clear();
      render();
    };

    session.stagedResolutionDepth++;
    let result;
    let pendingCue;
    let cueWindups = 0;
    let stagedBeats = 0;
    try {
      if (waitForCommit) {
        // A synchronously queued child keeps its slot while the enclosing commit stack finishes.
        await Promise.resolve();
        ensureCurrentBattle();
      }
      while (true) {
        ensureCurrentBattle();
        const floatStart = getFloats().length;
        const advance = () => ownSync(() => steps.next());
        const next = iteratorRecord ? session.advanceRuleIterator(iteratorRecord, advance) : advance();
        ensureCurrentBattle();
        if (next.done) {
          if (iteratorRecord) session.completeRuleIterator(iteratorRecord);
          result = next.value; break;
        }
        const step = next.value;
        if (step.kind === 'consumptionCheckpoint') continue;
        if (step.kind === 'cooperate') {
          await waitForRenderedFrame(signal);
          ensureCurrentBattle();
          continue;
        }
        stagedBeats++;
        if (step.kind === 'ruleCast') {
          // Release this action's queue slot. The child uses the ordinary play
          // command, then resumes this same synchronous generator in a new slot.
          return { paused: true, start: step.start,
            resume: nextSignal => {
              if (readGame() !== game || getBattleToken() !== battleToken || session.generation !== generation)
                return Promise.reject(actionCancellationError(nextSignal));
              return runStagedSteps(steps, nextSignal);
            } };
        }
        if (step.kind === 'windup') {
          const windupCue = step.cue ? { ...step.cue, replayAttacker: cueWindups++ > 0 } : null;
          pendingCue = windupCue;
          const floats = getFloats();
          for (let i = 0; i < step.targets.length; i++) {
            const foe = step.targets[i];
            const unit = foeIdx(foe);
            if (unit >= 0 && !foe.dead) floats.push({ unit, text: '', cls: 'windupfx', ...(i === 0 && windupCue ? { cue: windupCue } : {}) });
          }
          await renderAndWait();
          await waitForFeedback(signal);
          const frameDelay = actionImpactRemaining(windupCue, battleToken);
          if (frameDelay !== null && pendingCue) pendingCue.frameSynced = true;
          // Subsequent combo beats keep their short cue interval after contact;
          // the first contact follows the currently running frame clock.
          const fallbackDelay = demoMs(step.cue?.windupMs ?? 130);
          await waitMs(frameDelay === null ? fallbackDelay
            : frameDelay > 0 ? frameDelay : cueWindups > 1 ? fallbackDelay : 0, signal);
          continue;
        }
        if (step.kind === 'hit') {
          const cue = pendingCue || step.cue;
          if (cue) {
            let firstDamageCue = true;
            const floats = getFloats();
            for (let i = floatStart; i < floats.length; i++) {
              const feedback = floats[i];
              if (feedback.hpBefore == null || feedback.unit === 'self') continue;
              feedback.cue = firstDamageCue ? cue : { ...cue, attacker: null };
              firstDamageCue = false;
            }
          }
          pendingCue = null;
        }
        await renderAndWait();
        await waitForFeedback(signal);
        await releaseDeathFx();
      }
      if (stagedBeats) await renderAndWait();
      else render(); // Pure synchronous effects have no presentation beat to await.
      await waitForFeedback(signal);
      await releaseDeathFx();
    } catch (error) {
      // Cancellation during a visual wait must also release the suspended notification iterator.
      if (iteratorRecord) session.closeRuleIterator(iteratorRecord);
      else try { ownSync(() => steps.return?.()); } catch { /* Preserve the original failure identity. */ }
      if (error === STAGED_BOSS_DEFEAT && (!owner || (owner.pendingDefeat &&
          session.ownerMatches(owner, readGame(), getBattleToken())))) {
        if (owner) owner.pendingDefeat = false;
        await renderAndWait();
        await waitForFeedback(signal);
        await waitMs(demoMs(220), signal);
        ensureCurrentBattle();
        finish(true);
        throw actionCancellationError(signal);
      }
      if (signal?.aborted && readGame() === game && getBattleToken() === battleToken && session.generation === generation) {
        clearFeedback();
        render();
      }
      throw error;
    } finally {
      if (readGame() === game && getBattleToken() === battleToken && session.generation === generation) {
        session.stagedResolutionDepth--;
        if (session.stagedResolutionDepth === 0 && session.stagedDeathFx.size) {
          session.stagedDeathFx.clear();
          render();
        }
      }
    }
    ensureCurrentBattle();
    return result;
  };
}
