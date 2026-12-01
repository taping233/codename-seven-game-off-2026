// @ts-check
/** Pure, typed builders for the distinct discovery jobs and popup states. */
/** @typedef {import('../battle.play-submission.types.js').CardPlayUid} CardPlayUid */

/** @typedef {import('../battle.snapshot.types.js').BattleCardInput & { name: string, rarity?: string, cls?: string, _pouch?: DiscoverCard[] }} DiscoverCard */
/** @typedef {(card: DiscoverCard) => boolean} DiscoverCardPredicate */
/** @typedef {{ kind: string, cost?: number }} StructuredDiscoverPool */

/**
 * Runtime jobs are produced by effects, structured card rules, and the deck-bottom flow.
 * Fields are optional only where the current producers omit them.
 * @typedef {object} DiscoverQueueJob
 * @property {number} n
 * @property {DiscoverCard[]} [fixedOptions]
 * @property {number} [confirmedIndex]
 * @property {DiscoverCard[]} [explicit]
 * @property {CardPlayUid[]} [explicitUids]
 * @property {boolean} [deckBottom]
 * @property {string | null} [rarity]
 * @property {boolean | string | null} [otherCls]
 * @property {DiscoverCardPredicate | null} [pred]
 * @property {StructuredDiscoverPool | null} [pool]
 * @property {string | null} [act]
 * @property {boolean} [priceArmor]
 * @property {CardPlayUid | null} [pouchUid]
 * @property {boolean} [consumeTempAtTurn]
 * @property {CardPlayUid[]} [tempUids]
 * @property {CardPlayUid[] | null} [swapPair]
 * @property {boolean} [zeroCost]
 * @property {boolean} [decayEachTurn]
 * @property {number} [costDecayPerTurn]
 * @property {string | null} [sourceCardId]
 * @property {string | null} [dest]
 * @property {() => void} [continueDiscovery]
 * @property {number} [copies]
 * @property {boolean} [castOnDraw]
 */

/** @typedef {DiscoverQueueJob & { explicit: DiscoverCard[] }} ExplicitDiscoverQueueJob */

/**
 * Fields shared by discovery states built from queued random or explicit jobs.
 * Array-valued tracking fields intentionally retain the job's original references.
 * @typedef {object} QueuedDiscoverStateBase
 * @property {boolean} [choiceApplied]
 * @property {boolean} [canCancel]
 * @property {string} [cancelLabel]
 * @property {string} [sourceCommit]
 * @property {string | number} [roundId]
 * @property {CardPlayUid} [sourceUid]
 * @property {DiscoverCard[]} options
 * @property {number} n
 * @property {string | null | undefined} rarity
 * @property {DiscoverCardPredicate | null | undefined} pred
 * @property {string | null} act
 * @property {boolean} priceArmor
 * @property {CardPlayUid | null} pouchUid
 * @property {boolean} consumeTempAtTurn
 * @property {CardPlayUid[]} tempUids
 * @property {CardPlayUid[] | null} swapPair
 * @property {boolean} zeroCost
 * @property {boolean} decayEachTurn
 * @property {number | undefined} costDecayPerTurn
 * @property {string | null} sourceCardId
 * @property {StructuredDiscoverPool | null} pool
 * @property {number | undefined} copies
 * @property {boolean | undefined} castOnDraw
 */

/** @typedef {QueuedDiscoverStateBase & { deckBottom: boolean, deckBottomUids: CardPlayUid[] }} ExplicitDiscoverState */
/** @typedef {QueuedDiscoverStateBase & { deckBottom?: never, deckBottomUids?: never }} RandomDiscoverState */
/** @typedef {{ options: DiscoverCard[], n: number, act: 'pouch', pouchUid: CardPlayUid, pred: null, choiceApplied?: boolean, canCancel?: boolean, cancelLabel?: string, sourceCommit?: string, roundId?: string | number }} PouchDiscoverState */
/** @typedef {ExplicitDiscoverState | RandomDiscoverState | PouchDiscoverState | null} DiscoveringState */

/** @param {DiscoverQueueJob} job @returns {QueuedDiscoverStateBase} */
function queuedStateFields(job) {
  return {
    options: [],
    n: job.n,
    rarity: job.rarity,
    pred: job.pred,
    act: job.act || null,
    priceArmor: !!job.priceArmor,
    pouchUid: typeof job.pouchUid === 'number' ? job.pouchUid : job.pouchUid || null,
    consumeTempAtTurn: !!job.consumeTempAtTurn,
    tempUids: job.tempUids || [],
    swapPair: job.swapPair || null,
    zeroCost: !!job.zeroCost,
    decayEachTurn: !!job.decayEachTurn,
    costDecayPerTurn: job.costDecayPerTurn,
    sourceCardId: job.sourceCardId || null,
    pool: job.pool || null,
    copies: job.copies,
    castOnDraw: job.castOnDraw,
  };
}

/**
 * Explicit candidates use the historical first-three slice and carry deck-bottom
 * metadata even when the job's UID array is absent.
 * @param {ExplicitDiscoverQueueJob} job
 * @returns {ExplicitDiscoverState}
 */
export function buildExplicitDiscoverState(job) {
  return {
    ...queuedStateFields(job),
    options: job.explicit.slice(0, 3),
    deckBottom: !!job.deckBottom,
    deckBottomUids: job.explicitUids || [],
  };
}

/** @param {DiscoverQueueJob} job @param {DiscoverCard[]} options @returns {RandomDiscoverState} */
export function buildRandomDiscoverState(job, options) {
  return { ...queuedStateFields(job), options };
}

/** @param {DiscoverCard[]} options @param {CardPlayUid} pouchUid @returns {PouchDiscoverState} */
export function buildPouchDiscoverState(options, pouchUid) {
  return { options, n: 1, act: 'pouch', pouchUid, pred: null };
}
