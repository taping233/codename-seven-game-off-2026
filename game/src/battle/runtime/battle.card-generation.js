const CARD_GENERATION_LIMIT = 100;

/** One synchronous request scope, retained explicitly across iterator advances.
 * @param {() => { game?: unknown; token?: unknown; generation?: number } | null} [readIdentity] */
export function createCardGenerationScope(readIdentity = () => null) {
  let epoch = 0;
  let active = null;
  const frames = [];
  function createRequest(requestEpoch = epoch) {
    const identity = readIdentity();
    return { attempts: 0, created: 0, isCurrent() {
      if (requestEpoch !== epoch) return false;
      if (!identity) return true;
      const now = readIdentity();
      return !!now && now.game === identity.game && now.token === identity.token &&
        now.generation === identity.generation;
    } };
  }
  function currentRequest() { return active || frames[frames.length - 1]?.request || null; }
  function withRequest(request, action) {
    const previous = active;
    const frame = { request };
    frames.push(frame);
    active = request;
    try { return action(); }
    finally {
      frames.pop();
      if (active === request) active = request.isCurrent() && previous?.isCurrent() ? previous : null;
    }
  }
  // Fresh is explicit at new-scene entry, a confirmed user choice or an independent queued job.
  function run(action, { fresh = false } = {}) {
    const request = fresh ? createRequest() : currentRequest() || createRequest();
    return withRequest(request, action);
  }
  function generate(select, commit) {
    return run(() => {
      const request = currentRequest();
      if (!request.isCurrent() || request.attempts >= CARD_GENERATION_LIMIT || request.created >= CARD_GENERATION_LIMIT) return '';
      request.attempts++;
      const selected = select();
      if (selected == null || !request.isCurrent()) return '';
      return commit(selected);
    });
  }
  function recordCreated() {
    const request = currentRequest();
    if (request?.isCurrent()) request.created++;
  }
  // Material-replacement batches reserve their prefix before any acquisition can draw it.
  function withReservedAttempts(count, action) {
    return run(() => {
      const request = currentRequest();
      const reserved = request.isCurrent()
        ? Math.max(0, Math.min(count, CARD_GENERATION_LIMIT - request.attempts, CARD_GENERATION_LIMIT - request.created)) : 0;
      request.attempts += reserved;
      let remaining = reserved;
      const generateReserved = (select, commit) => withRequest(request, () => {
        if (!remaining || !request.isCurrent() || request.created >= CARD_GENERATION_LIMIT) return '';
        remaining--;
        const selected = select();
        return selected == null || !request.isCurrent() ? '' : commit(selected);
      });
      return action(reserved, generateReserved);
    });
  }
  /** @template Y, R, N
   * @param {Iterator<Y, R, N>} iterator
   * @returns {IterableIterator<Y, R, N>} */
  function wrapIterator(iterator, request = null) {
    const iteratorEpoch = epoch;
    const advance = (method, args) => {
      request ||= iteratorEpoch === epoch ? currentRequest() || createRequest() : createRequest(iteratorEpoch);
      return withRequest(request, () => iterator[method](...args));
    };
    /** @type {IterableIterator<Y, R, N>} */
    const wrapped = { next(...args) { return advance('next', args); }, [Symbol.iterator]() { return this; } };
    for (const method of ['return', 'throw']) {
      if (typeof iterator[method] === 'function') wrapped[method] = (...args) => advance(method, args);
    }
    return wrapped;
  }
  return { run, withRequest, generate, recordCreated, wrapIterator, withReservedAttempts,
    get currentRequest() { return currentRequest(); },
    get exhausted() {
      const request = currentRequest();
      return !!request && (!request.isCurrent() || request.attempts >= CARD_GENERATION_LIMIT || request.created >= CARD_GENERATION_LIMIT);
    },
    reset() { epoch++; active = null; },
  };
}
