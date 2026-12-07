import { explorationRewardHTML } from '../ui/exploration-loot-view.js';
import { translateGameText, uiText } from '../ui/game-language.js';
import { initRewardInteraction } from '../ui/reward-interaction.js';
import { beginRoomSave } from '../ui/room-footer.js';
import { createRoomActions } from '../ui/room-actions.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { sdtDefine } from '../core/sdt-facade.js';

import { Random } from '../core/random.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { previewCardRewards } from '../core/card-capacity.js';
import { esc } from '../core/shared.js';
import { showRewardCardFeedback, showRewardCompletionReceipt } from '../ui/reward-card-feedback.js';
import { rewardPickerTitle } from '../ui/reward-picker-heading.js';
import { rewardCardState, rewardProgress } from '../ui/reward-state.js';
import { rewardCardUnitHTML, rewardSceneHTML, rewardExitHTML, rewardClaimHTML, patchRewardScene, captureRewardActionFocus, restoreRewardActionFocus } from '../ui/reward-scene-view.js';
import { serializeChestReward, restoreChestReward } from './chest-reward-save.js';
import { bagSlots } from '../hub/game.bag.bridge.js';
import { createChestFrameSets } from './chest-opening-art.js';

  const SDT = window.SDT;
  const UI = SDT.UI;

  let G = null;        // game 主对象
  let queue = [];      // 待开搜刮点 [{kind}]
  let cur = null;      // 当前搜刮点 {kind, cards, coins}
  let idx = 0;         // 已开到第几个
  let onDone = null;   // 全部开完后的续流回调
  let saveContext = null;
  let rewardScreen = 'overview', overviewMode = true;
  let saveBinding = null;
  let parked = false;
  let beforeMapReturn = null, beforeComplete = null;
  let rewardZoom = null;
  // Ephemeral presentation only: never serialized into reward/save data.
  const rewardPositions = new WeakMap();
  let rewardViewVersion = 0;
  function rememberRewardPosition() {
    const scroll = UI.el?.ovBody?.querySelector('.reward-v14 .loot-scroll');
    if (!cur || !scroll) return;
    const row = scroll.querySelector('.reward-objects');
    rewardPositions.set(cur, { top:scroll.scrollTop, left:scroll.scrollLeft, rowTop:row?.scrollTop || 0, rowLeft:row?.scrollLeft || 0 });
  }
  function restoreRewardPosition() {
    const position = cur && rewardPositions.get(cur);
    const scroll = UI.el?.ovBody?.querySelector('.reward-v14 .loot-scroll');
    if (!position || !scroll) return;
    scroll.scrollTop = position.top; scroll.scrollLeft = position.left;
    const row = scroll.querySelector('.reward-objects');
    if (row) { row.scrollTop = position.rowTop; row.scrollLeft = position.rowLeft; }
  }
  let noticeFailure = null, suspendedBag = null, returnNotice = '';
  const clearNoticeContext = () => { noticeFailure = null; suspendedBag = null; returnNotice = ''; };
  const closeRewardZoom = () => {
    const zoom = rewardZoom;
    rewardZoom = null;
    zoom?._closeCardZoom?.(true);
  };
  const bindSave = game => ({ seed:game.seed, layerIdx:game.layerIdx, trackPos:game.trackPos,
    runToken:game.discoveredPairs, slotId:SDT.Base?.slot, mutation:false, returning:false, surface:null });
  const matchesRewardRun = (game, binding) => !!game && !!binding && binding.seed === game.seed &&
    binding.layerIdx === game.layerIdx && binding.trackPos === game.trackPos &&
    binding.runToken === game.discoveredPairs && binding.slotId === SDT.Base?.slot;
  const isCurrentRewardRun = () => !parked && matchesRewardRun(G, saveBinding);
  const ownsRewardSession = (game, binding) => game === G && binding === saveBinding && matchesRewardRun(game, binding);
  const rewardBusy = () => !!(saveBinding?.mutation || saveBinding?.returning);
  // 有档位的异步保存必须确认写盘，无档位的有效对局可确认内存检查点。
  /** @param {{persistSave?:(options:{allowInMemory:true}) => unknown}} game */
  const saveRewardCheckpoint = game => saveRunCheckpoint(() => {
    if (typeof game.persistSave !== 'function') return false;
    const saved = game.persistSave({ allowInMemory: true });
    return saved && typeof /** @type {{then?:unknown}} */ (saved).then === 'function'
      ? Promise.resolve(saved).then(receipt => receipt === true) : saved;
  });
  let rewardSaveRevision = 0;
  const persistReward = async () => {
    if (!isCurrentRewardRun() || !(saveContext?.onCell || saveContext?.battleSettlement)) return false;
    const revision = ++rewardSaveRevision;
    const saved = serializeChestReward(G, queue, idx, cur, saveContext, { screen:rewardScreen });
    if (saved) (G.nodeChestRewards ||= {})[`${G.layerIdx},${G.trackPos}`] = saved;
    const game = G, binding = saveBinding;
    const persisted = !!saved && await saveRewardCheckpoint(game);
    if (game !== G || binding !== saveBinding || revision !== rewardSaveRevision || !matchesRewardRun(game, binding)) return false;
    returnNotice = persisted ? '' : '奖励进度尚未保存成功，请重试保存；暂勿刷新页面。';
    return persisted;
  };
  // A synchronous failure can follow earlier receipts in the same action.
  // Keep those facts recoverable without converting the caller's error channel.
  function retainPartialReward(mutate) {
    const game = G, binding = saveBinding;
    try { return mutate(); }
    catch (error) {
      if (ownsRewardSession(game, binding)) persistReward();
      throw error;
    }
  }
  // Receipt facts paint immediately. Only the owning mounted page may project
  // the later save result; menu/backpack restoration reads the retained notice.
  function persistRewardOnPage(paint = () => {}, retry = false) {
    const game = G, binding = saveBinding, box = cur, screen = rewardScreen, notice = returnNotice;
    const saving = persistReward(), revision = rewardSaveRevision;
    if (!ownsRewardSession(game, binding) || box !== cur) return saving;
    paint();
    if (!ownsRewardSession(game, binding) || box !== cur) return saving;
    const page = captureOverlayPage(UI);
    const release = retry ? beginRoomSave(page.root) : () => {};
    return saving.finally(release).then(persisted => {
      if (game === G && binding === saveBinding && box === cur && screen === rewardScreen
        && revision === rewardSaveRevision && isCurrentRewardRun() && !rewardBusy()
        && page.current() && notice !== returnNotice) {
        try {
          render();
        } catch (error) { console.warn('[chest] 保存结果的页面提示更新未完成', error); }
      }
      return persisted;
    });
  }
  async function returnToMap() {
    if (!isCurrentRewardRun() || !cur || G.state !== 'modal' || rewardBusy()) return false;
    const binding = saveBinding, box = cur, game = G, body = UI.el?.ovBody;
    const surfaceNow = () => UI.el?.ovBody?.querySelector('.cqo-overview, .reward-v14');
    let surface = surfaceNow();
    const ownsReturn = () => G === game && binding === saveBinding && box === cur && matchesRewardRun(game, binding)
      && UI.el?.ovBody === body && !!surface && surfaceNow() === surface && !UI.el?.overlay?.hidden
      && !UI.el?.overlay?.classList?.contains('closing');
    // Settlement may redraw this page, but cannot reclaim a replacement page.
    const view = {
      isCurrent: () => !parked && ownsReturn(),
      resume: () => {
        if (!view.isCurrent()) return false;
        resume(); surface = surfaceNow(); return true;
      },
    };
    const keepReward = () => {
      if (!ownsReturn()) return false;
      parked = false; game.state = 'modal';
      returnNotice = '奖励尚未保存成功，请重试返回地图；暂勿刷新页面。';
      rewardScreen = 'cards'; render();
      return false;
    };
    binding.returning = true;
    const finishSave = beginRoomSave(surface);
    try {
      if (beforeMapReturn && !await beforeMapReturn(saveContext?.battleSettlement, view)) return false;
      if (!view.isCurrent()) return false;
      if (overviewMode) rewardScreen = 'overview';
      const saved = await saveRunCheckpoint(persistReward);
      if (!ownsReturn()) return false;
      if (!saved) return keepReward();
      parked = true; game.state = 'idle';
      const mapSaved = await saveRewardCheckpoint(game);
      if (!ownsReturn()) return false;
      if (!mapSaved) return keepReward();
      returnNotice = '';
      closeRewardZoom();
      if (!ownsReturn()) return false;
      searchSeq++;
      UI.hideOverlay();
      if (!ownsRewardSession(game, binding) || cur !== box) return false;
      UI.refresh(game);
      return true;
    } finally { binding.returning = false; finishSave(); }
  }
  let searchSeq = 0;   // 奖励页代次：旧页揭晓音效不得跨组或跨页播放。

  const CHEST_FRAME_SETS = createChestFrameSets();
  function configureFrameArt(sets) {
    for (const kind of Object.keys(CHEST_FRAME_SETS)) {
      const set = sets?.[kind];
      if (!set || !Array.isArray(set.frames) || !set.frames.every(frame => typeof frame === 'string' && frame)) continue;
      CHEST_FRAME_SETS[kind] = { frames: set.frames.slice(), fps: Math.min(60, Math.max(1, Number(set.fps) || 8)) };
      for (const key of ['effects', 'phases', 'durationsMs']) {
        const list = set[key];
        if (!Array.isArray(list) || list.length !== set.frames.length) continue;
        const valid = key === 'durationsMs' ? list.every(value => Number.isFinite(value) && value > 0)
          : key === 'phases' ? list.every(value => ['charging', 'opening', 'burst', 'settle'].includes(value))
            : list.every(value => typeof value === 'string' && value);
        if (valid) CHEST_FRAME_SETS[kind][key] = list.slice();
      }
    }
  }
  const KINDS = () => SDT.MAP.chestKinds;
  const rndInt = (a, b) => a + Math.floor(Random.random('loot', 'reward') * (b - a + 1));

  // W2-05（2026-09-27 R2）：档位色带钩子——弹层 .card.chest 挂 tier-{kind} 类，
  // 视觉（标题底边线/描边/标题字色）在 css/expedition-rewards.css 按 小=古朴灰/
  // 中=稀有蓝/大=传说金 分档；boss/职业箱不挂类保持现状。纯呈现，不改掉落语义。
  const TIER_KINDS = new Set(['small', 'medium', 'large']);
  function markChestTier(cur) {
    const card = document.querySelector('#overlay .card.chest');
    if (!card) return;
    if (!cur?.battleSummary || !UI.el?.ovBody?.querySelector('.reward-head')) card.classList.remove('fx-victory');
    card.classList.remove('tier-small', 'tier-medium', 'tier-large');   // 弹层卡节点跨次复用，先清旧档位再挂（实测会累积）
    if (!cur || !TIER_KINDS.has(cur.kind) || cur.isClass) return;
    card.classList.add('tier-' + cur.kind);
  }

  // 同一面板去重（2026-09-13 老板口径：同一个选择面板内不许重复）：
  // 除同 id 外，卡名相同的不同版本（如「冰冻药水」有法术/道具两张）在面板里
  // 看起来也是同一张牌，一并算重复。ids 同时喂给 cards.js 随机池排除
  // （pickOfRarity / randomDropCard 的 taken 按 id 判重）。
  function panelSeen() {
    const ids = new Set(), names = new Set();
    return {
      ids,
      dup: (card) => !card || ids.has(card.id) || names.has(card.name),
      add: (card) => { ids.add(card.id); names.add(card.name); },
    };
  }

  // 掷一个搜刮点的完整内容：cards=开出的卡（密封物资箱为 3 选 1 候选），coins=内含币
  function rollContents(kind, isClass) {
    const K = KINDS()[kind] || KINDS().small;
    const c = { kind, cards: [], coins: 0, isClass: !!isClass, claimMode:K.pickFrom ? 'one' : 'all' };
    const seen = panelSeen();
    const rollPetEgg = () => {
      // 基础候选到此固定；宠物蛋及后续附赠不参与三选一的永久放弃。
      if (c.claimMode === 'one') {
        if (c.cards.length) c.choiceCount = c.cards.length;
        else c.claimMode = 'all'; // 空职业/随机池只可能留下附赠，不保存无效的 choiceCount:0。
      }
      const eggRate = SDT.Base.petEggDropChance();
      let eggGranted = false;
      if (Random.random('loot', 'reward') < eggRate) {
        const egg = (SDT.Cards.all() || []).find(x => x.id === 'pet-egg');
        if (egg && !seen.dup(egg)) {
          seen.add(egg); c.cards.push(egg); c.eggHit = true;
          eggGranted = true;
        }
      }
      // Failed writes keep the legacy in-memory progression; they never reroll
      // or revoke an already determined reward.
      const slot = SDT.Base.slot;
      Promise.resolve(SDT.Base.recordPetEggChestResult({ eggGranted })).then(result => {
        if (result?.persisted === false && slot && SDT.Base.slot === slot) {
          UI.log('[[icon:cross]] 伙伴蛋保底计数尚未保存；本次奖励已固定，请重试保存', 'warn');
        }
      });
    };
    // 职业搜刮点：只掉落本职业的职业卡牌（2026-09-06）
    if (isClass && kind !== 'boss') {
      const pool = (G && G.myClass ? SDT.Cards.classPool(G.myClass) : []).filter(x => x.rarity === '职业');
      const n0 = K.pickFrom || K.cards || 0;
      // 职业卡池很浅（每个职业只有 4 张）：三选一不去重时撞出重复牌的概率高达 62.5%。
      // 挑不满就少给几张（池子里有多少给多少），不拿重复牌凑数。
      for (let i = 0; i < Math.min(n0, pool.length); i++) {
        let pick = null;
        for (let guard = 0; guard < 40; guard++) {
          const card = pool[Math.floor(Random.random('loot', 'reward') * pool.length)];
          if (!seen.dup(card)) { pick = card; break; }
        }
        if (!pick) break;
        seen.add(pick);
        c.cards.push(pick);
      }
      if (K.coins) c.coins = rndInt(K.coins[0], K.coins[1]);
      rollPetEgg();
      return c;
    }
    // 随机卡池（2026-09-08 定版爆率）：只开 武术/法术/装备/道具/资源 五类，
    // 稀有度 古朴:稀有:史诗:传说 = 60:28:9:3，同稀有度内均分、道具 ×0.7；
    // 初始/职业/衍生/棱彩/生物不直接生成
    // （统一走 SDT.Cards.randomDropCard，职业卡只能从职业卡池获取）；同一搜刮点内不重复
    const n = K.pickFrom || K.cards || 0;
    for (let i = 0; i < n; i++) {
      let card = null;
      for (let guard = 0; guard < 40 && !card; guard++) {
        // mode 由流程层读门面后传入（2026-09-11 架构批次 1：cards 数据模块不读全局会话）
        const got = SDT.Cards.randomDropCard(seen.ids, (SDT.game && SDT.game.mode) || null, K.resourceOnly ? '资源' : null);
        if (!got) break;
        // 只撞卡名（不同版本的同一张牌）时，记下 id 再抽一张，别停下
        if (seen.dup(got)) { seen.ids.add(got.id); continue; }
        card = got;
      }
      if (!card) break;
      seen.add(card);
      c.cards.push(card);
    }
    // Every chest reward advances the same hard-pity counter, including class chests.
    rollPetEgg();
    if (K.coins) c.coins = rndInt(K.coins[0], K.coins[1]);
    // BOSS搜刮点额外附赠金币/银币/铜币卡之一，直接并入 cards。
    // 注意：币名要先取好再 find——把随机取名写进 find 回调会对每张库卡重新随机
    const lib = SDT.Cards.all();
    if (K.coinCards && K.coinCards.length) {
      const cname = K.coinCards[Math.floor(Random.random('loot', 'reward') * K.coinCards.length)];
      const coin = lib.find(x => x.name === cname);
      if (coin && !seen.dup(coin)) { seen.add(coin); c.cards.push(coin); }
    }
    return c;
  }

  // ---------- 掉落掷骰：opts = { isBoss, layer } → 搜刮点实例 [{kind}] ----------
  // 职业搜刮点概率（需求 #3/#4）：基础 25%；携带宠物「猎鹰宝宝」时提高至 35%
  const classChestChance = () => {
    const B = window.SDT.Base;
    const pet = B && B.carriedPet && B.carriedPet();
    return (pet && pet.effect && pet.effect.classChest) || 0.25;
  };
  function rollDrops(opts) {
    if (opts && opts.isBoss) return [{ kind: 'boss' }];
    // 封街巨躯（第 3/4 层精英，2026-09-09 玩法定版）：固定奖励 2 个军用保险柜
    // （30% 概率额外 1 张传说卡在战后结算 game.bag.js settle 里判发）
    const names = (opts && opts.foeNames) || [];
    if (names.some(n => String(n).includes('巨兽'))) return [{ kind: 'large' }, { kind: 'large' }];
    const specs = SDT.MAP.layerChests;
    const li = opts && typeof opts.layer === 'number' ? opts.layer : 0;
    const spec = specs[li] || specs[0];
    const out = [];
    // 固定箱型和随机箱型共用职业搜刮点概率（基础 25%，猎鹰宝宝 35%）。
    const addChest = kind => out.push({ kind, isClass: Random.random('loot', 'reward') < classChestChance() });
    const weighted = (list, pick) => {
      const total = list.reduce((s, e) => s + e.w, 0);
      let roll = Random.random('loot', 'reward') * total;
      for (const e of list) { roll -= e.w; if (roll <= 0) return pick(e); }
      return pick(list[list.length - 1]);
    };
    if (spec.fixed) {
      spec.fixed.forEach(part => {
        for (let i = 0; i < (part.n || 0); i++) addChest(part.k);
      });
    } else {
      const chests = weighted(spec.count, e => e.n);
      for (let i = 0; i < chests; i++) addChest(weighted(spec.types, e => e.k));
    }
    if (out.some(c => c.isClass)) UI.log('[[icon:archive]] 出现黑色<b>职业搜刮点</b>——只掉落职业卡牌！', 'loot');
    return out;
  }

  // 掉落摘要文案：小型物资箱×2、军用保险柜×1
  function dropText(chests) {
    const counts = {};
    chests.forEach(c => { const k = c.kind + (c.isClass ? ':cls' : ''); counts[k] = (counts[k] || 0) + 1; });
    return Object.entries(counts)
      .map(([k, n]) => `<b>${n}</b> 个${k.endsWith(':cls') ? '职业·' : ''}${KINDS()[k.split(':')[0]].name}`)
      .join('，');
  }

  // 队列持有整批进度；处理当前箱后继续下一箱，再交还节点或胜利续流。
  function open(game, chests, done, opts) {
    clearNoticeContext();

    const K = Object.assign({ resourceOnly: false }, opts || {});
    G = game;
    parked = false;
    beforeMapReturn = K.beforeMapReturn || null;
    beforeComplete = K.beforeComplete || null;
    saveContext = { onCell:!!K.onCell, consumeNode:!!K.consumeNode,
      ...(K.battleSettlement ? { battleSettlement:K.battleSettlement } : {}) };
    saveBinding = bindSave(game);
    rewardViewVersion++;
    queue = chests.map((chest, i) => ({ ...chest, battleSummary: i === 0 ? K.battleSummary || null : null }));
    idx = 0; cur = null; overviewMode = true; rewardScreen = 'overview';
    onDone = done || null;
    G.state = 'modal';
    if (!queue.length) { finishQueue(); return; }
    presentRewardBox(0);
  }

  const boxResolved = box => !!box && box.cards.every((_, i) => box.taken.has(i) || box.lost.has(i))
    && (!box.coins || box.coinsReceived);
  const allBoxesResolved = () => queue.length > 0 && queue.every(box => box.completed || boxResolved(box.reward));
  const cardsResolved = box => !!box && box.rewardStage !== 'chest' && box.rewardStage !== 'opening'
    && box.cards.every((_, i) => box.taken.has(i) || box.lost.has(i));
  const pendingBox = slot => !slot.completed && (!cardsResolved(slot.reward) || !!(slot.reward?.coins && !slot.reward.coinsReceived));
  function nextPendingBoxIndex() {
    const opened = queue.findIndex(slot => pendingBox(slot) && slot.reward && slot.reward.rewardStage !== 'chest');
    return opened >= 0 ? opened : queue.findIndex(pendingBox);
  }
  const compactNotice = notice => {
    const text = String(notice || '').replaceAll('本次远征背包', '背包').replaceAll('，整理背包后可重试', '');
    if (/^(已入背包 \d+ 张|「.+」已入背包)$/.test(text)) return '';
    if (/^(已入背包 \d+ 张，\d+ 张放不下|「.+」当前放不下)$/.test(text)) return '暂时无法领取';
    return text;
  };

  async function finishQueue() {
    if (rewardBusy()) return false;
    const game = G, binding = saveBinding;
    const emptyPage = !cur ? captureOverlayPage(UI) : null;
    const ownsCompletionPage = () => !emptyPage || (emptyPage.matches()
      && emptyPage.overlay?.hidden === emptyPage.hidden && !emptyPage.overlay?.dataset?.uiClosing
      && !emptyPage.overlay?.classList?.contains('closing'));
    // 普通节点先保存“已完成且没有待领奖”的稳定点，再释放领奖引用。
    // 战斗的额外奖励和 Base+Run 提交继续由原完成回调持有，不提前写普通存档。
    if (saveContext?.onCell && !saveContext.battleSettlement) {
      const key = `${game.layerIdx},${game.trackPos}`;
      const hadNode = Object.hasOwn(game.nodeChestRewards || {}, key);
      const previousNode = game.nodeChestRewards?.[key];
      binding.mutation = true;
      const persisted = await saveRunCheckpoint(() => {
        if (beforeComplete?.() === false) return false;
        if (!ownsRewardSession(game, binding)) return false;
        parked = true;
        game.state = 'idle';
        if (game.nodeChestRewards) delete game.nodeChestRewards[key];
        return saveRewardCheckpoint(game);
      });
      binding.mutation = false;
      if (G !== game || saveBinding !== binding || !matchesRewardRun(game, binding)) return false;
      if (!persisted) {
        parked = false; game.state = 'modal';
        if (hadNode) (game.nodeChestRewards ||= {})[key] = previousNode;
        returnNotice = '奖励进度尚未保存成功，请重试保存；暂勿刷新页面。';
        if (cur) renderCurrentStage();
        else if (ownsCompletionPage()) renderEmptyCompletionFailure();
        return false;
      }
    }
    clearNoticeContext();
    closeRewardZoom();
    if (!ownsRewardSession(game, binding)) return false;

    if (G.nodeChestRewards) delete G.nodeChestRewards[`${G.layerIdx},${G.trackPos}`];
    searchSeq++;              // 作废旧页揭晓音效。
    if (ownsCompletionPage()) UI.hideOverlay();
    if (!ownsRewardSession(game, binding)) return false;
    G.state = 'idle';
    cur = null;
    queue = [];   // 清除活动领奖引用，再调用一次原续流。
    saveContext = null;
    saveBinding = null;
    beforeComplete = null;
    const cb = onDone;
    onDone = null;
    if (cb) cb();
    return true;
  }

  function prepareBox(index) {
    const game = G, binding = saveBinding;
    const slot = queue[index];
    if (!slot || slot.completed) return false;
    if (!slot.reward) slot.reward = Object.assign(rollContents(slot.kind, slot.isClass), {
      selected:null, taken:new Set(), lost:new Set(), coinsReceived:false,
      leaveConfirm:false, notice:'', battleSummary:slot.battleSummary || null, rewardStage:'chest',
    });
    if (!ownsRewardSession(game, binding)) return false;
    idx = index + 1; cur = slot.reward;
    return true;
  }

  function next() {
    if (!boxResolved(cur)) return;
    queue[idx - 1].completed = true;
    if (!overviewMode || allBoxesResolved()) return finishQueue();
    return closePicker();
  }

  // Opening, resuming and advancing use one presentation path; grants stay below.
  function presentRewardBox(index) {
    const game = G, binding = saveBinding;
    if (!prepareBox(index)) return false;
    if (!ownsRewardSession(game, binding)) return false;
    const box = cur;
    closeRewardZoom();
    if (!ownsRewardSession(game, binding) || cur !== box) return false;
    searchSeq++;
    if (noticeFailure?.box !== cur) clearNoticeContext();
    retainPartialReward(() => collectCoinsOnce(cur));
    if (!ownsRewardSession(game, binding) || cur !== box) return false;
    rewardScreen = 'cards';
    cur.rewardStage = 'cards';
    const saving = persistRewardOnPage(() => render());
    if (ownsRewardSession(game, binding) && cur === box) scheduleRevealSfx();
    return saving;
  }

  function closePicker() {
    const game = G, binding = saveBinding, box = cur;
    rememberRewardPosition(); closeRewardZoom();
    if (!ownsRewardSession(game, binding) || cur !== box) return false;
    searchSeq++;
    queue[idx - 1].completed = boxResolved(cur);
    cur.leaveConfirm = false;
    const pending = nextPendingBoxIndex();
    if (boxResolved(cur) && pending >= 0) return presentRewardBox(pending);
    rewardScreen = 'cards';
    return persistRewardOnPage(() => render());
  }

  // Empty batches still complete through the same node checkpoint.
  // Their retry saves completion directly, without inventing a reward snapshot.
  function renderEmptyCompletionFailure() {
    const game = G, binding = saveBinding;
    UI.showOverlay('[[icon:archive]] 收获', rewardSceneHTML({
      title:translateGameText('奖励已处理'), cards:`<p class="reward-empty">${uiText('这里没有奖励', 'No rewards here.')}</p>`,
      warning:`<p class="reward-notice" role="status">${esc(translateGameText(returnNotice))}</p>`,
      actions:rewardExitHTML('chestFinish', '重试保存并继续'),
    }), 'chest');
    if (!ownsRewardSession(game, binding)) return;
    markChestTier(null);
    const page = captureOverlayPage(UI);
    binding.surface = page.root;
    const active = () => G === game && saveBinding === binding && isCurrentRewardRun()
      && !rewardBusy() && !cur && !queue.length && game.state === 'modal' && page.current();
    const act = createRoomActions(UI, active);
    act('chestFinish', () => {
      const release = beginRoomSave(page.root);
      return finishQueue().finally(release);
    });
  }

  function renderCurrentStage() {
    if (overviewMode && rewardScreen === 'overview') {
      const pending = nextPendingBoxIndex();
      if (pending >= 0) presentRewardBox(pending);
      else { rewardScreen = 'cards'; render(); }
    }
    else if (cur.rewardStage === 'opening' || cur.rewardStage === 'chest') { cur.rewardStage = 'cards'; return persistRewardOnPage(() => render()); }
    else render();
  }

  const rewardRarity = (card) => SDT.Cards.rarityOf?.(card) || card.rarity;

  function render(grantFailed = false, focusIntent = null) {
    const game = G, binding = saveBinding, box = cur;
    const K = KINDS()[cur.kind];
    const taken = cur.taken || (cur.taken = new Set());
    const lost = cur.lost || (cur.lost = new Set());
    // 宠物蛋、阿猫附赠追加在基础候选之后，不参与原三选一的永久放弃。
    const choiceCount = cur.choiceCount ?? cur.cards.length;
    const choice = cur.claimMode === 'one';
    const isChoice = index => choice && index < choiceCount;
    const isPick = choice && cur.cards.some((_, i) => isChoice(i) && !taken.has(i) && !lost.has(i));
    const selected = Number.isInteger(cur.selected) ? cur.selected : null;
    const progress = rewardProgress(cur.cards, taken, lost);
    const chosenCard = choice ? cur.cards.find((_, i) => isChoice(i) && taken.has(i)) : null;
    const bonusPending = choice ? cur.cards.filter((_, i) => !isChoice(i) && !taken.has(i) && !lost.has(i)).length : 0;
    const cardsHTML = cur.cards.map((card, i) => {
      const got = taken.has(i), dropped = lost.has(i);
      const fits = G.canReceiveCard ? G.canReceiveCard(card) : true;
      const category = isChoice(i) ? 'choice' : choice ? 'bonus' : 'loot';
      const action = rewardClaimHTML({ index:i, cardName:card.name, state:rewardCardState(taken, lost, i), choice:isChoice(i), fits, disabled:cur.leaveConfirm, claimMode:cur.claimMode, bonus:category === 'bonus' });
      const heading = choice && cur.cards.length > choiceCount && i === 0 ? `<header class="reward-group-heading reward-choice-heading" data-reward-group="choice"><strong>${uiText('候选', 'Choices')}</strong></header>`
        : choice && i === choiceCount ? `<header class="reward-group-heading reward-bonus-heading" data-reward-group="bonus"><strong>${uiText('附赠', 'Bonus')}</strong><span>${bonusPending || uiText('已领取', 'Claimed')}</span></header>` : '';
      return heading + rewardCardUnitHTML({ card, face:SDT.Cards.cardHTML(card), index:i, readAction:'chestSelect', action,
        className:`${selected === i && !got && !dropped ? 'is-pending-target' : ''}${got ? ' got' : dropped ? ' dropped' : ''}`,
        rarity:rewardRarity(card), category, listItem:!choice });
    }).join('');
    // 容量预检（2026-09-09 老板定向）：全部收下放不下时先提示清理背包——
    // 按实际顺序模拟同名分堆/占格；成功收到珍珠盒后，后续资源可使用其扩格。
    const rest = progress.pending;
    let cant = 0;
    if (!isPick) {
      ({ cant } = previewCardRewards(rest, {
        ownedCards:G.ownedCards, usedSlots:G.usedSlots(), baseCap:SDT.Base.bagCap(), totalCap:G.bagCap(),
      }));
    }
    // 容量失败是当前状态；保留领取事实，并兼容旧存档中的两类容量提示。
    let notice = returnNotice || cur.notice;
    // 实际拒收优先于预测；同一奖励整理后容量状态真变，才允许重新校准。
    if (grantFailed) noticeFailure = { box:cur, notice };
    const actualFailure = noticeFailure?.box === cur && noticeFailure.notice === notice;
    const bulkCapacityNotice = /^(已入背包 \d+ 张)，\d+ 张放不下，整理背包后可重试$/.exec(notice || '');
    if (!actualFailure && bulkCapacityNotice && !isPick) {
      notice = `${bulkCapacityNotice[1]}${cant ? `，${cant} 张放不下，整理背包后可重试` : ''}`;
    } else if (!actualFailure && G.canReceiveCard && rest.some(c => notice === `「${c.name}」当前放不下，整理背包后可重试` && G.canReceiveCard(c))) {
      notice = '';
    }
    const noneFit = rest.length > 0 && !rest.some(card => !G.canReceiveCard || G.canReceiveCard(card));
    const informationalNotice = notice && !bulkCapacityNotice
      && !cur.cards.some(card => notice === `「${card.name}」当前放不下，整理背包后可重试`);
    const capacityNote = actualFailure || informationalNotice ? translateGameText(compactNotice(notice)) : '';
    const finished = rest.length === 0;
    const leaveConfirmation = cur.leaveConfirm
      ? `<div class="reward-leave-confirm"><p>${uiText(`永久放弃剩余 ${rest.length} 张卡牌？离开后无法找回。`, `Leave ${rest.length} unclaimed card${rest.length === 1 ? '' : 's'} behind? You cannot recover them after leaving.`)}</p><button type="button" class="reward-secondary" data-act="chestStay" data-cancel="true">${translateGameText('继续领取')}</button><button type="button" class="reward-secondary danger" data-act="chestLeave">${uiText('确认放弃', 'Leave Rewards Behind')}</button></div>`
      : '';
    const ops = cur.leaveConfirm ? '' : finished ? rewardExitHTML('chestContinue', '继续探索') : rewardExitHTML('chestReturn', '返回地图');
    const bulk = !finished && !isPick && !cur.leaveConfirm && rest.length > 1 && (!noneFit || (!overviewMode && cur.coins && !cur.coinsReceived))
      ? `<button type="button" class="reward-secondary" data-act="chestTake">${uiText('全部收下', 'Claim All')}</button>` : '';
    const coins = !overviewMode && cur.coins ? `<article class="reward-unit reward-coin-unit${cur.coinsReceived ? ' got' : ''}" aria-label="${uiText('金币奖励', 'Gold Reward')}"><div class="reward-coin-art" aria-hidden="true">[[icon:coin]]</div><div class="reward-coin-amount">×${cur.coins}</div>${cur.coinsReceived ? `<span class="reward-unit-state">${uiText('已收下', 'Claimed')}</span>` : `<button type="button" class="reward-claim" data-act="chestCoins"${cur.leaveConfirm ? ' disabled' : ''}>${uiText('收下', 'Claim')}</button>`}</article>` : '';
    const footer = `<span class="reward-capacity">[[icon:bag]] ${G.bagCapacityText?.() || `${G.usedSlots()}/${G.bagCap()} 格`}</span>${returnNotice ? `<button type="button" class="reward-bag" data-act="chestRetrySave">${translateGameText('重试保存')}</button>` : ''}${!finished ? `<button type="button" class="reward-bag${noneFit ? ' is-primary' : ''}" data-act="chestOpenBag">${uiText('整理背包', 'Organize Backpack')}</button>` : ''}${!finished && !cur.leaveConfirm ? `<details class="reward-secondary-options"><summary>${uiText('其他操作', 'More Actions')}</summary><button type="button" class="reward-bag danger" data-act="chestSkip" data-cancel="false">${uiText('放弃剩余卡牌', 'Forfeit Remaining Cards')}</button></details>` : ''}${capacityNote && !finished && !cur.leaveConfirm ? `<span class="reward-capacity-note" role="status">${esc(capacityNote)}</span>` : ''}${leaveConfirmation}`;
    const extraCount = Math.max(0, cur.cards.length - (cur.choiceCount ?? cur.cards.length))
      + (cur.claimMode !== 'one' && cur.eggHit ? 1 : 0);
    const countLabel = [isPick && extraCount ? `附赠 ${extraCount} 张` : '', cur.coinsReceived && cur.coins ? `金币 +${cur.coins}` : ''].filter(Boolean).join(' · ');
    const picker = explorationRewardHTML({ receipt:finished && (!cur.coins || cur.coinsReceived), manifest:{ received:progress.takenCount, pending:rest.length, forfeited:progress.lostCount, choice:isPick, bonusPending, coins:cur.coins, coinsReceived:cur.coinsReceived },
      title:translateGameText(overviewMode ? rewardPickerTitle({ finished, isPick, choice, count:cur.cards.length, randomSingle:cur.kind === 'small' && !cur.isClass && K.cards === 1 && !K.pickFrom }) : cur.title || (cur.battleSummary ? '战斗胜利' : isPick ? '选择收获' : '搜刮完成')),
      source:`${translateGameText(cur.source || (cur.isClass ? '职业补给' : K.name))}${queue.length > 1 ? ` · ${idx}/${queue.length}` : ''}`,
      countLabel,
      claimMode:cur.claimMode,
      progress:{ total:cur.cards.length, pending:rest.length, received:progress.takenCount, choiceCount, choicePending:isPick, choiceName:chosenCard?.name || '', bonusPending },
      cards:cardsHTML || (coins ? '' : `<p class="reward-empty">${uiText('这里没有奖励', 'No rewards here.')}</p>`),
      actions:`${ops}${bulk}`, coins, footer, warning:returnNotice ? `<p class="reward-notice" role="status">${esc(translateGameText(returnNotice))}</p>` : !finished && !cur.leaveConfirm ? `<p class="reward-notice">${uiText('整理背包后仍可领取。前往下一地点后，未领取的奖励将丢失。', 'You can claim these rewards after organizing your backpack. Leaving this site forfeits unclaimed rewards.')}</p>` : '', count:cur.cards.length + (coins ? 1 : 0),
      className:`reward-v14${overviewMode ? '' : ' reward-standalone-picker'}${taken.size || lost.size ? ' no-anim' : ''}`,
    });
    const body = picker;
    if (!ownsRewardSession(game, binding) || cur !== box) return;
    const currentBody = UI.el?.ovBody;
    const focus = captureRewardActionFocus(currentBody, { intent:focusIntent });
    if (binding.surface === currentBody?.querySelector('.reward-v14') && binding.surface && !UI.el?.overlay?.hidden) {
      rememberRewardPosition();
      if (!patchRewardScene(currentBody, SDT.Icons.rich(body))) currentBody.innerHTML = SDT.Icons.rich(body);
    } else {
      const context = cur.battleSummary ? uiText('搜刮！战斗胜利', 'Battle Victory Loot') : uiText('收获', 'Loot');
      const chestName = `${cur.isClass ? uiText('职业·', 'Class ') : ''}${translateGameText(K.name)}`;
      const position = uiText(`第 ${idx} / ${queue.length}`, `${idx} of ${queue.length}`);
      UI.showOverlay(`[[icon:archive]] ${context} · ${chestName} · ${position}`, body, 'chest');
    }
    if (!ownsRewardSession(game, binding) || cur !== box) return;
    restoreRewardPosition();
    restoreRewardActionFocus(UI.el.ovBody, focus);
    if (!focus && rewardPositions.has(cur) && Number.isInteger(cur.selected)) {
      /** @type {HTMLElement} */ (UI.el.ovBody.querySelector(`[data-act="chestSelect"][data-i="${cur.selected}"]`))?.focus({ preventScroll:true });
    }
    if (cur.leaveConfirm) /** @type {HTMLElement} */ (UI.el.ovBody.querySelector('[data-act="chestStay"]'))?.focus({ preventScroll:true });
    markChestTier(cur);
    const renderedBox = cur;
    const renderedVersion = ++rewardViewVersion;
    const surface = UI.el?.ovBody?.querySelector('.reward-v14');
    binding.surface = surface;
    initRewardInteraction(surface);
    const isLiveReward = (allowBusy = false) => (allowBusy || !rewardBusy()) && ownsRewardSession(game, binding)
      && renderedVersion === rewardViewVersion && isCurrentRewardRun() && cur === renderedBox && G.state === 'modal' &&
      !!surface && UI.el?.ovBody?.querySelector('.reward-v14') === surface && !UI.el?.overlay?.hidden
      && !UI.el?.overlay?.classList?.contains('closing');
    const act = createRoomActions(UI, isLiveReward);
    UI.act('chestClosePicker', () => { if (overviewMode && isLiveReward()) return closePicker(); });
    act('chestTake', () => { if (!isPick && !cur.leaveConfirm) return takeAll(); });
    UI.act('chestReturn', () => isLiveReward(true) ? returnToMap() : false);
    act('chestRetrySave', () => persistRewardOnPage(undefined, true));
    act('chestCoins', () => {
      if (cur.leaveConfirm || cur.coinsReceived) return;
      retainPartialReward(() => collectCoinsOnce());
      if (!isLiveReward()) return;
      return persistRewardOnPage(() => { UI.refresh(G); render(); });
    });
    act('chestSelect', (d) => {
      const i = Number(d.i);
      if (!Number.isInteger(i) || !cur.cards[i]) return;
      cur.selected = i;
      cur.leaveConfirm = false;
      cur.notice = '';
      const card = cur.cards[i];
      const available = !cur.taken.has(i) && !cur.lost.has(i);
      const fits = G.canReceiveCard ? G.canReceiveCard(card) : true;
      const source = /** @type {HTMLElement} */ (UI.el.ovBody.querySelector(`[data-act="chestSelect"][data-i="${i}"]`));
      UI.showCardZoom?.(card, { from:source, returnFocus:source, hideNote:true, presentation:'expedition',
        footer:available ? rewardClaimHTML({ index:i, cardName:card.name, choice:isChoice(i), fits, disabled:cur.leaveConfirm, zoom:true, claimMode:cur.claimMode, bonus:choice && !isChoice(i) }) : '' });
      if (isLiveReward()) rewardZoom = document.getElementById('cardZoom');
    });
    act('chestTake1', d => {
      if (!cur.leaveConfirm && !isChoice(Number(d.i))) return claimRewardAt(Number(d.i));
    });
    act('chestMakeRoom', d => {
      if (cur.leaveConfirm) return;
      const i = Number(d.i), box = cur;
      if (!box.cards[i] || box.taken.has(i) || box.lost.has(i)) return;
      rememberRewardPosition();
      closeRewardZoom();
      if (!isLiveReward()) return;
      box.selected = i;
      bagSlots.showBackpack();
    });
    act('chestSkip', () => {
      if (cur.cards.some((_, i) => !cur.taken.has(i) && !cur.lost.has(i))) {
        cur.leaveConfirm = true;
        cur.notice = '';
        render();
      } else {
        const changed = !overviewMode && retainPartialReward(() => collectCoinsOnce());
        if (!isLiveReward()) return;
        if (changed) persistReward();
        if (!isLiveReward()) return;
        return next();
      }
    });
    act('chestStay', () => { cur.leaveConfirm = false; render(); });
    act('chestLeave', () => {
      if (!cur.leaveConfirm) return;
      cur.cards.forEach((_, i) => { if (!cur.taken.has(i)) cur.lost.add(i); });
      if (!overviewMode) retainPartialReward(() => collectCoinsOnce());
      if (!isLiveReward()) return;
      if (overviewMode) UI.log('（未收取的卡牌已永久放弃，无法找回）', 'dim');
      if (!isLiveReward()) return;
      cur.leaveConfirm = false;
      cur.notice = '剩余卡牌已永久放弃';
      if (overviewMode) return closePicker();
      return persistRewardOnPage(() => {
        UI.log('（未收取的卡牌已永久放弃，无法找回）', 'dim');
        render();
      });
    });
    act('chestContinue', () => {
      if (cur.cards.some((_, i) => !cur.taken.has(i) && !cur.lost.has(i))) return;
      const changed = retainPartialReward(() => collectCoinsOnce());
      if (!isLiveReward()) return;
      if (changed) persistReward();
      if (!isLiveReward()) return;
      return next();
    });
    act('chestOpenBag', () => { closeRewardZoom(); if (isLiveReward()) bagSlots.showBackpack(); });
    act('chestPick', d => {
      if (isPick && !cur.leaveConfirm && isChoice(Number(d.i))) return claimRewardAt(Number(d.i));
    });
    UI.refresh(G);
  }

  // Both direct receipt and in-context organization use the same grant/choice boundary.
  async function claimRewardAt(i) {
    if (rewardBusy() || !isCurrentRewardRun() || !cur || cur.leaveConfirm) return;
    const box = cur, game = G, binding = saveBinding;
    const card = box.cards[i];
    if (!card || box.taken.has(i) || box.lost.has(i)) return;
    const choiceCount = box.choiceCount ?? box.cards.length;
    const choice = box.claimMode === 'one' && i < choiceCount;
    closeRewardZoom();
    if (!ownsRewardSession(game, binding) || cur !== box) return;
    box.selected = i;
    let granted;
    binding.mutation = true;
    try { granted = grantRewardCard(card, game, box); }
    finally { binding.mutation = false; }
    if (granted) {
      box.taken.add(i);
      if (choice) box.cards.forEach((_, other) => { if (other < choiceCount && other !== i) box.lost.add(other); });
    }
    if (!ownsRewardSession(game, binding) || cur !== box) return;
    if (!granted) {
      cur.notice = `「${card.name}」当前放不下，整理背包后可重试`;
      render(true, { action:choice ? 'chestPick' : 'chestTake1', index:String(i) }); return;
    }
    binding.mutation = true;
    let persisted;
    try { persisted = await persistReward(); } finally { binding.mutation = false; }
    if (cur !== box || G !== game || saveBinding !== binding || !isCurrentRewardRun()) return;
    cur.notice = `「${card.name}」已入本次远征背包`;
    if (persisted !== false && !saveContext?.battleSettlement && overviewMode && queue.length === 1 && cur.kind === 'small' && cur.cards.length === 1 && cur.claimMode !== 'one' && allBoxesResolved()) {
      const version = rewardViewVersion;
      if (await finishQueue() && version === rewardViewVersion && !saveBinding) showRewardCompletionReceipt([card]);
      return;
    }
    if (overviewMode && cur.cards.every((_, j) => cur.taken.has(j) || cur.lost.has(j))) await closePicker();
    else render(false, { action:choice ? 'chestPick' : 'chestTake1', index:String(i) });
    showRewardCardFeedback(UI.el?.ovBody, [card], { token:game,
      isCurrent:() => G === game && saveBinding === binding && !parked && matchesRewardRun(game, binding) });
  }

  // 逐卡揭晓音效：史诗叮鸣、传说号角；揭晓卡带过冲 pop（game-feel）
  function scheduleRevealSfx() {
    const sequence = searchSeq;
    const revealed = cur;
    (cur.cards || []).forEach((c, i) => {
      setTimeout(() => {
        // 测试环境拆除后定时器仍触发（逐卡揭晓音效定时器无清理通道）：document 已删时安全短路；浏览器内不可达，行为逐字不变。
        if (typeof document === "undefined" || !isCurrentRewardRun() || sequence !== searchSeq || cur !== revealed || cur.taken?.has(i)) return;
        const hand = UI.el?.ovBody?.querySelector('.loot-scroll .reward-objects');
        if (!hand) return;
        SDT.Sound.sfx('reveal');
        const rarity = rewardRarity(c);
        if (rarity === '传说' || rarity === '棱彩') SDT.Sound.sfx('legend');
        else if (rarity === '史诗') SDT.Sound.sfx('ding');
        const cards = hand.children;
        const el = cards[i] || cards[cards.length - 1];
        if (el && SDT.Motion && !['史诗', '传说', '棱彩'].includes(rarity)) SDT.Motion.pop(el);
      }, 140 + i * 170);
    });
  }

  // 附赠先追加到同一快照，再与本体 taken 一起保存；不因当前容量丢弃或重掷。
  function grantRewardCard(card, game, box) {
    noticeFailure = null;
    return game.grantCard(card, { silent: true,
      ...(saveContext?.heroRoadBattles ? { heroRoadBattles:saveContext.heroRoadBattles } : {}),
      ...(saveContext?.pearlResourceId ? { pearlResourceId:saveContext.pearlResourceId } : {}),
      deferAcquiredCard: extra => {
      box.choiceCount ??= box.cards.length;
      box.cards.push({ ...extra });
    } });
  }

  function takeAll() {
    const game = G, binding = saveBinding, box = cur;
    const taken = box.taken;
    const received = [];
    let grantFailed = false;
    binding.mutation = true;
    try {
      retainPartialReward(() => {
        box.cards.forEach((card, i) => {
          if (!ownsRewardSession(game, binding) || box !== cur || taken.has(i) || box.lost.has(i)) return;
          if (grantRewardCard(card, game, box)) { taken.add(i); received.push(card); }
          else grantFailed = true;
        });
      });
    } finally { binding.mutation = false; }
    if (!ownsRewardSession(game, binding) || box !== cur) return;
    if (!overviewMode) retainPartialReward(() => collectCoinsOnce());
    if (!ownsRewardSession(game, binding) || box !== cur) return;
    if (overviewMode && !cur.cards.length && !cur.coins) UI.log('（空的——早被别的拾荒者搬空了……）', 'dim');
    if (!ownsRewardSession(game, binding) || box !== cur) return;
    const pending = cur.cards.filter((_, i) => !taken.has(i) && !cur.lost.has(i)).length;
    cur.notice = `已入背包 ${taken.size} 张${pending ? `，${pending} 张放不下，整理背包后可重试` : ''}`;
    const closing = overviewMode && !pending ? closePicker() : null;
    if (!ownsRewardSession(game, binding)) return closing;
    const saving = closing || persistRewardOnPage(() => {
      if (!cur.cards.length && !cur.coins) UI.log('（空的——早被别的拾荒者搬空了……）', 'dim');
      render(grantFailed);
    });
    showRewardCardFeedback(UI.el?.ovBody, received, { token:game,
      isCurrent:() => G === game && saveBinding === binding && !parked && matchesRewardRun(game, binding) });
    return saving;
  }

  function collectCoinsOnce(box = cur) {
    const game = G;
    if (!box || box.coinsReceived) return false;
    box.coinsReceived = true;
    if (box.coins) game.gainCoins(box.coins);
    return true;
  }

  // 挂起/恢复（2026-09-09 留言 #13）：搜刮界面允许打开背包——
  // suspend 作废旧页揭晓音效，恢复时只重绘已确定的奖励。
  // 背包关闭后 resume 重新渲染当前搜刮面板继续领取。
  const bagCapacityFingerprint = () => JSON.stringify([
    SDT.Base.bagCap(), G.bagCap(), G.usedSlots(), G.inventory?.length || 0,
    G.ownedCards.map(o => [o.card.id, o.card.name, o.card.type, !!o.safe, !!o.stored]),
  ]);
  function suspend() {
    const game = G, binding = saveBinding;
    rememberRewardPosition();
    closeRewardZoom();
    if (!ownsRewardSession(game, binding)) return false;

    searchSeq++;
    const active = isCurrentRewardRun() && !!(cur || queue.length);
    if (!active || !cur) suspendedBag = null;
    else if (suspendedBag?.box !== cur) suspendedBag = { box:cur, fingerprint:bagCapacityFingerprint() };
    return active;
  }
  function resume() {
    const game = G, binding = saveBinding, box = cur;
    if (isCurrentRewardRun() && cur) {
      if (suspendedBag?.box === box) {
        const changed = suspendedBag.fingerprint !== bagCapacityFingerprint();
        if (!ownsRewardSession(game, binding) || box !== cur) return;
        if (changed) noticeFailure = null;
      }
      if (!ownsRewardSession(game, binding) || box !== cur) return;
      suspendedBag = null;
      renderCurrentStage();
    }
  }
  function serialize(game) {
    if (G !== game || !isCurrentRewardRun()) return null;
    return serializeChestReward(game, queue, idx, cur, saveContext, { screen:rewardScreen });
  }
  function restore(game, saved, done, opts = {}) {
    const value = restoreChestReward(game, saved);
    if (!value) return false;
    clearNoticeContext();
    searchSeq++;
    G = game; parked = false; queue = value.queue; idx = value.index; cur = value.current;
    overviewMode = !(cur.source || cur.title);
    rewardScreen = value.screen === 'overview' ? 'overview' : 'cards';
    beforeMapReturn = opts.beforeMapReturn || null;
    beforeComplete = opts.beforeComplete || null;
    saveContext = value.context; onDone = done; G.state = 'modal';
    saveBinding = bindSave(game);
    rewardViewVersion++;
    const binding = saveBinding, box = cur;
    closeRewardZoom();
    if (!ownsRewardSession(game, binding) || box !== cur) return true;
    if (overviewMode) retainPartialReward(() => collectCoinsOnce(cur));
    if (!ownsRewardSession(game, binding) || box !== cur) return true;
    if (overviewMode && rewardScreen === 'overview') {
      const pending = nextPendingBoxIndex();
      if (pending >= 0) { presentRewardBox(pending); return true; }
      rewardScreen = 'cards';
    }
    if (cur.rewardStage === 'opening' || cur.rewardStage === 'chest') cur.rewardStage = 'cards';
    persistRewardOnPage(() => render()); return true;
  }
  const cancelOnModeChange = event => { if (event.detail !== 'chest') { searchSeq++; } };
  if (typeof document !== 'undefined') document.addEventListener('sdt-overlay-mode', cancelOnModeChange);
  if (import.meta.hot) import.meta.hot.dispose(() => {

    if (typeof document !== 'undefined') document.removeEventListener('sdt-overlay-mode', cancelOnModeChange);
  });
  export const Chests = sdtDefine('Chests', { rollDrops, dropText, open, rollContents, configureFrameArt, isOpen: () => isCurrentRewardRun() && !!(cur || queue.length), suspend, resume, serialize, restore });

export { SDT };
