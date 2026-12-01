/** Synchronous recipes commit first; one session-owned iterator delivers their notifications. */
export function createConsumptionContinuation({ session, runtime, findCard, onHandConsumed,
  queueBattleAction, runStagedSteps }) {
  const state = session.consumptionState;
  const owns = owner => !!owner && runtime.G === owner.game &&
    runtime.battleState.token === owner.token && session.generation === owner.generation;
  const current = owner => owns(owner) && !!owner.game?.battleActive;
  const capture = () => ({ game: runtime.G, token: runtime.battleState.token, generation: session.generation });
  const hasPending = () => state.events.length > 0 || !!state.drain;
  const unowned = () => !state.commitDepth && !state.drain && !session.actionQueue.running &&
    !session.actionQueue.length && !session.stagedResolutionDepth;

  function wake() {
    if (!state.events.length || !current(state.owner) || !unowned()) return false;
    const owner = state.owner;
    state.scheduled = null;
    void queueBattleAction(signal => {
      if (!current(owner) || state.owner !== owner) return;
      return runStagedSteps(drain(), signal);
    }, '双剑消耗通知');
    return true;
  }
  function schedule() {
    if (!state.events.length || state.scheduled || !current(state.owner) || !unowned()) return;
    const owner = state.owner;
    const scheduled = { owner };
    state.scheduled = scheduled;
    queueMicrotask(() => {
      if (state.scheduled !== scheduled || state.owner !== owner || !current(owner)) return;
      state.scheduled = null;
      wake();
    });
  }
  function withinCommit(action) {
    const owner = capture();
    state.commitDepth++;
    try { return action(); }
    finally {
      if (owns(owner)) {
        state.commitDepth--;
        if (!state.commitDepth) schedule();
      }
    }
  }
  function record(uids) {
    if (!runtime.G?.battleActive || !uids.length) return;
    state.owner ||= capture();
    state.events.push({ uids: uids.slice(), cursor: 0 });
    schedule();
  }
  function* drain() {
    if (!state.events.length || state.commitDepth || state.drain || !current(state.owner)) return;
    const owner = state.owner;
    const active = { owner };
    state.drain = active;
    state.scheduled = null;
    try {
      while (current(owner) && state.drain === active && state.events.length) {
        const event = state.events[0];
        while (event.cursor < event.uids.length && current(owner) && state.drain === active) {
          // Playback checks its current signal before each notification, including silent hooks.
          yield { kind: 'consumptionCheckpoint' };
          if (!current(owner) || state.drain !== active) return;
          // Ownership transfers before the callback. Each event may consume the same UID again.
          const uid = event.uids[event.cursor++];
          const entry = findCard(uid);
          if (entry) yield* onHandConsumed(entry.card, uid);
        }
        if (current(owner) && state.drain === active) state.events.shift();
      }
    } finally {
      if (current(owner) && state.owner === owner && state.drain === active) {
        state.drain = null;
        if (!state.events.length) state.owner = null;
      }
    }
  }
  return { withinCommit, record, hasPending, drain, wake };
}
