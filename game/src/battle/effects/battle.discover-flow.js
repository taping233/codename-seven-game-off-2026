// @ts-check
import { isFiniteResultError } from '../../core/finite-result.js';
import { clone, esc } from '../../core/shared.js';
import { buildDiscoverPool, isDiscoverClassAllowed, pickRandomDiscoverCandidate } from './battle.discover-candidates.js';
import { createCardGenerationScope } from '../runtime/battle.card-generation.js';
import {
  buildExplicitDiscoverState,
  buildRandomDiscoverState,
} from './battle.discover-state.js';

/** @typedef {import('../battle.play-submission.types.js').CardPlayUid} CardPlayUid */
/** @typedef {import('./battle.discover-state.js').DiscoverCard & { pouchUid?: CardPlayUid }} DiscoverCard */
/** @typedef {import('./battle.discover-state.js').DiscoverCardPredicate} DiscoverCardPredicate */
/** @typedef {import('./battle.discover-state.js').DiscoverQueueJob} DiscoverQueueJob */
/** @typedef {import('./battle.discover-state.js').DiscoveringState} DiscoveringState */
/** @typedef {import('./battle.discover-state.js').StructuredDiscoverPool} StructuredDiscoverPool */

/** @typedef {{ card: DiscoverCard }} DiscoverCardEntry */
/**
 * @typedef {{
 *   special: 'ruleCostDecay', uid: CardPlayUid, sourceCardId?: string | null, amount: number
 * } | { special: 'costDecay', uid: CardPlayUid } | { special: 'consumeTemps', uids: CardPlayUid[], cardName: string }} DiscoverDelayedEffect
 */

/**
 * @typedef {object} DiscoverFlowPorts
 * @property {{
 *   all: () => DiscoverCard[],
 *   isRandomObtainable: DiscoverCardPredicate,
 *   sellPrice: (card: DiscoverCard) => number,
 *   findByUid: (uid: CardPlayUid) => DiscoverCardEntry | null,
 *   addTempCard: (card: DiscoverCard, presentation?: { source: 'pouch' | 'discover-cast' }) => string,
 *   addDeckCard?: (card: DiscoverCard) => string,
 *   generationScope?: ReturnType<typeof createCardGenerationScope>,
 *   generateTempCard?: (select: () => DiscoverCard | null, presentation?: { source: 'pouch' | 'discover-cast' }) => string,
 *   generateDeckCard?: (select: () => DiscoverCard | null) => string,
 *   moveDeckCardToHand?: (uid: CardPlayUid) => boolean,
 *   queueCardExecution: (uid: CardPlayUid, card: DiscoverCard, fuelUids: CardPlayUid[], target: unknown, freeCost: boolean, requirementsPaid?: boolean, paymentUids?: CardPlayUid[], onResolved?: (() => void) | null, submission?: unknown, directRelease?: boolean) => unknown,
 *   fireCatGift: (card: DiscoverCard) => void
 * }} cards
 * @property {{ getJobs: () => DiscoverQueueJob[], get: () => DiscoveringState, set: (state: DiscoveringState) => void, requestRender: () => void, hasPending?: () => boolean }} interaction
 * @property {{ next: () => number }} random
 * @property {{ castUnchosen?: () => boolean, randomAliveTarget?: () => unknown, currentClass: () => string | null | undefined, battleActive?: () => boolean, firstAliveTarget: () => unknown, hasAliveFoes: () => boolean, sweepDead: () => void, finishVictory: () => void }} battle
 * @property {{ shuffleDeck?: () => void, returnToDeckBottom: (uids: CardPlayUid[]) => void, addArmor: (amount: number) => number, setCardOverride: (uid: CardPlayUid, card: DiscoverCard) => void, enqueueDelayed: (effect: DiscoverDelayedEffect) => void, swapCardCosts: (firstUid: CardPlayUid, secondUid: CardPlayUid) => void, removeOwnedCard?: (uid: CardPlayUid) => void }} effects
 * @property {{ log: (message: string, kind?: string) => void }} output
 */

