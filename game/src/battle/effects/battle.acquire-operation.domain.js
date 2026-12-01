import { legacyDeckBottomCandidateCount } from '../../cards/card-legacy-battle-policy.js';
import { parsePoolNoun } from './effect-steps.ctx.js';
import { scavengeText } from '../../core/scavenge-terminology.js';
import { createCardGenerationScope } from '../runtime/battle.card-generation.js';

/** Card acquisition uses the caller's discover queue, deck and random source. */
export function createAcquireOperation({ getAllCards, getMyClass, deckBottomCount, takeDeckBottom,
  findCard, queueDiscoverTracked, prepareDiscoverJob = (_card, job) => job, randomDiscoverCard, addDeckCard, shuffleDeck, addTempCard, esc, log,
  generationScope = createCardGenerationScope(), generateTempCard, generateDeckCard,
  getConsumedPile, restoreConsumedCard, randomBattle }) {
  const generateHand = generateTempCard || (select => generationScope.generate(select, tpl => {
    const uid = addTempCard(tpl);
    if (uid) generationScope.recordCreated();
    return uid;
  }));
  const generateDeck = generateDeckCard || (select => generationScope.generate(select, tpl => {
    const uid = addDeckCard(tpl);
    if (uid) generationScope.recordCreated();
    return uid;
  }));
  // —— A3 第三批（G3 acquire 族，2026-09-25）：结构化 acquire/coins 结算 ——
  // 池范围按现行卡牌文本与对应结构化规则；现行文案见 docs/game-compendium.md。
  // 池谓词（B6 定版「池谓词复用 parsePoolNoun 语义；注意 isRandomObtainable 口径」）：
  //   {kind:'moves', cost?} —— v1 discover 结构化池形状，与 selection-flow structuredPred 同款（武术/法术 + 可选费用）；
  //   其他非空 kind —— 中文池名词直透 parsePoolNoun（'武术'/'装备'/'火球'/'2费招式'/'能施加诅咒的招式'/
  //   '传说'…）；parsePoolNoun 未识别时再试 named 具体卡名通道（'二次爆炸'/'流光照影'——
  //   文本路径 deck.gainNamed 的 find-by-name 口径，parsePoolNoun 名词清单不含具体卡名）；
  //   仍无命中 → null = 通用随机池。
  // 随机抽卡单源 randomDiscoverCard（battle.discover-flow → buildDiscoverPool）：
  //   pred 指定池排除 生物/事件/资源/衍生，非职业卡沿历史口径不叠 isRandomObtainable
  //   （三重火球「2 张火球」等指定获取语义不受资格门影响）；
  //   职业卡门（2026-10-21 反馈#2）：指定池里的职业卡（isClassCard，含带 cls 的卡）
  //   一律排除，除非谓词带 allowClassCards
  //   （parsePoolNoun「本职业/其它职业」等显式声明职业池的名词）；
  //   无 pred 通用池仍走 isRandomObtainable（排除 初始/职业/衍生/棱彩/能力卡/生物/unrandom）
  //   并另排 道具/资源——与文本路径发现/随机获取同源。
  function acquirePoolPred(pool, myClass) {
    if (!pool || typeof pool !== 'object' || typeof pool.kind !== 'string' || !pool.kind.trim()) return null;
    if (pool.kind === 'moves') {
      const cost = pool.cost;
      return card => ['武术', '法术'].includes(card.type) && (cost === undefined || (+card.cost || 0) === cost);
    }
    const noun = parsePoolNoun(pool.kind, myClass);
    if (noun) return noun;
    // named 具体卡名（熔岩爆破「获得 1 张『二次爆炸』」/流光斩「将流光照影洗入牌库」）：
    // 精确同名卡存在才收窄为指定池，否则维持 null 交回通用池（与文本路径「未识别 → 通用池」一致）
    const name = scavengeText(pool.kind);
    const named = typeof getAllCards === 'function' && getAllCards().find(c => scavengeText(c.name) === name);
    return named ? card => scavengeText(card.name) === name : null;
  }

  // dest 三向（G3 行「去向 hand|deck|discover」，缺省 discover——发现面板三选一是本域辨识度最高的
  // 获取途径，与 v1 discover op 口径连续）：
  //   'hand'    随机/指定直发置入手牌（addTempCard；江湖救急-改/基础开发/厄运/三重火球先例），同名可重复；
  //   'deck'    洗入本场真实牌库（addDeckCard + shuffleDeck，所有模式共用）；
  //   'discover' 走发现面板 queueDiscover（面板原生 n 展开、防重、act/费用修饰）。
  // act 修饰（G3 行「动作 play|playKeep|dup|zeroCost|costMinusOne|decay|noInfuse」）按 dest×act 组合门放行：
  //   discover：play/playKeep/dup（面板原生 act，pickDiscover 直接施放/施放+入手/×2 置手）、
  //             zeroCost/decay（面板 zeroCost/decayEachTurn 费用修饰）——全部有既有机制承载；
  //             noInfuse：进入发现选择，仅所选临时实例免注能（不修改候选模板）。
  //   hand：dup（本体+复制 ×2 置手，二刀流语义）、noInfuse（模板透传 _noInfuse，灵能召唤先例）；
  //         play/playKeep 需要面板外的直接施放执行通道（既有文本路径一律经发现面板承载）——pending；
  //         zeroCost/decay 需 cardOverrides/费用衰减登记（selection-flow 内部态，无对外端口）——pending。
  //   deck：dup（×2 洗入）、zeroCost（固定0费）、costMinusOne（原费用减1，最低0）、
  //         noInfuse（模板透传）；费用只修改本次获取的副本，牌库模板保持原值。
  //         play/playKeep 同 hand 理由 pending；decay（逐回合 -1 费）对牌库中的卡无结算观测点——pending。
  // dest×act and unconsumed filter are rejected by the complete-list capability guard.
  /** @param {() => boolean} [current] Whether the original rule execution still owns the battle. */
  function resolveAcquireOperation(card, operation, current = () => true, sourceUid = null) {
    return generationScope.run(() => resolveAcquireCommitted(card, operation, current, sourceUid));
  }
  function resolveAcquireCommitted(card, operation, current, sourceUid) {
    if (!current()) return true;
    // Existing instances retain their UID and never consume the generation budget.
    if (operation.pool?.kind === '消耗牌堆') {
      let restored = 0;
      for (let index = 0; index < operation.n; index++) {
        if (!current()) return true;
        const candidates = [];
        const pile = getConsumedPile();
        if (!current()) return true;
        for (const uid of pile) {
          if (uid === sourceUid) continue;
          const entry = findCard(uid);
          if (!current()) return true;
          if (entry?.card.type === operation.filter.type) candidates.push(uid);
        }
        if (!candidates.length) break;
        const roll = randomBattle('generation');
        if (!current()) return true;
        const uid = candidates[Math.floor(roll * candidates.length)];
        if (restoreConsumedCard(uid, current)) restored++;
        if (!current()) return true;
      }
      log(`[[icon:cards]] <b>${esc(card.name)}</b>：${restored ? `从消耗牌堆取回 ${restored} 张法术牌，费用变为 0` : '消耗牌堆中没有可取回的法术牌'}`, restored ? 'loot' : 'dim');
      return true;
    }
    const myClass = typeof getMyClass === 'function' ? getMyClass() : null;
    if (!current()) return true;
    // M2：pool.kind '牌库底'——只从本场实际牌库底发现，空库不降级随机获取。
    if (operation.pool?.kind === '牌库底') {
      // 挖宝的旧实例曾存 n:1；它表示选一张，实际候选固定读取底部三张。
      const takeCount = legacyDeckBottomCandidateCount(card, operation.n);
      const take = Math.min(takeCount, deckBottomCount());
      if (!current()) return true;
      const uids = takeDeckBottom(take);
      if (!current()) return true;
      const cards = [];
      for (const uid of uids) {
        const found = findCard(uid);
        if (!current()) return true;
        if (found?.card) cards.push(found.card);
      }
      if (cards.length) {
        queueDiscoverTracked({ n: 1, explicit: cards, explicitUids: uids, deckBottom: true, sourceCardId: card.id });
        if (!current()) return true;
        const message = `[[icon:question]] <b>${esc(card.name)}</b>：翻开牌库底 ${cards.length} 张——选 1 张入手，其余放回牌库底`;
        if (!current()) return true;
        log(message, 'loot');
      } else {
        const message = `[[icon:cards]] <b>${esc(card.name)}</b>：牌库底没有可取的卡牌`;
        if (!current()) return true;
        log(message, 'dim');
      }
      return true;
    }
    // M1：filter 基础扩展——在池谓词上叠加 { type, cost, costMax } 约束（武装「抽 2 张装备牌」、
    // ev19 箭系列式需求的第一批）。named 具体卡名直取不受 filter 影响（指定获取语义，
    // 「获得 1 张『二次爆炸』」不存在再过滤）。filter 存在时随机抽卡走指定池口径
    // （randomDiscoverCard 的 pred 分支，排除 生物/事件/资源/衍生）。
    const dest = operation.dest || 'discover';
    const act = operation.act;
    let pred, label, poolSuffix, drawOne;
    let prepared = false;
    function preparePool() {
      const basePred = acquirePoolPred(operation.pool, myClass);
      if (!current()) return;
      const filter = operation.filter;
      const filterPred = filter ? candidate => {
        if (filter.type !== undefined && candidate.type !== filter.type) return false;
        if (filter.cost !== undefined && (+candidate.cost || 0) !== filter.cost) return false;
        if (filter.costMax !== undefined && (+candidate.cost || 0) > filter.costMax) return false;
        if (Array.isArray(filter.exceptIds) && filter.exceptIds.includes(candidate.id)) return false;
        return true;
      } : null;
      pred = basePred && filterPred ? candidate => basePred(candidate) && filterPred(candidate)
        : (filterPred || basePred);
      if (pred && /** @type {{ allowClassCards?: boolean } | null} */ (/** @type {unknown} */ (basePred))?.allowClassCards === true) {
        /** @type {{ allowClassCards?: boolean }} */ (/** @type {unknown} */ (pred)).allowClassCards = true;
      }
      // 面板日志的池名（文本路径 discover.pool 同款：名词去尾「的」+ 限制池括注）
      label = pred ? scavengeText(operation.pool.kind === 'moves' ? '招式' : operation.pool.kind).replace(/的$/, '') : '';
      poolSuffix = pred ? `【${esc(label)}】（限制卡池）` : '';
      if (!current()) return;
      // named 精确同名卡直取保留原获取资格，类型/系列池仍走随机选择。
      const namedExact = typeof getAllCards === 'function' && pred
        ? getAllCards().find(c => scavengeText(c.name) === scavengeText(operation.pool.kind)) : null;
      if (!current()) return;
      drawOne = namedExact ? () => ({ ...namedExact }) : () => randomDiscoverCard(pred);
      prepared = true;
    }
    // act 在直发路径的模板修饰：zeroCost 固定为0，costMinusOne 原费用减1；noInfuse 透传 _noInfuse
    const decorate = tpl => {
      if (act === 'zeroCost') return { ...tpl, cost: 0 };
      if (act === 'costMinusOne') return { ...tpl, cost: Math.max(0, (+tpl.cost || 0) - 1) };
      if (act === 'noInfuse') return { ...tpl, _noInfuse: true };
      return { ...tpl };
    };

    if (dest === 'discover') {
      preparePool();
      if (!current()) return true;
      const job = prepareDiscoverJob(card, {
        n: operation.n,
        pred,
        act: ['play', 'playKeep', 'dup', 'noInfuse'].includes(act) ? act : undefined,
        zeroCost: act === 'zeroCost' ? true : undefined,
        decayEachTurn: act === 'decay' ? true : undefined,
        sourceCardId: card.id,
      });
      if (!current()) return true;
      queueDiscoverTracked(job);
      if (!current()) return true;
      const actLabel = act === 'play' ? '发现并直接施放' : act === 'playKeep' ? '发现（施放 1 张，其余入手）'
        : act === 'noInfuse' ? '发现（所选牌无需注能）' : act === 'zeroCost' ? '发现（入手后费用变为 0）' : act === 'decay' ? '发现（每回合开始费用 -1）' : '发现';
      const message = `[[icon:question]] <b>${esc(card.name)}</b>：${actLabel} ${operation.n} 张${poolSuffix}卡牌`;
      if (!current()) return true;
      log(message, 'sys');
      return true;
    }

    // 直发逐张取卡并立即入区；dup 副本在首份入区后克隆，保持获取触发顺序。
    const toDeck = dest === 'deck';
    const generate = toDeck ? generateDeck : generateHand;
    const gained = [];
    let emptyPool = false;
    let attempted = false;
    for (let k = 0; k < operation.n; k++) {
      if (!current()) return true;
      let c, tpl;
      const uid = generate(() => {
        attempted = true;
        if (!prepared) preparePool();
        if (!current()) return null;
        c = drawOne();
        if (!current()) return null;
        if (!c) { emptyPool = true; return null; }
        return tpl = decorate(c);
      });
      if (!current()) return true;
      if (!uid) break;
      gained.push(c.name);
      if (act === 'dup') {
        const duplicate = generate(() => ({ ...tpl }));
        if (!current()) return true;
        if (duplicate) gained.push(c.name);
        else break;
      }
    }
    if (!current()) return true;
    if (gained.length) {
      const counts = {};
      gained.forEach(name => { counts[name] = (counts[name] || 0) + 1; });
      const detail = Object.keys(counts).map(name => `【${esc(name)}】×${counts[name]}`).join('、');
      if (!current()) return true;
      if (toDeck) {
        const deckSize = shuffleDeck();
        if (!current()) return true;
        const message = `[[icon:recycle]] <b>${esc(card.name)}</b>：将 ${detail} 洗入牌库（牌库 ${deckSize} 张，已洗混）`;
        if (!current()) return true;
        log(message, 'sys');
      } else {
        const message = `[[icon:cards]] <b>${esc(card.name)}</b>：获得 ${detail}${poolSuffix ? `（${esc(label)}池）` : ''}（战斗内临时卡，战后消散）`;
        if (!current()) return true;
        log(message, 'loot');
      }
    } else if (emptyPool || !attempted && !generationScope.exhausted) {
      const message = `[[icon:question]] <b>${esc(card.name)}</b>：卡池里没有符合条件的卡牌`;
      if (!current()) return true;
      log(message, 'dim');
    }
    return true;
  }

  return { resolveAcquireOperation };
}
