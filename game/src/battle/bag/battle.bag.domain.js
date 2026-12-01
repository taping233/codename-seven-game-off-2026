import { withPreparedDiscovery, claimPreparedDiscovery } from '../effects/battle.discover-preview.js';
import { createCardGenerationScope } from '../runtime/battle.card-generation.js';
import { esc } from '../../core/shared.js';
import { itemTargetSideFor } from '../effects/battle.target-rules.js';
import { createM2Domain } from '../effects/effect-steps.m2.domain.js';
import { slamSkillFor } from './battle.slam-skill.js';
import { readConsumedPile, takeConsumedCard as takeFromConsumedPile } from './battle.consumed-pile.js';
import { triggerExecutionPlan } from '../../cards/card-execution-plan.js';
import { createCardRuleExecution } from '../effects/battle.rule-guard.js';

/** @typedef {boolean | { status: 'needs-input' } | Promise<boolean>} BattleItemUseResult */

/** Instance-owned state and host services are captured explicitly. */
export function createBagDomain(context) {
const instanceRuntime = context.runtime;
const hostAudio = context.audio;
const cardCatalog = context.cards;
const Random = context.random;
const Combat = context.combat;
const getHostedExecutionCard = context.normalizeCard;
const { matchesExecuteCap } = createM2Domain(context);
/* battle.bag.js —— 战斗背包、道具/药水与砸击/双镖点选命令（自 battle.engine.js 拆出）。
 * 规则数据经 battle.runtime.js 活绑定直读；引擎侧结算件由 createBattleBag 注入。 */

function createBattleBag({
  requestBattleRender, clearTargetSession, cancelInteraction, beginSpecialTargeting, interactionOf,
  emitBattlePresentation = event => { void event; },
  queueBattleAction, runStagedSteps, singleTargetHitSteps, applyTextEffects, hitFoe, resolveCardSteps,
  sweepDead, finish, alive, addTempCard, addDeckCard, fireCatGift, applyKillRewards,
  throwIfActionCancelled, findCard,
  checkHandCombinations = () => {},
  triggersM2,
  addEnergy, drawCards, queueDiscover, getTurn,
  processDiscoverQueue, randomDiscoverCard, rollMysteryPotionMove, previewDiscovery = (...args) => { void args; return null; },
  getConsumedPile: readConsumed = () => readConsumedPile({ hand: instanceRuntime.hand, drawPile: instanceRuntime.drawPile, played: instanceRuntime.played, consumed: instanceRuntime.consumed, discard: instanceRuntime.discard, grave: instanceRuntime.grave }),
  takeConsumedCard = uid => takeFromConsumedPile({ hand: instanceRuntime.hand, drawPile: instanceRuntime.drawPile, played: instanceRuntime.played, consumed: instanceRuntime.consumed, discard: instanceRuntime.discard, grave: instanceRuntime.grave }, uid, 'hand'),
  markCardResolving = /** @type {(uid: string, marker: object, active: boolean) => void} */ (() => {}),
  generationScope = context.generationScope || createCardGenerationScope(), generateTempCard, generateDeckCard,
}) {
  const generateHand = generateTempCard || (select => generationScope.generate(select, card => {
    const uid = addTempCard(card);
    if (uid) generationScope.recordCreated();
    return uid;
  }));
  const generateDeck = generateDeckCard || (select => generationScope.generate(select, card => {
    const uid = addDeckCard(card);
    if (uid) generationScope.recordCreated();
    return uid;
  }));
  const pendingItems = new Map();
  const sameBattle = marker => marker?.game === instanceRuntime.G && marker?.token === instanceRuntime.battleState.token;
  const pendingItem = uid => sameBattle(pendingItems.get(uid)) ? pendingItems.get(uid) : null;
  const getConsumedPile = () => readConsumed().filter(uid => !pendingItem(uid));
  function healPlayer(n) {
    if ((instanceRuntime.pstat.status.healban || 0) > 0) {
      instanceRuntime.G.log(`[[icon:heart]] 禁疗中：回复 <b>${n}</b> 点生命无效（还剩 ${instanceRuntime.pstat.status.healban} 回合）`, 'warn');
    } else {
      instanceRuntime.G.heal(n);
      instanceRuntime.floats.push({ unit: 'self', text: '', cls: 'stk sticker-heal', warm: true });
    }
  }
  function restoreConsumed(n) {
    let cnt = 0;
    const available = getConsumedPile().slice().reverse();
    for (const uid of available) {
      if (cnt >= n) break;
      if (!findCard(uid) || !takeConsumedCard(uid)) continue;
      const o = findCard(uid);
      instanceRuntime.cardAnims.push({ kind: 'draw', uid, name: o ? o.card.name : '' });
      cnt++;
    }
    if (cnt) {
      instanceRuntime.G.log(`[[icon:gem]] 复原 ${cnt} 张消耗牌，回到手牌`, 'ok');
      checkHandCombinations();
    }
    return cnt;
  }

  // 战斗道具快捷栏独立于地图背包；战斗期间禁用背包页面。
  function battleBagItems(allowedMarker = null) {
    // BOSS 不开放随身永久道具；本场生成且不在施放/牌堆流程中的道具可用。
    const unavailable = new Set([...instanceRuntime.played, ...instanceRuntime.consumed, ...instanceRuntime.grave, ...instanceRuntime.discard, ...instanceRuntime.drawPile]);
    const temporary = instanceRuntime.granted.filter(o => !unavailable.has(o.uid));
    const owned = instanceRuntime.mode === 'boss' ? [] : (instanceRuntime.G.ownedCards || []);
    return [...owned, ...temporary].filter(o => o.card && o.card.type === '道具' && !o.safe && !(o.heroRoadBattles > 0) &&
      !unavailable.has(o.uid) && (!pendingItem(o.uid) || pendingItem(o.uid) === allowedMarker));
  }
  function reserveBattleItem(uid) {
    if (!battleBagItems().some(o => o.uid === uid)) return null;
    const marker = { uid, game: instanceRuntime.G, token: instanceRuntime.battleState.token, consumed: false };
    pendingItems.set(uid, marker);
    markCardResolving(uid, marker, true);
    return marker;
  }
  function finishBattleItem(marker) {
    if (!marker || pendingItems.get(marker.uid) !== marker) return;
    pendingItems.delete(marker.uid);
    markCardResolving(marker.uid, marker, false);
    if (sameBattle(marker) && instanceRuntime.G?.battleActive) requestBattleRender?.();
  }
  function consumeBattleItem(uid, marker = reserveBattleItem(uid)) {
    if (!marker || !sameBattle(marker) || pendingItem(uid) !== marker ||
        !battleBagItems(marker).some(o => o.uid === uid)) return null;
    // 原随身道具保留持有归属，由战后账本统一移入消耗区；取回且未再使用时继续保留。
    // 先提交战后账本；结算标记使本次效果无法取回自己，复原回手后仍可再次使用。
    for (let i = instanceRuntime.hand.length - 1; i >= 0; i--) {
      if (instanceRuntime.hand[i] === uid) instanceRuntime.hand.splice(i, 1);
    }
    if (!instanceRuntime.played.includes(uid)) instanceRuntime.played.push(uid);
    marker.consumed = true;
    return marker;
  }
  // 道具栏可用性（2026-09-09 老板 #10）：不可用的道具在栏内虚化并说明原因，点击不再消耗
  const ITEM_BOSS_FLEE_PATTERN = /非\s*BOSS\s*战/;
  function itemUsability(card) {
    if (!card) return { usable: false, why: '未知道具' };
    if (['cmtn6bge52qt', 'tt-crystal'].includes(card.id) && !getConsumedPile().length) return { usable: false, why: '消耗牌堆是空的，没有可复原的卡牌' };
    if (card.id === 'tt-token-color') return { usable: false, why: '合成材料：集齐 2 枚员工通行证A碎片后在背包里合成' };
    if (instanceRuntime.mode === 'boss' && !Array.isArray(card.rules?.bag?.use) && triggerExecutionPlan(card, 'onPlay').kind === 'text'
      && ITEM_BOSS_FLEE_PATTERN.test(String(card.desc || ''))) return { usable: false, why: '无法脱离首脑战' };
    // M3：结构化 flee op 的 BOSS 禁用（与文本 ITEM_BOSS_FLEE_PATTERN 同口径）
    if (instanceRuntime.mode === 'boss' && Array.isArray(card.rules?.bag?.use) &&
        card.rules.bag.use.some(op => op?.op === 'flee')) return { usable: false, why: '无法脱离首脑战' };
    if (itemTargetSideFor(card) === 'enemy' && !alive().length) return { usable: false, why: '场上没有敌人可用' };
    return { usable: true, why: '' };
  }
  /** @returns {BattleItemUseResult} */
  function useItem(uid, side) {
    return generationScope.run(() => useItemCommitted(uid, side));
  }
  /** @returns {BattleItemUseResult} */
  function useItemCommitted(uid, side) {
    if (!instanceRuntime.G?.battleActive) return false;
    const entry = battleBagItems().find(o => o.uid === uid);
    if (!entry) return false;
    if (instanceRuntime.busy || instanceRuntime.infusing || instanceRuntime.discovering || instanceRuntime.choosing || instanceRuntime.handSelecting) return false;
    const card = getHostedExecutionCard(entry.card);
    // G-1（2026-09-29 夜班）：入口复检可用性——视图层拦截（药水栏 .off / BOSS 战背包拒开）之外的
    // agent 命令通道（useItem 直达引擎）不再绕过 BOSS 战禁逃等口径，三条使用通道同闸。
    const usability = itemUsability(card);
    if (!usability.usable) { instanceRuntime.G.log(`[[icon:lock]] 【${esc(card.name)}】${usability.why}，道具未消耗`, 'dim'); return false; }
    const desc = String(card.desc || '');
    if (Array.isArray(card.rules?.bag?.use)) {
      return useBattleEffectItem({ ...entry, card }, side);
    }
    if (triggerExecutionPlan(card, 'onPlay').kind === 'structured') {
      return useBattleEffectItem({ ...entry, card }, side);
    }
    const healM = desc.match(/回复\s*(\d+)\s*点生命/);
    const isCrystal = card.id === 'tt-crystal' || /复活最多\s*3\s*张卡牌/.test(desc);
    const isPotion = /随机神秘效果/.test(desc);
    const rm = desc.match(/获得\s*(\d+)\s*份?\s*口粮/) || desc.match(/口粮\s*[×x]\s*(\d+)/);
    const wm = desc.match(/木材\s*[×x]\s*(\d+)/);
    if (!healM && !isCrystal && !isPotion && !rm && !wm) {
      // 2026-09-12：战斗效果类道具（药水/TNT/烟雾弹/通行证C/员工通行证A）走药水栏结算
      return useBattleEffectItem({ ...entry, card }, side);
    }
    // 先记消费再执行效果；快捷栏依据战后账本排除已使用的道具。
    clearTargetSession();
    const marker = consumeBattleItem(entry.uid);
    if (!marker) return false;
    // 已消费后的结算或展示失败仍须返回消费事实，避免调用方再次使用同一张道具。
    try {
    try {
    instanceRuntime.G.log(`[[icon:bag]] 使用道具【<b>${esc(card.name)}</b>】`, 'sys');
    if (healM) healPlayer(+healM[1]);
    if (isCrystal) {
      if (!restoreConsumed(3)) instanceRuntime.G.log('消耗牌堆是空的，没有可复原的卡牌', 'dim');
    }
    if (isPotion) {
      const r = Random.random('loot', 'reward');
      if (r < 1 / 3) {
        if ((instanceRuntime.pstat.status.healban || 0) > 0) instanceRuntime.G.log('[[icon:flask]] 禁疗中：神秘药水的回复无效', 'warn');
        else { instanceRuntime.G.heal(8); instanceRuntime.floats.push({ unit: 'self', text: '', cls: 'stk sticker-heal', warm: true }); }
      } else if (r < 2 / 3) {
        instanceRuntime.G.coins += 3;
        instanceRuntime.G.log('[[icon:flask]] 神秘药水：获得 <b>3</b> 币', 'coin');
      } else {
        let got;
        const generate = instanceRuntime.mode === 'boss' ? generateDeck : generateHand;
        const uid = generate(() => {
          const pool = cardCatalog.all().filter(c => cardCatalog.isRandomObtainable(c));
          got = pool.length ? pool[Math.floor(Random.random('loot', 'reward') * pool.length)] : null;
          return got ? { ...got } : null;
        });
        if (uid) {
          instanceRuntime.G.log(`[[icon:flask]] 神秘药水：随机获得【<b>${esc(got.name)}</b>】${got.type === '道具' ? '（置入道具栏）' : instanceRuntime.mode === 'boss' ? '（洗入牌库）' : '（置入手牌）'}`, 'loot');
          if (!got.rules?.triggers?.onAcquire?.length) fireCatGift(got);   // 结构化 onAcquire 已由 addTempCard 触发
        }
      }
    }
    if (rm) instanceRuntime.G.addItem(context.items.rations, +rm[1]);
    if (wm) instanceRuntime.G.addItem(context.items.wood, +wm[1]);
    requestBattleRender();
    } finally { finishBattleItem(marker); }
    } catch (error) { console.error('[battle] 道具结算异常：', error); }
    return marker.consumed;
  }
  // M3（执行器收编轮）：rules.bag.use 结构化分派——战斗内药水/道具按 ops 结算，
  // 沉默封印口径与文本道具一致（药水不受沉默影响，无技能句）；op 集与 schema BAG_SUPPORTED_OPS 对齐
  function useStructuredBattleBag(entry, side, reservedMarker = null) {
    const card = entry.card;
    const ops = card.rules?.bag?.use;
    if (!Array.isArray(ops) || !ops.length) return false;
    const chosen = side != null ? instanceRuntime.foes[+side] : null;
    const target = chosen && !chosen.dead ? chosen : (alive()[0] || null);
    const aliveBefore = alive().length;   // 击杀奖励总账基数（对齐 resolveDart：饮血剑 per-kill 增益）
    const marker = consumeBattleItem(entry.uid, reservedMarker || undefined);
    if (!marker) return true;
    try {
    instanceRuntime.G.log(`[[icon:bag]] 使用道具【<b>${esc(card.name)}</b>】${target ? `→ ${esc(target.name)}` : ''}`, 'sys');
    const steps = resolveBagOperations(card, target, { settle: true, aliveBefore });
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value;
    } finally { finishBattleItem(marker); }
  }

  // Both quick items and discovered/queued potions execute this one operation list.
  // Payment and reservation stay at their respective entry, outside effect resolution.
  function resolveBagOperations(card, target, options = {}) {
    return generationScope.wrapIterator(resolveBagOperationSteps(card, target, options));
  }
  function* resolveBagOperationSteps(card, target, { settle = false, aliveBefore = alive().length } = {}) {
    const ops = card.rules?.bag?.use;
    if (!Array.isArray(ops)) return false;
    emitBattlePresentation({ kind:'item-use', name:card.name,
      targets:ops.some(op => op.target === 'allEnemies') ? alive().map(foe => instanceRuntime.foes.indexOf(foe))
        : ops.some(op => ['curse', 'damage', 'execute'].includes(op.op) && op.target !== 'self') && target
          ? [instanceRuntime.foes.indexOf(target)] : ['self'] });
    for (const op of ops) {
      if (!op || typeof op !== 'object') continue;
      const amount = Number.isInteger(op.amount) ? op.amount
        : ['heal', 'draw'].includes(op.amountField) ? Math.max(0, +(card[op.amountField] || 0)) : (op.n || 1);
      if (op.schedule !== undefined) {
        // M3：delayed 消费端（急救合剂「回合开始时回复 6 点，持续 3 回合」式）
        instanceRuntime.delayed.push({ special: 'triggerOps', ops: [{ ...op, schedule: undefined }], cardName: card.name,
          srcCard: card, notBeforeTurn: getTurn() + 1, repeat: true, left: Number.isInteger(op.duration) ? op.duration : 1 });
        instanceRuntime.G.log(`[[icon:hourglass]] <b>回合开始时</b>：【${esc(card.name)}】效果将每回合开始生效`, 'sys');
        continue;
      }
      if (op.op === 'flee') {
        instanceRuntime.G.log('[[icon:runner]] 已脱离战斗', 'ok');
        finish(null);   // 逃跑语义=null（烟雾弹）；false 是战败会走死亡结算直接终局
        return true;
      }
      if (op.op === 'heal') {
        healPlayer(amount);
      } else if (op.op === 'restoreConsumed') {
        if (!restoreConsumed(amount)) instanceRuntime.G.log('消耗牌堆中没有可复原的卡牌', 'dim');
      } else if (op.op === 'energy') {
        addEnergy(amount);
        instanceRuntime.G.log(`[[icon:bolt]] 获得 ${amount} 点能量`, 'sys');
      } else if (op.op === 'blessing') {
        const key = op.key;
        if (key === 'stealth' || key === 'immune') Combat.addBlessing(instanceRuntime.pstat, key, Number.isInteger(op.duration) ? op.duration : 1);
        else Combat.addBlessing(instanceRuntime.pstat, key, op.stacks || 1, Number.isInteger(op.duration) ? op.duration : 0);
        instanceRuntime.G.log(`[[icon:sparkles]] 获得祝福（${esc(key)}）`, 'ok');
      } else if (op.op === 'curse') {
        const victims = op.target === 'allEnemies' ? alive().slice()
          : op.target === 'self' ? [] : (target ? [target] : []);
        if (victims.length) {
          const stacks = op.stacks || (Number.isInteger(op.duration) ? op.duration : 1);
          victims.forEach(victim => Combat.addCurse(victim, op.curse, stacks));
          instanceRuntime.G.log(victims.length > 1
            ? `[[icon:skull]] 全体敌人附加了诅咒（${esc(op.curse)}）`
            : `[[icon:skull]] <b>${esc(victims[0].name)}</b> 附加了诅咒（${esc(op.curse)}）`, 'sys');
        }
      } else if (op.op === 'draw') {
        const n = op.perCurseKinds === true ? Math.max(1, countKinds(target)) : amount;
        const got = drawCards(n);
        instanceRuntime.G.log(`[[icon:cards]] 抽了 ${got} 张牌`, 'sys');
      } else if (op.op === 'damage') {
        const dmg = op.amount !== undefined ? op.amount
          : op.range ? (op.range[0] + Math.floor(Random.random('battle', 'generation') * (op.range[1] - op.range[0] + 1)))
          : 0;
        const victims = op.target === 'allEnemies' ? alive().slice() : (target ? [target] : []);
        const targets = victims.filter(foe => !foe.dead);
        if (targets.length) yield { kind: 'windup', targets };
        for (const foe of targets) if (!foe.dead) hitFoe(foe, { ...card, desc: '' }, dmg, op.dmgType || 'fixed', '');
        if (targets.length) yield { kind: 'hit' };
      } else if (op.op === 'execute') {
        const cap = op.cap || {};
        const count = op.count || 1;
        let killed = 0;
        for (const foe of alive().slice()) {
          if (killed >= count) break;
          if (foe.dead || !matchesExecuteCap(foe, cap)) continue;
          yield { kind: 'windup', targets: [foe] };
          if (foe.dead) continue;
          hitFoe(foe, { ...card, desc: '' }, foe.hp + 9999, 'true', '（消灭）');
          killed++;
          yield { kind: 'hit' };
        }
        instanceRuntime.G.log(killed ? `[[icon:skull]] 消灭了 ${killed} 个敌人` : '[[icon:cross]] 没有符合条件的敌人', killed ? 'sys' : 'dim');
      } else if (op.op === 'acquire' && op.pool?.kind === 'classAbility') {
        // BC-09（09-30 深审）：通行证的获取效果此前只排队发现 job（无人消费、池也不被支持），
        // 道具被消耗却拿不到任何奖励。战斗内与基地 game.bag.rules 同口径直授——
        // classAbility：随机获得 1 张本职业能力卡（觉醒）
        let got, attempted = false;
        const uid = generateHand(() => {
          attempted = true;
          const cls = instanceRuntime.G.myClass || null;
          const pool = cardCatalog.all().filter(c => c.type === '能力卡' && (c.cls || null) === cls);
          got = pool.length ? pool[Math.floor(Random.random('battle', 'generation') * pool.length)] : null;
          return got ? { ...got } : null;
        });
        if (uid) {
          instanceRuntime.G.log(`[[icon:sparkles]] <b>${esc(card.name)}</b> 觉醒：获得本职业能力卡【<b>${esc(got.name)}</b>】`, 'loot');
        } else if (attempted && !got) {
          instanceRuntime.G.log('[[icon:cross]] 该职业没有可觉醒的能力卡', 'warn');
        }
      } else if (op.op === 'acquire' && op.pool?.kind === 'legendary') {
        // legendary：卡面「抽取 1 张传说卡」——随机池直授 1 张（资格边界走 randomDiscoverCard
        // 的 isRandomObtainable 单源过滤）
        let got, attempted = false;
        const uid = generateHand(() => {
          attempted = true;
          got = randomDiscoverCard(c => c.rarity === '传说');
          return got ? { ...got } : null;
        });
        if (uid) {
          instanceRuntime.G.log(`[[icon:cards]] <b>${esc(card.name)}</b>：抽取传说卡【<b>${esc(got.name)}</b>】${got.type === '道具' ? '置入道具栏' : '置入手牌'}`, 'loot');
        } else if (attempted && !got) {
          instanceRuntime.G.log('[[icon:cross]] 没有可获取的传说卡', 'warn');
        }
      } else if (op.op === 'acquire' || op.op === 'discover') {
        queueDiscover(claimPreparedDiscovery(card, { n: amount, pool: op.pool || { kind: '随机' }, dest: op.dest,
          act: op.act, sourceCardId: card.id }));
      }
    }
    if (settle) {
      applyKillRewards(null, aliveBefore - alive().length);
      sweepDead();
      if (!alive().length) finish(true);
      else processDiscoverQueue();
      requestBattleRender();
    }
    return true;
  }
  function countKinds(foe) {
    return foe ? ['bleed', 'poison', 'freeze', 'silence', 'abreak', 'healban', 'atkDown'].filter(k => (foe.status?.[k] || 0) > 0).length : 0;
  }
  // 战斗效果类道具（2026-09-12 药水栏批次）：描述交真实执行器结算，敌方指向道具可拖/点选目标
  /** @returns {BattleItemUseResult} */
  function useBattleEffectItem(entry, side) {
    const card = entry.card;
    const needsEnemy = itemTargetSideFor(card) === 'enemy';
    void needsEnemy;
    if (needsEnemy && side == null) {
      const n = alive().length;
      if (!n) { instanceRuntime.G.log(`[[icon:cross]] 场上没有敌人可以使用`, 'warn'); return false; }
      if (n > 1) {
        beginSpecialTargeting('item', entry.uid, card);
        instanceRuntime.G.log(`[[icon:flask]] <b>${esc(card.name)}</b>：点击一名敌人使用（或把它拖到敌人身上）`, 'sys');
        return { status: 'needs-input' };
      }
      side = instanceRuntime.foes.indexOf(alive()[0]);
    }
    const chosen = side != null ? instanceRuntime.foes[+side] : null;
    if (needsEnemy && (!chosen || chosen.dead)) {
      if (alive().length) beginSpecialTargeting('item', entry.uid, card);
      else cancelInteraction();
      instanceRuntime.G.log(`[[icon:cross]] 【${esc(card.name)}】的目标已失效，${alive().length ? '请重新选择存活敌人' : '场上已无敌人，道具未消耗'}`, 'warn');
      return alive().length ? { status: 'needs-input' } : false;
    }
    const target = chosen && !chosen.dead ? chosen : (alive()[0] || null);
    clearTargetSession();
    const marker = reserveBattleItem(entry.uid);
    if (!marker) return false;
    try {
    const action = queueBattleAction(async signal => {
      try {
      if (!sameBattle(marker) || pendingItem(entry.uid) !== marker) return;
      throwIfActionCancelled(signal);
      let current = battleBagItems(marker).find(item => item.uid === entry.uid);
      if (!current) return;
      // 入队后再次核对，防止旧快照或直接调用绕过空堆保护。
      if (['cmtn6bge52qt', 'tt-crystal'].includes(current.card.id) && !itemUsability(current.card).usable) {
        instanceRuntime.G.log('本场消耗牌堆是空的，没有可复原的卡牌，道具未消耗', 'dim');
        return;
      }
      if (needsEnemy && target.dead) {
        instanceRuntime.G.log(`[[icon:cross]] 【${esc(card.name)}】的目标已失效，道具未消耗`, 'warn');
        return;
      }
      const executionCard = current.card;
      const waiting = previewDiscovery(executionCard, current.uid, signal,
        () => battleBagItems(marker).find(item => item.uid === entry.uid)?.card || executionCard,
        () => sameBattle(marker) && pendingItem(entry.uid) === marker && battleBagItems(marker).some(item => item.uid === entry.uid));
      if (waiting) {
        const prepared = await waiting;
        throwIfActionCancelled(signal);
        if (prepared === false || !sameBattle(marker)) return;
        current = battleBagItems(marker).find(item => item.uid === entry.uid);
        if (!current) return;
        if (prepared) current = { ...current, card: withPreparedDiscovery(current.card, prepared) };
      }
      // 结构化道具先走目标选择和队列门，再进入唯一结算分支。
      if (Array.isArray(current.card.rules?.bag?.use)) {
        useStructuredBattleBag(current, needsEnemy ? instanceRuntime.foes.indexOf(target) : side, marker);
        return;
      }
      const isMysteryPotion = current.card.id === 'tt3-mystery-potion';
      if (isMysteryPotion && generationScope.exhausted) {
        instanceRuntime.G.log('当前无法生成招式，神秘药水未消耗', 'dim');
        return;
      }
      const move = isMysteryPotion ? rollMysteryPotionMove() : null;
      if (isMysteryPotion && !move) {
        instanceRuntime.G.log('没有可变出的招式，神秘药水未消耗', 'dim');
        return;
      }
      if (!consumeBattleItem(current.uid, marker)) return;
      emitBattlePresentation({ kind:'item-use', name:card.name,
        targets:needsEnemy && target ? [instanceRuntime.foes.indexOf(target)] : ['self'] });
      instanceRuntime.G.log(`[[icon:bag]] 使用道具【<b>${esc(card.name)}</b>】${target ? `→ ${esc(target.name)}` : ''}`, 'sys');
      if (move) {
        const uid = generateHand(() => move);
        if (uid && sameBattle(marker)) {
          instanceRuntime.delayed.push({ special: 'mysteryPotionReroll', uid, cardName: card.name, notBeforeTurn: getTurn() + 1 });
          instanceRuntime.G.log(`神秘药水变为【${esc(move.name)}】（0 费）`, 'sys');
        }
        requestBattleRender();
        return;
      }
      const onPlay = triggerExecutionPlan(current.card, 'onPlay');
      if (onPlay.kind === 'structured') {
        if (onPlay.ops?.length) {
          const execution = createCardRuleExecution(current.card, onPlay.ops);
          await runStagedSteps(resolveCardSteps(execution, target, false, 0, current.uid), signal);
        }
        throwIfActionCancelled(signal);
        sweepDead();
        if (!alive().length) finish(true);
        else requestBattleRender();
        return;
      }
      if (applyTextEffects.steps) await runStagedSteps(applyTextEffects.steps(card, String(card.desc || ''), target, {}), signal);
      else applyTextEffects(card, String(card.desc || ''), target, {});
      throwIfActionCancelled(signal);
      sweepDead();
      if (!alive().length) { finish(true); return; }
      requestBattleRender();
      } finally { finishBattleItem(marker); }
    }, '道具动作', () => finishBattleItem(marker));
    // 队列会处理并吞掉结算异常；本次消费只以唯一消费入口写入的标记为准。
    return action.then(() => marker.consumed, () => marker.consumed);
    } catch (error) {
      try { finishBattleItem(marker); }
      catch (finishError) { console.error('[battle] 道具收尾异常：', finishError); }
      console.error('[battle] 道具入队异常：', error);
      return marker.consumed;
    }
  }
  // —— 背包技能（2026-10-02 老板：背包砸击换成技能，按五职业分化；原砸击=2 费 4 固定伤）——
  // 技能表单源在 battle.slam-skill.js（view 按钮/aim 拖拽/agent 策略共用）；本文件只管结算。
  // 牧师翻面态按战斗实例令牌键控（lifecycle 每场 createBattleState 递增 token）：
  // 新一场自动复位；每次使用后交替切换；读档从本场开头重开 = 新 token，同样复位。
  let slamFlipToken = 0;
  let slamUsedToken = -1, slamUsedTurn = -1;
  function slamSkill() {
    let skill = { ...slamSkillFor(instanceRuntime.G ? instanceRuntime.G.myClass : null, slamFlipToken === instanceRuntime.battleState.token, instanceRuntime.mode) };
    skill = context.equipmentSemantics?.heroSkillCost(skill) || skill;
    if (instanceRuntime.hand.length <= 3 && instanceRuntime.equipped.some(entry => entry.card.id === 'tt13-poor-meal' && !entry.card.rules?.equip?.passive)) {
      skill.cost = 0;
      skill.hint = skill.hint.replace(/^\d+ 费/, '0 费');
    }
    return { ...skill,
      used: slamUsedToken === instanceRuntime.battleState.token && slamUsedTurn === getTurn() };
  }
  // 伤害类型按 kind 走现有结算链（Combat.dealDamage）：刺客=固定伤；战士=攻击（同初始攻击结算链，
  // 吃攻/攻升/流血）；降临者火球与牧师翻面=法伤（同深渊降焰 consumeFireballSteps 口径，吃法伤加成）
  const SLAM_DAMAGE_TYPE = {
    fixed: () => Combat.TYPES.FIXED,
    attack: () => Combat.TYPES.ATTACK,
    fireball: () => Combat.TYPES.SPELL,
    spell: () => Combat.TYPES.SPELL,
  };
  function bagSlam() {
    if (instanceRuntime.busy || instanceRuntime.infusing || instanceRuntime.discovering || instanceRuntime.choosing || instanceRuntime.handSelecting || instanceRuntime.viewingGrave || instanceRuntime.selectingDeck) return;
    if (interactionOf('slam')) { cancelSlam(); return; }
    const skill = slamSkill();
    if (skill.used) { instanceRuntime.G.log('本回合技能已使用', 'warn'); return; }
    if (instanceRuntime.energy < skill.cost) { instanceRuntime.G.log(`[[icon:bolt]] 能量不足：${esc(skill.name)}需要 ${skill.cost} 点能量`, 'warn'); return; }
    if (!skill.needsTarget) { resolveSlamSkill(null); return; }   // 无目标技能（法师搜刮/牧师圣疗）点击即结算
    if (!alive().length) { instanceRuntime.G.log(`[[icon:cross]] 场上没有敌人可以使用${esc(skill.name)}`, 'warn'); return; }
    beginSpecialTargeting('slam');
    instanceRuntime.G.log(`[[icon:${skill.icon}]] <b>${esc(skill.name)}</b>：点击一名敌人（${skill.hint}）`, 'sys');
  }
  function cancelSlam() { cancelInteraction(); }

  // —— 血毒双镖·第二镖（2026-09-16 留言「应该能选择两次目标」）——
  // 首段（攻+1 附加流血）随出牌目标结算；二段（攻+1 附加中毒）进入点选：
  // 点击任意敌人结算，可以重复选择同一目标。结束回合放弃点选则二段失效。
  function beginDartStrike(extra = null) {
    // M3：pick:'new' 泛化——extra={uid, card, ops} 时点选后由结构化段结算（resolveDart 消费）
    if (extra && extra.ops && triggersM2) {
      beginSpecialTargeting('dart', extra.uid, extra.card, { pickOps: extra.ops });
      instanceRuntime.G.log(`[[icon:flask]] <b>${esc(extra.card.name)}</b>：请为下一段效果选择目标（可重复选择同一目标）`, 'sys');
      return;
    }
    if (!alive().length) return;
    beginSpecialTargeting('dart');
    instanceRuntime.G.log('[[icon:blood]] <b>血毒双镖</b>·第二镖：点击一名敌人（攻 +1，附加中毒 · 可重复选择同一目标）', 'sys');
  }
  function resolveDart(side) {
    const dartInteraction = interactionOf('dart');
    if (!dartInteraction) return;
    if (instanceRuntime.busy) return;
    const t = side != null ? instanceRuntime.foes[+side] : null;
    if (!t || t.dead) {
      instanceRuntime.G.log('[[icon:cross]] 血毒双镖：请重新选择一名存活敌人', 'warn');
      requestBattleRender();
      return;
    }
    // M3：pick:'new' 泛化消费——结构化段经 runner 合成卡在点选目标上结算
    const pickOps = dartInteraction.extra?.pickOps;
    if (pickOps && pickOps.length && triggersM2) {
      const pickCard = dartInteraction.card;
      clearTargetSession();
      queueBattleAction(async signal => {
        throwIfActionCancelled(signal);
        const aliveBefore = alive().length;
        triggersM2.resolveEquipOps(pickCard, pickOps, t);
        applyKillRewards(null, aliveBefore - alive().length);
        sweepDead();
        if (!alive().length) { finish(true); return; }
        requestBattleRender();
      }, '结构化二段效果');
      return;
    }
    clearTargetSession();
    queueBattleAction(async signal => {
      throwIfActionCancelled(signal);
      const aliveBefore = alive().length;
      const struck = await runStagedSteps(singleTargetHitSteps(t, () => {
        hostAudio.sfx('strike');
        hitFoe(t, { name: '血毒双镖·第二镖', desc: '' }, 1, Combat.TYPES.ATTACK, '');
        if (!t.dead) { Combat.addCurse(t, 'poison', 1); instanceRuntime.G.log(`[[icon:skull]] <b>${esc(t.name)}</b> 附加 1 层中毒`, 'sys'); }
      }), signal);
      if (!struck) return;
      applyKillRewards(null, aliveBefore - alive().length);
      sweepDead();
      if (!alive().length) { finish(true); return; }
      requestBattleRender();
    }, '血毒双镖');
  }
  function resolveSlam(side) {
    if (!interactionOf('slam')) return;
    if (instanceRuntime.busy) return;
    resolveSlamSkill(side);
  }
  // 技能结算统一入口（bagSlam 点选流与无目标直发共用）：费用/效果按当前职业技能表取值
  function resolveSlamSkill(side) {
    if (instanceRuntime.busy) return;
    const skill = slamSkill();
    if (skill.used) { requestBattleRender(); return; }
    if (instanceRuntime.energy < skill.cost) { instanceRuntime.G.log(`[[icon:bolt]] 能量不足：${esc(skill.name)}需要 ${skill.cost} 点能量`, 'warn'); requestBattleRender(); return; }
    const t = skill.needsTarget ? (side != null ? instanceRuntime.foes[+side] : null) : null;
    if (skill.needsTarget && (!t || t.dead)) {
      instanceRuntime.G.log(`[[icon:cross]] ${esc(skill.name)}：请重新选择一名存活敌人`, 'warn');
      requestBattleRender();
      return;
    }
    clearTargetSession();
    queueBattleAction(async signal => {
      throwIfActionCancelled(signal);
      if (slamUsedToken === instanceRuntime.battleState.token && slamUsedTurn === getTurn()) return;
      if (skill.kind === 'heal' || skill.kind === 'acquire') {
        if (instanceRuntime.energy < skill.cost) { requestBattleRender(); return; }
        slamUsedToken = instanceRuntime.battleState.token; slamUsedTurn = getTurn();
        if (skill.kind === 'heal') resolveSlamHeal(skill);
        else resolveSlamAcquire(skill);
        requestBattleRender(); return;
      }
      const aliveBefore = alive().length;   // 击杀奖励总账（技能击杀也计饮血剑，对齐 resolveDart）
      const struck = await runStagedSteps(singleTargetHitSteps(t, () => {
        if (instanceRuntime.energy < skill.cost) {
          instanceRuntime.G.log(`[[icon:bolt]] ${esc(skill.name)}取消：结算时能量已不足，未扣除能量`, 'warn');
          return false;
        }
        instanceRuntime.set$energy(instanceRuntime.energy - skill.cost);
        // 点选取消、目标失效或前摇取消不占次数；实际扣费才算本回合使用。
        slamUsedToken = instanceRuntime.battleState.token; slamUsedTurn = getTurn();
        hostAudio.sfx('strike');
        // 技能伤害与卡牌共用命中门：庇护、元素庇幕与心模式不能被技能绕过。
        // hitFoe 已负责伤害浮字及伤害后的潜行破除，本处只保留技能日志和击杀奖励。
        const type = (SLAM_DAMAGE_TYPE[skill.kind] || SLAM_DAMAGE_TYPE.fixed)();
        const dealt = hitFoe(t, { name: skill.name, desc: '' }, skill.dmg || 0, type, '');
        if (instanceRuntime.G.myClass === '牧师') switchSlamSkill(skill);
        instanceRuntime.G.log(`[[icon:${skill.icon}]] <b>${esc(skill.name)}</b>${skill.kind === 'fireball' ? '施放 1 次火球 → ' : ' → '}${esc(t.name)}：造成 <b>${dealt}</b> 点${Combat.TYPE_NAME[type]}（-${skill.cost} 能量）`, 'sys');
        sweepDead();
        // 击杀数必须在 sweepDead 之后取（dealDamage 只扣血不标倒下）：此前先取后清，
        // 砸击击杀的饮血剑计数恒为 0（09-30 深审 BC-10 复验时发现的次生顺序 bug）
        applyKillRewards(null, aliveBefore - alive().length);
      }), signal);
      if (!struck) return;
      if (!alive().length) { finish(true); return; }
      requestBattleRender();
    }, skill.name);
  }
  function switchSlamSkill(skill) {
    slamFlipToken = skill.kind === 'heal' ? instanceRuntime.battleState.token : 0;
    const next = slamSkill();
    instanceRuntime.G.log(`[[icon:${next.icon}]] <b>${esc(skill.name)}</b>已翻面：技能变为「<b>${esc(next.name)}</b>」（${next.hint}）`, 'sys');
  }
  // 圣疗回复 3 血后切为惩戒；禁疗中也切换，费用已支付即算使用。
  function resolveSlamHeal(skill) {
    instanceRuntime.set$energy(instanceRuntime.energy - skill.cost);
    const n = skill.heal || 0;
    healPlayer(n);
    instanceRuntime.G.log(`[[icon:${skill.icon}]] <b>${esc(skill.name)}</b>：回复 <b>${n}</b> 点生命（-${skill.cost} 能量）`, 'sys');
    switchSlamSkill(skill);
  }
  // 法师·搜刮：沿可随机获得池取一张；普通战置入手牌，BOSS 战排除不可用道具后洗入牌库。
  function resolveSlamAcquire(skill) {
    return generationScope.run(() => resolveSlamAcquireCommitted(skill));
  }
  function resolveSlamAcquireCommitted(skill) {
    instanceRuntime.set$energy(instanceRuntime.energy - skill.cost);
    let got, attempted = false;
    const generate = instanceRuntime.mode === 'boss' ? generateDeck : generateHand;
    const uid = generate(() => {
      attempted = true;
      const pool = cardCatalog.all().filter(c => cardCatalog.isRandomObtainable(c) && (instanceRuntime.mode !== 'boss' || c.type !== '道具'));
      got = pool.length ? pool[Math.floor(Random.random('loot', 'reward') * pool.length)] : null;
      return got ? { ...got } : null;
    });
    if (uid) {
      instanceRuntime.G.log(`[[icon:${skill.icon}]] <b>${esc(skill.name)}</b>：随机获得【<b>${esc(got.name)}</b>】${got.type === '道具' ? '（置入道具栏）' : instanceRuntime.mode === 'boss' ? '（洗入牌库）' : '（置入手牌）'}`, 'loot');
      if (!got.rules?.triggers?.onAcquire?.length) fireCatGift(got);   // 结构化 onAcquire 已由 addTempCard 触发
    } else if (attempted && !got) {
      instanceRuntime.G.log(`[[icon:cross]] ${esc(skill.name)}：没有可获得的卡牌`, 'warn');
    }
  }

  // 药水栏点击：敌方指向道具在多敌时进入点选模式，其余直接生效
  /** @returns {BattleItemUseResult} */
  function usePotion(uid) {
    if (!instanceRuntime.G?.battleActive) return false;
    const entry = battleBagItems().find(o => o.uid === uid);
    if (!entry) return false;
    if (instanceRuntime.busy || instanceRuntime.infusing || instanceRuntime.discovering || instanceRuntime.choosing || instanceRuntime.handSelecting || instanceRuntime.viewingGrave || instanceRuntime.selectingDeck) return false;
    if (interactionOf('item')?.uid === uid) { cancelInteraction(); return false; }
    if (itemTargetSideFor(entry.card) === 'enemy') {
      const n = alive().length;
      if (!n) { instanceRuntime.G.log(`[[icon:cross]] 场上没有敌人可以使用`, 'warn'); return false; }
      if (n > 1) {
        beginSpecialTargeting('item', entry.uid, entry.card);
        instanceRuntime.G.log(`[[icon:flask]] <b>${esc(entry.card.name)}</b>：点击一名敌人使用（或把它拖到敌人身上）`, 'sys');
        return { status: 'needs-input' };
      }
      return useItem(uid, instanceRuntime.foes.indexOf(alive()[0]));
    }
    return useItem(uid, null);
  }
  function openBag() {
    instanceRuntime.G?.log('[[icon:lock]] 战斗中无法打开背包；战斗结束后可回地图整理', 'warn');
    return false;
  }
  function closeBag() {
    instanceRuntime.set$viewingBag(false);
    requestBattleRender();
  }

  return {
    restoreConsumed, battleBagItems, itemUsability, useItem, useBattleEffectItem, resolveBagOperations,
    bagSlam, beginDartStrike, resolveDart, resolveSlam, usePotion, openBag, closeBag,
    restoreHeroSkill: () => { slamUsedTurn = -1; },
    slamSkill,   // 2026-10-02 老板：砸击换五职业分化技能——视图按钮/拖拽读当前职业技能口径
  };
}
return { createBattleBag };
}