/**
 * Owns queued discovery generation and selection effects through narrow runtime ports.
 * @param {DiscoverFlowPorts} ports
 */
export function createBattleDiscoverFlow(ports) {
  const { cards, interaction, random, battle, effects, output } = ports;
  const generationScope = cards.generationScope || createCardGenerationScope();
  const generateTemp = cards.generateTempCard ? (select, presentation) => cards.generateTempCard(select, presentation)
    : (select, presentation) => generationScope.generate(select, card => {
      const uid = presentation === undefined ? cards.addTempCard(card) : cards.addTempCard(card, presentation);
      if (uid) generationScope.recordCreated();
      return uid;
    });
  const generateDeck = cards.generateDeckCard ? select => cards.generateDeckCard(select)
    : select => generationScope.generate(select, card => {
      const uid = cards.addDeckCard(card);
      if (uid) generationScope.recordCreated();
      return uid;
    });
  let roundSerial = 0;
  /** @param {NonNullable<DiscoveringState>} state */
  const open = state => interaction.set({ ...state, roundId: ++roundSerial, canCancel: true,
    cancelLabel: '结束发现', sourceCommit: 'committed' });

  /**
   * Public compatibility path for one-off discovery calls: catalog is reread on
   * every call so custom predicates can observe dynamic catalog/class state.
   * @param {DiscoverCardPredicate | null | undefined} pred
   * @param {string | null | undefined} rarity
   * @param {boolean | string | null | undefined} otherCls
   * @returns {DiscoverCard | null | undefined}
   */
  function randomDiscoverCard(pred, rarity, otherCls) {
    const pool = buildDiscoverPool(cards.all(), {
      myClass: battle.currentClass(),
      pred,
      rarity,
      otherCls: !!otherCls,
      isRandomObtainable: cards.isRandomObtainable,
    });
    return pickRandomDiscoverCandidate(pool, random.next);
  }

  function processDiscoverQueue() {
    const jobs = interaction.getJobs();
    if (interaction.get() || interaction.hasPending?.() || !jobs.length) return;
    const job = jobs.shift();
    if (!job) return;
    if (job.continueDiscovery) { job.continueDiscovery(); return; }

    if (job.fixedOptions?.length) {
      // Cached generated cards obey the same profession gate as fresh draws.
      // Deck-bottom and stored cards select existing owned instances.
      const options = job.deckBottom || job.act === 'pouch' ? job.fixedOptions
        : job.fixedOptions.filter(card => isDiscoverClassAllowed(card, {
          pred:job.pred, rarity:job.rarity, otherCls:!!job.otherCls,
        }));
      if (typeof job.confirmedIndex === 'number' && Number.isInteger(job.confirmedIndex)) {
        const selected = job.fixedOptions[job.confirmedIndex];
        const index = selected ? options.indexOf(selected) : -1;
        if (index < 0) {
          output.log('[[icon:cross]] 该候选不符合当前发现卡池，未获得卡牌', 'warn');
          return;
        }
        open(buildRandomDiscoverState(job, options));
        pickDiscover(index);
        return;
      }
      if (options.length) {
        open(buildRandomDiscoverState(job, options));
        interaction.requestRender();
        return;
      }
    }
    /** @type {DiscoverCardPredicate | null} */
    const legacyPred = job.rarity ? (card => card.rarity === job.rarity)
      : job.otherCls ? (card => card.rarity === '职业' && !!card.cls && card.cls !== battle.currentClass())
      : null;
    // 显式职业池（其它职业发现，如江湖救急）：谓词带 allowClassCards 标记过职业卡门（反馈#2）
    if (job.otherCls && legacyPred) {
      /** @type {{ allowClassCards?: boolean }} */ (/** @type {unknown} */ (legacyPred)).allowClassCards = true;
    }
    const structuredPool = job.pool;
    /** @type {DiscoverCardPredicate | null} */
    const structuredPred = structuredPool?.kind === '法术' ? card => card.type === '法术'
      : structuredPool?.kind === 'moves'
      ? card => ['武术', '法术'].includes(card.type || '') && (structuredPool.cost === undefined || (Number(card.cost) || 0) === structuredPool.cost)
      // 传说池（闪耀通行证「从传说卡中发现」）：资格边界由 buildDiscoverPool 收口——
      // 职业卡过职业卡门（反馈#2），其余资格沿指定池历史口径
      : structuredPool?.kind === 'legendary'
        ? card => card.rarity === '传说'
        : null;
    if (structuredPool && !structuredPred) {
      output.log(`[[icon:cross]] 无法发现：不支持的结构化卡池「${esc(structuredPool.kind || '未知')}」`, 'warn');
      return;
    }
    const pred = job.pred || structuredPred || legacyPred;

    // Explicit candidates are authoritative and keep their original card references.
    if (job.explicit && job.explicit.length) {
      const explicitJob = { ...job, explicit: job.explicit };
      open(buildExplicitDiscoverState(explicitJob));
      interaction.requestRender();
      return;
    }

    // Internal predicates are stable during this synchronous panel build; custom
    // predicates retain the old per-draw catalog read and invocation sequence.
    const batchPool = job.pred ? null : buildDiscoverPool(cards.all(), {
      myClass: battle.currentClass(),
      pred,
      rarity: job.rarity,
      otherCls: !job.pred && !job.rarity ? !!job.otherCls : null,
      isRandomObtainable: cards.isRandomObtainable,
    });
    const drawCandidate = () => batchPool
      ? pickRandomDiscoverCandidate(batchPool, random.next)
      : randomDiscoverCard(pred, job.rarity, !job.pred && !job.rarity ? job.otherCls : null);

    const options = [];
    const taken = new Set();
    const names = new Set();
    const optionCap = 3;
    /** @param {DiscoverCard | null | undefined} card */
    const clash = card => !!card && (taken.has(card.id) || names.has(card.name));
    for (let i = 0; i < optionCap && options.length < optionCap; i++) {
      let card = drawCandidate();
      let guard = 0;
      while (clash(card) && guard++ < 40) card = drawCandidate();
      if (card && !clash(card)) {
        taken.add(card.id);
        names.add(card.name);
        options.push(card);
      }
    }
    if (!options.length) {
      output.log('（没有符合条件的卡牌可发现）', 'dim');
      return;
    }
    open(buildRandomDiscoverState(job, options));
    interaction.requestRender();
  }

  /** @param {number | string} index */
  function pickDiscover(index) {
    return generationScope.run(() => pickDiscoverCommitted(index), { fresh: true });
  }
  function pickDiscoverCommitted(index) {
    // D-4（2026-09-29 U7）：终局入口守卫——STS2 CardSelectCmd 的 IsEnding 同位。战斗已收尾
    // （finish 后 stale 回调 / agent 自动选牌竞态）时静默拒绝，不再向拆空的战场加临时牌并入队
    // 出牌；口径同 battle.engine.js 请求时守卫（!G?.battleActive）。可选端口未接线时行为不变。
    if (battle.battleActive && !battle.battleActive()) return;
    const state = interaction.get();
    if (!state || state.choiceApplied) return;
    const candidate = state.options[+index];
    if (!candidate) return;
    const choiceRequest = generationScope.currentRequest;
    state.choiceApplied = true;
    // Only the chosen instance receives the modifier; catalog/options stay immutable.
    /** @type {DiscoverCard} */
    const card = state.act === 'noInfuse' ? { ...candidate, _noInfuse:true } : candidate;

    const queuedState = 'tempUids' in state;
    const n = state.n;
    const rarity = queuedState ? state.rarity : undefined;
    const pred = queuedState ? state.pred : undefined;
    const act = state.act;
    const options = state.options;
    const priceArmor = queuedState && state.priceArmor;
    const pouchUid = state.pouchUid;
    const consumeTempAtTurn = queuedState && state.consumeTempAtTurn;
    const tempUids = queuedState ? state.tempUids : [];
    const swapPair = queuedState ? state.swapPair : null;
    const deckBottom = 'deckBottom' in state ? state.deckBottom : false;
    const deckBottomUids = 'deckBottomUids' in state ? state.deckBottomUids || [] : [];
    const pickedDeckUid = deckBottom ? deckBottomUids[+index] : null;
    const zeroCost = queuedState && state.zeroCost;
    const decayEachTurn = queuedState && state.decayEachTurn;
    const costDecayPerTurn = queuedState ? state.costDecayPerTurn : undefined;
    const sourceCardId = queuedState ? state.sourceCardId : null;
    const pool = queuedState ? state.pool : null;

    // 反馈#5b（2026-10-21 老板定版）：「直接释放/直接施放」词条释放注能卡时视为已注能——
    // 允许释放、按已注能效果结算；不消耗注能材料，也不增加累计注能材料数。
    // 纯注能牌不再「未注能留手」；留手规则仅保留给不含释放动作的纯发现（无 act）路径。
    const directRelease = ['play', 'potion', 'playKeep', 'pouch'].includes(act || '');
    const infusedNote = directRelease ? '（视为已注能，不消耗注能材料）' : '';
    interaction.set(null);
    const jobs = interaction.getJobs();
    const baseline = jobs.length;
    /** @param {() => void} callback */
    const defer = callback => {
      jobs.splice(Math.max(0, jobs.length - baseline), 0, { n: 0, continueDiscovery: callback });
      processDiscoverQueue();
    };
    const nextRound = () => {
      battle.sweepDead();
      if (!battle.hasAliveFoes()) { battle.finishVictory(); return; }
      if (n > 1) jobs.unshift({ n: n - 1, rarity, pred, act, priceArmor: !!priceArmor, pouchUid,
        consumeTempAtTurn: !!consumeTempAtTurn, tempUids, swapPair,
        zeroCost: !!zeroCost, decayEachTurn: !!decayEachTurn, costDecayPerTurn, sourceCardId, pool });
      else if (consumeTempAtTurn && tempUids.length)
        effects.enqueueDelayed({ special: 'consumeTemps', uids: [...tempUids], cardName: '江湖救急' });
      else if (swapPair && swapPair.length >= 2) effects.swapCardCosts(swapPair[0], swapPair[1]);
      processDiscoverQueue();
      interaction.requestRender();
    };
    const finishChoice = () => generationScope.withRequest(choiceRequest, () => {
      if (generationScope.exhausted) { nextRound(); return; }
      const remaining = options.filter(option => option !== candidate && ['武术', '法术'].includes(option.type || ''));
      if (battle.castUnchosen?.() && ['武术', '法术'].includes(card.type || '') && remaining.length && battle.hasAliveFoes()) {
        const uid = generateTemp(() => {
          const extra = remaining.length === 1 ? remaining[0] : remaining[Math.floor(random.next() * remaining.length)];
          return clone(extra);
        }, { source: 'discover-cast' });
        if (!uid) { nextRound(); return; }
        const entry = cards.findByUid(uid);
        if (!entry) throw new Error(`Missing unchosen card: ${uid}`);
        const result = cards.queueCardExecution(uid, entry.card, [], battle.randomAliveTarget?.() || battle.firstAliveTarget(), true, false, [], () => defer(nextRound), null, true);
        if (result === false && !interaction.hasPending?.()) defer(nextRound);
      } else nextRound();
    });
    const chosenResolved = () => defer(finishChoice);
    if (deckBottom && deckBottomUids.length) {
      const pickedUid = deckBottomUids[+index] != null ? deckBottomUids[+index] : null;
      const rest = deckBottomUids.filter(uid => uid !== pickedUid);
      if (rest.length) effects.returnToDeckBottom(rest);
    }

    const acquireTriggers = card.rules?.triggers?.onAcquire;
    const hasStructuredAcquire = Array.isArray(acquireTriggers) && acquireTriggers.length > 0;
    if (act !== 'pouch' && !hasStructuredAcquire) cards.fireCatGift(card);

    if (act === 'play' || act === 'potion') {
      const uid = generateTemp(() => card, { source: 'discover-cast' });
      if (!uid) { chosenResolved(); interaction.requestRender(); return; }
      output.log(`[[icon:question]] 发现：【<b>${esc(card.name)}</b>】并直接施放${infusedNote}（免费用 · 本场生成：使用或消耗后进入消耗区，未用则战后消散）`, 'loot');
      const entry = cards.findByUid(uid);
      if (!entry) throw new Error(`Missing discovered card after add: ${uid}`);
      const result = cards.queueCardExecution(uid, entry.card, [], battle.firstAliveTarget(), true, false, [], chosenResolved, null, true);
      if (result === false && !interaction.hasPending?.()) chosenResolved();
    } else if (act === 'playKeep') {
      const uid = generateTemp(() => card, { source: 'discover-cast' });
      if (!uid) { chosenResolved(); interaction.requestRender(); return; }
      output.log(`[[icon:question]] 发现：【<b>${esc(card.name)}</b>】并直接施放${infusedNote}（本场生成：使用或消耗后进入消耗区，未用则战后消散）`, 'loot');
      const entry = cards.findByUid(uid);
      if (!entry) throw new Error(`Missing discovered card after add: ${uid}`);
      const result = cards.queueCardExecution(uid, entry.card, [], battle.firstAliveTarget(), true, false, [], chosenResolved, null, true);
      if (result === false && !interaction.hasPending?.()) chosenResolved();
      if (!generationScope.exhausted) for (const option of options.filter(option => option.id !== card.id)) {
        if (!generateTemp(() => option)) break;
        output.log(`[[icon:cards]] 其余的【<b>${esc(option.name)}</b>】置入手牌`, 'loot');
      }
    } else if (act === 'pouch') {
      let pouchEntry;
      const uid = generateTemp(() => {
        pouchEntry = pouchUid != null && pouchUid !== '' ? cards.findByUid(pouchUid) : null;
        const pouch = pouchEntry?.card._pouch;
        if (Array.isArray(pouch)) {
          const pouchIndex = pouch.findIndex(pouchCard => pouchCard.id === card.id);
          if (pouchIndex >= 0) pouch.splice(pouchIndex, 1);
        }
        if (card.pouchUid != null && card.pouchUid !== '' && effects.removeOwnedCard) effects.removeOwnedCard(card.pouchUid);
        return card;
      }, { source: 'pouch' });
      if (!uid) { chosenResolved(); interaction.requestRender(); return; }
      output.log(`[[icon:question]] <b>法师锦囊</b>：施放其中的【<b>${esc(card.name)}</b>】${infusedNote}（锦囊余 ${pouchEntry && Array.isArray(pouchEntry.card._pouch) ? pouchEntry.card._pouch.length : 0} 张）`, 'loot');
      const entry = cards.findByUid(uid);
      if (!entry) throw new Error(`Missing discovered card after add: ${uid}`);
      const result = cards.queueCardExecution(uid, entry.card, [], battle.firstAliveTarget(), true, false, [], chosenResolved, null, true);
      if (result === false && !interaction.hasPending?.()) chosenResolved();
    } else if (act === 'stellarCopies' || act === 'copyToDeck') {
      if (!cards.addDeckCard || !effects.shuffleDeck) throw new Error('Missing stellarCopies deck ports');
      const selectedUid = generateTemp(() => clone(card));
      if (!selectedUid) { chosenResolved(); interaction.requestRender(); return; }
      const copies = act === 'stellarCopies' ? 2 : state.copies || 0;
      const castOnDraw = act === 'stellarCopies' ? true : !!state.castOnDraw;
      let copied = 0;
      for (let i = 0; i < copies; i++) {
        if (!generateDeck(() => ({ ...clone(card), ...(castOnDraw ? { _castOnDraw: true } : {}) }))) break;
        copied++;
      }
      effects.shuffleDeck();
      output.log(`[[icon:question]] 发现：【<b>${esc(card.name)}</b>】置入手牌，将 ${copied} 张复制洗入牌库${castOnDraw ? '（抽到时免费施放，仍需满足注能和其他使用条件）' : ''}`, 'loot');
    } else if (act === 'dup') {
      let created = 0;
      for (let copy = 0; copy < 2; copy++) {
        if (!generateTemp(() => card)) break;
        created++;
      }
      if (created) output.log(`[[icon:question]] 发现：【<b>${esc(card.name)}</b>】并额外获得 ${created - 1} 张复制（×${created} 置入手牌 · 本场生成：使用或消耗后进入消耗区，未用则战后消散）`, 'loot');
    } else {
      let uid;
      if (pickedDeckUid != null && pickedDeckUid !== '' && cards.moveDeckCardToHand) {
        if (!cards.moveDeckCardToHand(pickedDeckUid)) throw new Error('Deck discovery source is unavailable');
        uid = pickedDeckUid;
      } else {
        uid = generateTemp(() => card);
        if (!uid) { chosenResolved(); interaction.requestRender(); return; }
      }
      output.log(`[[icon:question]] 发现：【<b>${esc(card.name)}</b>】${pickedDeckUid != null && pickedDeckUid !== '' && cards.moveDeckCardToHand ? '从牌库置入手牌' : '置入手牌（本场生成：使用或消耗后进入消耗区，未用则战后消散）'}`, 'loot');
      if (priceArmor) {
        const price = cards.sellPrice(card);
        let armor = null;
        try {
          armor = effects.addArmor(price);
        } catch (error) {
          if (!isFiniteResultError(error)) throw error;
          output.log('[[icon:plate]] 护甲加成无法计算，已跳过本次加成', 'warn');
        }
        if (armor !== null) output.log(`[[icon:plate]] <b>挖宝</b>：【${esc(card.name)}】价格 ${price} → 获得 ${price} 点护甲（当前 ${armor}）`, 'sys');
      }
      if (consumeTempAtTurn) tempUids.push(uid);
      if (swapPair) swapPair.push(uid);
      if (zeroCost) {
        effects.setCardOverride(uid, { ...card, cost: 0, _baseCost: card.cost });
        output.log(`[[icon:bolt]] 发现：【<b>${esc(card.name)}</b>】费用变为 0`, 'loot');
      }
      if (costDecayPerTurn !== undefined && costDecayPerTurn > 0) {
        effects.enqueueDelayed({ special: 'ruleCostDecay', uid, sourceCardId, amount: costDecayPerTurn });
        output.log(`[[icon:hourglass]] 发现：【<b>${esc(card.name)}</b>】每回合开始费用 -${costDecayPerTurn}`, 'sys');
      } else if (decayEachTurn) {
        effects.enqueueDelayed({ special: 'costDecay', uid });
        output.log(`[[icon:hourglass]] 发现：【<b>${esc(card.name)}</b>】每回合开始费用 -1`, 'sys');
      }
    }

    if (!directRelease) chosenResolved();
    interaction.requestRender();
  }

  /** @param {string | number | null} [expectedRoundId] */
  function cancelDiscover(expectedRoundId) {
    const state = interaction.get();
    if (!state || (expectedRoundId != null && state.roundId !== expectedRoundId)
      || battle.battleActive && !battle.battleActive()) return false;
    interaction.set(null);
    if ('deckBottom' in state && state.deckBottom && state.deckBottomUids?.length) effects.returnToDeckBottom(state.deckBottomUids);
    // Previously confirmed temporary rewards still expire even when later picks are declined.
    if ('tempUids' in state && state.consumeTempAtTurn && state.tempUids?.length)
      effects.enqueueDelayed({ special: 'consumeTemps', uids: [...state.tempUids], cardName: '江湖救急' });
    output.log('[[icon:question]] 已结束本次发现，放弃尚未确认的奖励；此前用牌与已结算效果保留', 'sys');
    interaction.requestRender();
    return true;
  }

  return { randomDiscoverCard, processDiscoverQueue, pickDiscover, cancelDiscover };
}
