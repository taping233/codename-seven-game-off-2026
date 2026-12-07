import { explorationSearchHTML, explorationFindHTML } from '../ui/exploration-loot-view.js';
/* ============================================================
 * game.run.scenes.js —— 局内场景壳、节点词汇与拾取/开箱页（架构批次 4）
 *
 * 由 game.run.js 拆出。层位最底（L0）：只依赖会话/数据/UI 模块，
 * 不依赖 altar / flow；ALTAR 与 FLOW 反向依赖本文件。
 * 内容：场景预加载与整页壳（nodeShell/nodeOpt）、
 *       行军转场、即时节点落定、拾取页、战斗/搜刮点格、事件发牌、火堆复原页。
 * 商店控制器也在此装配（openShop 唯一实例，供 ALTAR/FLOW 复用）。
 * ============================================================ */
import { esc, escAttr } from '../core/shared.js';
import { planPocketRestore, summarizePocketCounts } from '../hub/used-pocket-quantity.js';
import { playOutcomeFeedback } from '../ui/outcome-feedback.js';
import { createRoomCheckpoint } from '../ui/room-actions.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { createCardInstance } from '../cards/card-instance.js';
import { MAP, bagCap, game, newUid, pick, saveGame, scaledEnemy, usedSlots } from './game.session.js';
import { _set_cardPageOpen, cardHTML } from '../hub/game.cardslib.js';
import { IMMEDIATE_SCENES, NODE_BG, PICKUP_BG, PRELOAD_SCENES, SCENES, WINTER_BATTLE_LAYERS } from './game.run.data.js';
import { Random } from '../core/random.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { hashSeed } from '../core/random-core.js';
import { createShopController } from './game.run.shop.js';
import { captureBattleContext, ensureBattleReady, startBattle } from '../battle/battle-loader.js';
import { setBagReturnHook } from '../hub/bag-return-hook.js';
import { bagSlots } from '../hub/game.bag.bridge.js';
import { nodeActionBinding, nodeContentEndedAt } from './node-reward-state.js';
import { claimNodeRestore, finishNodeRestore, nodeRestoreAt } from './node-restore-state.js';
import { selectEncounterSpec } from './encounter-selector.js';
import { turboMs } from '../core/turbo.js';
import { reduceMotion } from '../core/motion.js';
import { createPageSurfaceLifetime } from '../ui/page-surface-lifetime.js';
import { prepareTransition } from '../ui/transition-preparation.js';
import { blackFadeIn, revealTransition } from '../ui/transition-handoff.js';
import { disposeEventChoiceSelection, wireEventChoiceSelection } from '../ui/event-choice-selection.js';
import { invokeUiAction } from '../ui/action-dispatch.js';
import { syncViewChildren } from '../ui/view-children-sync.js';
import { eventSceneHTML } from '../ui/node-scene-view.js';
import { translateGameText, uiText } from '../ui/game-language.js';
import { displayCardName, localizedCardDescription } from '../cards/card-language.js';
import '../../css/entry-events.css';
import '../../css/expedition-transitions.css';
/* ESM 垫片：window.SDT 命名空间的模块内引用（由 main.js 的加载顺序保证已存在） */
const SDT = window.SDT;
const UI = window.SDT.UI;

// ---------- 商店（全流程唯一实例：ALTAR 的层间门与 FLOW 的商店格都通过 import 复用） ----------
export const { openShop } = createShopController({
  UI,
  SDT,
  game,
  bagCap,
  cardHTML,
  newUid,
  saveGame,
  setCardPageOpen: _set_cardPageOpen,
  usedSlots,
});

export function cancelLegacyChainMove(reason = '即时事件不再自动跳转') {
  const steps = Math.max(0, Number(game.chainMove) || 0);
  if (!steps) return false;
  game.chainMove = 0;
  UI.log(`[[icon:map]] ${reason}（原计划前进 ${steps} 格）`, 'sys');
  return true;
}

// ---------- 落脚结算 ----------
// ---------- 场景演出（v0.10：不同格子进入不同场景，少量对话后开启内容） ----------
let scenePreload = null;
function preloadScene(name) {
  if (!name || (scenePreload && scenePreload.name === name)) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = name;
  scenePreload = { name, img };
  if (img.decode) img.decode().catch(() => {});
}
export function preloadCellScene(layer, idx) {
  if (!layer?.logical) return;
  const cell = layer.logical[idx];
  const cellType = cell && cell.def && cell.def.type;
  const door = (layer.doors || []).some(d => d.at === idx);
  const altar = (layer.altarEntrances || []).some(a => a.at === idx);
  const immediate = IMMEDIATE_SCENES.has(cellType);
  const type = immediate ? cellType : door ? 'door' : altar ? 'altar' : cellType;
  if (['battle', 'boss', 'bossGeneral', 'bossOrc', 'bossElement'].includes(type)) {
    preloadSceneList(WINTER_BATTLE_LAYERS);
  } else {
    preloadScene(PRELOAD_SCENES[type]);
  }
}
// 兼容旧调用：只预载最常见的即时节点，不再一次吞入全部事件背景。
// 其他房间由 preloadCellScene 在路线确认时按目标格预取。
const _preloaded = new Set();
function preloadSceneList(urls) {
  urls.forEach(url => {
    if (!url || _preloaded.has(url)) return;
    _preloaded.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (img.decode) img.decode().catch(() => {});
  });
}
export function preloadAllNodeShellBgs() {
  preloadSceneList(Array.from(IMMEDIATE_SCENES, key => PRELOAD_SCENES[key]).filter(Boolean));
}
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
  const root = UI.el?.ovBody?.querySelector('.event-scene[data-event-choice-count]');
  if (!root?.querySelector('.evt-opt.is-selected')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  /** @type {HTMLElement & {_clearEventChoice?: () => void}} */ (root)._clearEventChoice?.();
}, true);
// 节点共享场景／叙事与决策两区；只有事件启用原有选择确认机制。
// o = { tone: 场景分色(sc-*), icon, title, sub, body, foot, asset: 背景图 asset-key（缺省按 tone 映射） }
const nodeShellPages = new WeakMap();
export function nodeShell(o) {
  const bg = o.asset || NODE_BG[o.tone] || '';
  const html = eventSceneHTML({ ...o, asset: bg, region: game.layerData?.[game.layerIdx]?.name, layer: game.layerIdx });
  const body = UI.el?.ovBody, overlay = UI.el?.overlay;
  let root = body?.firstElementChild;
  const previous = root && nodeShellPages.get(root);
  const key = JSON.stringify([game.seed, game.mapSeed, game.turn, game.layerIdx, game.trackPos, o.tone, bg, o.title]);
  const retained = previous && previous.key === key && previous.run === game.discoveredPairs
    && previous.map === game.layerData && previous.page.matches() && UI._lastMode === 'page'
    && root.isConnected && root.matches('.event-scene') && overlay && !overlay.hidden && !overlay.inert
    && !overlay.classList.contains('closing') && !overlay.dataset.uiClosing;
  // A result or retry updates this business page without replacing its scene,
  // background readiness or source owner. Real navigation keeps the full entry path.
  disposeEventChoiceSelection(root);
  if (retained) {
    const template = body.ownerDocument.createElement('template');
    template.innerHTML = SDT.Icons?.rich?.(html) || html;
    const next = template.content.firstElementChild;
    for (const name of ['data-event-choice-count', 'data-music-scene']) {
      if (next.hasAttribute(name)) root.setAttribute(name, next.getAttribute(name));
      else root.removeAttribute(name);
    }
    syncViewChildren(root, next);
  } else {
    UI.showOverlay('', html, 'page');
    root = UI.el?.ovBody?.firstElementChild;
  }
  if (root) nodeShellPages.set(root, { key, run:game.discoveredPairs, map:game.layerData, page:captureOverlayPage(UI) });
  // 事件体系页（事件/入城/火堆/物资点）：左上退出键（IS7 事件整页语言，样式复用地图
  // #topBtns 按钮族）——事件未消耗可原节点重进；入城退出保留剩余卡，领完才解锁移动。
  // 金币/攻击由 #resHud 经 CSS 提层常驻，不经页面重画。
  if (o.confirmChoices || o.tone === 'event') {
    const choiceKey = `${game.mapSeed}|${game.turn}|${game.layerIdx},${game.trackPos}|${o.title}|${bg}|${o.sub || ''}`;
    if (root) wireEventChoiceSelection(root, choiceKey, game.discoveredPairs || game.layerData || game,
      option => invokeUiAction(UI, option));
  }
  if (['event', 'entry', 'fire', 'pickup'].includes(o.tone)) {
    UI.act('eventExit', () => {
      if (game.state !== 'modal') return;
      const page = /** @type {HTMLElement} */ (UI.el?.ovBody?.querySelector('.event-scene'));
      if (!page) return;
      if (page.dataset.eventChoiceBusy === 'true') return;
      /** @type {HTMLElement & {_clearEventChoice?: () => void}} */ (page)._clearEventChoice?.();
      return finishInstant();
    });
  }
}
// 杀戮尖塔式选项条：主标题 + 后果说明（复用事件页 .evt-opt 样式）
export function nodeOpt(act, label, detail, tone = '', extra = '') {
  return `<button class="evt-opt ${tone}" data-act="${act}" ${extra}><b>${translateGameText(label)}</b>${detail ? `<span>${translateGameText(detail)}</span>` : ''}</button>`;
}

export function consumeCell(layerIdx = game.layerIdx, trackPos = game.trackPos) {
  game.visited = game.visited || {};
  game.visited[`${layerIdx},${trackPos}`] = 1;
}

export function consumeCurrentCell() { consumeCell(); }

// 局内交接保留同一黑幕，直到目标页接管或确认当前场景可以揭开。
let transitionRequest = 0;
/**
 * @param {object} options
 * @param {string} options.title 无障碍场景名称。
 * @param {string} [options.art] 兼容旧调用。
 * @param {number} [options.duration] 兼容旧调用；就绪后直接揭幕。
 * @param {string} [options.tone]
 * @param {string} [options.asset] 兼容既有场景资源键。
 * @param {string} [options.eyebrow] 既有基地抵达表现使用。
 * @param {string} [options.detail] 标准过场保留为无障碍说明。
 * @param {string} [options.presentation] 既有切幕运动/基地抵达兼容选项。
 * @param {string} [options.scene] 既有切幕选图。
 * @param {boolean} [options.holdVisual]
 * @param {boolean} [options.resumeVisual]
 * @param {Function} [options.prepare]
 */
export function showRunTransition({ tone = 'battle', title, detail = '', presentation = 'node-cut', holdVisual = false, resumeVisual = false, prepare }) {
  // 结束时必须恢复状态：战斗/节点流程下游会自行改状态，但「继续对局」路径
  // 过渡后无人收拾，曾导致 game.state 卡死在 modal、侧栏按钮永久禁用
  const prevState = game.state;
  const currentContext = captureBattleContext(game);
  const request = ++transitionRequest;
  let lifetime = null, cancelTransition = null;
  const isCurrent = () => currentContext() && request === transitionRequest && (!holdVisual || !lifetime || lifetime.current());
  let heldSurface = null;
  let preparation;
  game.state = 'modal';
  const transition = new Promise(resolve => {
    let done = false;
    let timer = null;
    let surface = null;
    cancelTransition = () => { if (done) return; done = true; clearTimeout(timer); resolve(false); };
    const finish = (skip = false) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      if (!isCurrent()) { lifetime?.dispose(); resolve(false); return; }
      // 过场只拥有自己挂载的画面；迟到回调不能关掉已打开的背包或新页面。
      if (surface && (!surface.isConnected || !UI.el.ovBody.contains(surface) || (lifetime && !lifetime.current()))) { lifetime?.dispose(); resolve(false); return; }
      const complete = () => {
        if (!isCurrent() || !surface?.isConnected || !UI.el.ovBody.contains(surface)) { resolve(false); return; }
        if (!holdVisual) { lifetime?.dispose(); UI.hideOverlay({ immediate:true }); }
        // 战斗 modal 态不能被过场降级为 idle。
        game.state = (prevState === 'modal' && !game.battleActive) ? 'idle' : prevState;
        resolve(true);
      };
      if (!holdVisual && !skip) revealTransition(surface, {
        signal:lifetime?.signal, isCurrent, painted:true,
        ready:async () => !(await preparation).cancelled,
      }).then(revealed => revealed ? complete() : resolve(false), () => resolve(false));
      else complete();
    };
    UI.showOverlay('', `<div class="scene flow-transition city-run-transition black-transition black-transition-covered${holdVisual && !resumeVisual ? ' resume-hold' : ''} sc-${escAttr(tone)}"
      data-presentation="${presentation==='base-arrival' ? 'base-arrival' : 'city-cut'}" data-act="flowContinue" role="group"
      aria-label="${escAttr(uiText(`${title || '进入区域'}。${detail}。点击跳过`,
        `${translateGameText(title || '进入区域')}. ${translateGameText(detail)}. Click to skip.`))}"></div>`, 'scene');
    UI.act('flowContinue', () => finish(true));
    surface = UI.el.ovBody?.querySelector('.flow-transition');
    heldSurface = surface;
    if (resumeVisual && surface) surface.dataset.handoffProfile = 'resume';
    timer = setTimeout(finish, reduceMotion() || resumeVisual ? 0 : blackFadeIn);
    UI.refresh(game);
  });
  if (heldSurface && UI.el.overlay) lifetime = createPageSurfaceLifetime(heldSurface, {
    overlay: UI.el.overlay, onInvalidate: () => cancelTransition?.(),
  });
  preparation = prepareTransition(prepare, { signal: lifetime?.signal, isCurrent });
  // resolve 与消费者的 then/await 之间仍可能启动新过场；保留该次只读核验。
  const ownsSurface = () => request === transitionRequest && heldSurface?.isConnected
    && UI.el.ovBody.contains(heldSurface);
  const release = async ({ immediate = false } = {}) => {
    if (!holdVisual || !ownsSurface()) return;
    if (!immediate) await revealTransition(heldSurface, { isCurrent:ownsSurface, signal:lifetime?.signal, painted:true });
    // 恢复战斗/奖励/选角可能已经换页，只收起本次续局自己的过场。
    if (ownsSurface()) UI.hideOverlay({ immediate: true });
  };
  return Object.assign(transition, { isCurrent, release, preparation });
}

/**
 * @param {(() => unknown) | null} [onFailure] 当前过场仍有效且尚未开战时恢复入口。
 * @param {{prepare:(render:()=>unknown)=>unknown, commit:(render:()=>unknown)=>unknown} | null} [handoff]
 */
export function enterNode(kind, done, onFailure = null, handoff = null) {
  const transitions = {
    battle: { tone: 'battle', asset: 'scene-battle-bg', eyebrow: 'WINTER EXPEDITION', title: '旅途继续', detail: '冬日远征 · 旅途继续', presentation: 'city-cut', scene: 'battle' },
    boss: { tone: 'battle', asset: 'scene-battle-bg', eyebrow: 'WINTER EXPEDITION', title: '旅途继续', detail: '冬日远征 · 旅途继续', presentation: 'city-cut', scene: 'boss' },
    door: { tone: 'door', asset: 'scene-door-bg', eyebrow: 'GATE SIGNAL', title: '抵达大门', detail: '环层通路正在响应' },
    altar: { tone: 'altar', asset: 'scene-altar-bg', eyebrow: 'CONTAMINATION DETECTED', title: '污染核心', detail: '高危生命信号逼近' },
    emergencyExit: { tone: 'exit', asset: 'scene-extract-bg', eyebrow: 'EXTRACTION POINT', title: '紧急撤离点', detail: '撤离信标已经接通' },
    shop: { tone: 'shop', asset: 'scene-shop-bg', eyebrow: 'CARAVAN SIGNAL', title: '拾荒商队', detail: '交易频道已经开放' },
    event: { tone: 'event', asset: 'scene-event-custom-a', eyebrow: 'UNKNOWN ENCOUNTER', title: '偶遇见闻', detail: '风雪中的故事正在展开' },
  };
  const spec = transitions[kind] || { title: '进入节点' };
  const combat = kind === 'battle' || kind === 'boss';
  let transition;
  const startTransition = () => {
    transition = showRunTransition({ ...spec, holdVisual:true, prepare:combat ? ensureBattleReady : undefined });
    return true;
  };
  const started = handoff ? handoff.prepare(startTransition) : startTransition();
  if (started === false) return Promise.resolve(false);
  const recoverEntry = () => {
    if (!handoff && onFailure && transition.isCurrent() && !game.battleActive && !nodeContentEndedAt(game)) return onFailure();
  };
  return transition.then(async current => {
    if (!current || !transition.isCurrent()) return false;
    if (combat) {
      // Keep the mounted curtain/input state while module preparation completes.
      game.state = 'modal';
      const prepared = await transition.preparation;
      if (prepared.cancelled || !transition.isCurrent()) return false;
      // A failed speculative import is not readiness: startBattle retains its
      // retry, diagnostic and failure state handling beneath the held curtain.
    }
    let result;
    try { result = handoff ? handoff.commit(() => done()) : await done(); }
    catch (error) {
      if (handoff) throw error;
      try { await recoverEntry(); }
      finally { await transition.release({ immediate: true }); }
      throw error;
    }
    // Destination pages replace the held scene directly; only this curtain is
    // released. Successful combat hands its presentation to the battle owner.
    if (!handoff && (!combat || result === false)) {
      try { if (result === false) await recoverEntry(); }
      finally { await transition.release({ immediate: true }); }
    }
    return result;
  });
}

// Closing presentation does not decide the caller's game state.
function closeNodePage(isCurrent, commit) {
  if (!isCurrent()) return false;
  UI.refresh(game);
  if (!isCurrent()) return false;
  return commit(() => {
    setBagReturnHook(null);
    if (UI.el.overlay && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing')) UI.hideOverlay();
    return !UI.el.overlay || UI.el.overlay.hidden || UI.el.overlay.classList.contains('closing');
  });
}

// One checkpoint owns a node's return, including empty map nodes without a page.
let mapReturn = null;
function finishNodeReturn(saved, handoff = null) {
  const presentMap = (isCurrent, commit) => {
    if (!isCurrent()) return false;
    game.state = 'idle';
    try {
      const result = closeNodePage(isCurrent, commit);
      if (result === false && isCurrent()) game.state = 'modal';
      return result;
    } catch (error) {
      if (isCurrent()) game.state = 'modal';
      throw error;
    }
  };
  if (handoff?.saved) {
    if (game.battleActive || game.terminalPending || game.extractionPending || ['title', 'done', 'boot'].includes(game.state)) return false;
    return presentMap(handoff.isCurrent, handoff.commit);
  }
  if (mapReturn?.isCurrent()) return mapReturn.run();
  const context = captureBattleContext(game);
  if (!context() || game.battleActive || ['title', 'done', 'boot'].includes(game.state)) return Promise.resolve(false);
  if (game.chainMove) cancelLegacyChainMove();
  game.state = 'modal';
  const checkpoint = createRoomCheckpoint({
    UI, save:saveGame, initialSaved:saved, pageRequired:false,
    isCurrent:() => context() && !game.battleActive && !game.terminalPending && !game.extractionPending,
    renderRetry:({ saved, run, isCurrent }) => {
      game.state = 'modal';
      nodeShell({ tone:'safe', icon:'[[icon:map]]', title:'返回地图',
        sub:saved ? uiText('进度已保存，继续返回地图。', 'Progress saved. Continue back to the map.')
          : uiText('本次操作已保留，保存后返回地图。', 'The action is recorded. Save before returning to the map.'),
        body:nodeOpt('nodeReturnRetry', saved ? uiText('继续返回地图', 'Continue to Map') : uiText('重试保存并返回地图', 'Retry Save and Return to Map'), '', 'ok', 'data-cancel="default"') });
      setBagReturnHook(null);
      for (const name of ['nodeReturnRetry', 'eventExit']) UI.act(name, () => isCurrent() ? run() : false);
    },
    complete:presentMap,
  });
  mapReturn = checkpoint;
  return checkpoint.run().then(result => {
    if (result && mapReturn === checkpoint) mapReturn = null;
    return result;
  });
}

// A saved parent checkpoint lends its explicit presentation boundary without saving again.
export function finishInstant(_completed, handoff = null) { return finishNodeReturn(false, handoff); }
export function finishSavedInstant(_completed, handoff = null) { return finishNodeReturn(true, handoff); }

// 拾取页：杀戮尖塔式右栏——拾获叙事 + 大字收益 + 继续按钮
// 搜索物资（2026-09-09 老板 #3）：收获不再直接蹦出来——先演一段搜索（提灯扫过 + 进度条填充），
// 约 0.95s 后揭晓收获大字与「继续」按钮，给拾取一个过程感
const PICKUP_SEARCH_MS = 950;
// claim 只执行一次；complete 在检查点保存后继续目的页，并可用 retry 恢复本次领取。
export function openPickupPage(kind, gain, actions, skipSearch = false, transaction = null) {
  const f = SCENES[kind];
  const txn = transaction || { action:null, finished:false, continued:false, page:0,
    saved:false, saving:null, current:captureBattleContext(game) };
  if (txn.finished || !txn.current() || nodeContentEndedAt(game)) return false;
  const page = ++txn.page;
  game.state = 'modal';
  const sourceCurrent = () => txn.current() && txn.page === page && !txn.finished && !nodeContentEndedAt(game);
  const retry = () => sourceCurrent() ? openPickupPage(kind, gain, actions, true, txn) : false;
  const retryBody = saved => explorationFindHTML({ gain, retry:true, saved, returning:txn.action !== 'claim' });
  nodeShell({ tone: 'pickup', asset: PICKUP_BG[kind], icon: f.icon, title: f.title,
    sub: pick(f.lines),
    body: txn.action ? retryBody(txn.saved) : explorationSearchHTML() });
  setBagReturnHook(commit => sourceCurrent() && !checkpoint.busy ? commit(() => openPickupPage(kind, gain, actions, true, txn)) : false);
  const mountedPage = captureOverlayPage(UI);
  const active = () => sourceCurrent() && game.state === 'modal' && mountedPage.matches()
    && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing');
  const checkpoint = createRoomCheckpoint({
    UI, isCurrent:sourceCurrent,
    save:() => {
      // Backpack/entry recovery adopts only the actual save result; it never
      // restarts a former page's completion callback or grants the pickup again.
      if (txn.saved) return true;
      if (!txn.saving) {
        const saving = saveRunCheckpoint(saveGame).then(saved => {
          txn.saved = saved;
          return saved;
        }).finally(() => { if (txn.saving === saving) txn.saving = null; });
        txn.saving = saving;
      }
      return txn.saving;
    },
    renderRetry:({ saved, run, isCurrent }) => {
      game.state = 'modal';
      nodeShell({ tone:'pickup', asset:PICKUP_BG[kind], icon:f.icon, title:f.title,
        sub:pick(f.lines), body:retryBody(saved) });
      setBagReturnHook(commit => sourceCurrent() && !checkpoint.busy ? commit(() => openPickupPage(kind, gain, actions, true, txn)) : false);
      for (const name of ['pickupRetry', 'eventExit']) UI.act(name, () => isCurrent() ? run() : false);
    },
    complete:async (isCurrent, commit, prepare) => {
      let presented = false;
      const present = render => {
        const result = commit(render);
        if (result !== false) presented = true;
        return result;
      };
      if (txn.action === 'claim' && !txn.continued) {
        const result = await actions.complete?.(retry, { commit:present, prepare, isCurrent, saved:true });
        if (result === false) return false;
        if (!isCurrent()) return false;
        txn.continued = true;
      }
      if (!isCurrent()) return false;
      if (!presented && finishSavedInstant(undefined, { commit:present, isCurrent, saved:true }) === false) return false;
      txn.finished = true;
      return true;
    },
  });
  const settle = action => {
    if (!active() || txn.action) return false;
    txn.action = action;
    if (game.chainMove) cancelLegacyChainMove();
    if (action === 'claim') actions.claim();
    return checkpoint.run();
  };
  // Before claiming, exiting keeps this node's reward available. Once settlement
  // starts, every exit/return goes through the same save/continue checkpoint.
  UI.act('eventExit', () => txn.action ? checkpoint.run() : settle('leave'));
  if (txn.action) {
    UI.act('pickupRetry', () => checkpoint.run());
    return true;
  }
  if (!skipSearch) SDT.Sound.sfx('searchStart');
  const main = UI.el.ovBody.querySelector('.node-main');
  const reveal = () => {
    if (!active() || txn.action || !main?.isConnected) return;
    main.innerHTML = explorationFindHTML({ gain });
    if (!skipSearch) SDT.Sound.sfx('searchReveal');
    const go = /** @type {HTMLElement} */ (main.querySelector('[data-act="pickupGo"]'));
    if (go) go.focus({ preventScroll: true });
    UI.act('pickupGo', () => settle('claim'));
  };
  if (skipSearch) { reveal(); return true; }
  setTimeout(reveal, turboMs(PICKUP_SEARCH_MS));
  return true;
}

// ---------- 遭遇组建（设计者 2026-09-02 定版：按环层抽怪，1-3 只，越内层越强） ----------
export function buildEncounter(layerIdx) {
  const enc = MAP.encounters[layerIdx] || MAP.encounters[0];
  let pool, size;
  const selected=selectEncounterSpec(enc,MAP.monsters,()=>Random.random('enemy', 'enemy'));
  if(selected.ok === false) throw new Error(`遭遇配置无效：${selected.code}`);
  const spec=selected.value;
  let strategy=spec.strategy, risk=spec.risk;
  // 2026-09-10 玩法定版：每层每种敌人有固定数量区间（一律落在 1~3 只，如 2-3 只），
  // 区间内每个数量等概率生成（MAP.rollCount）；二层起以当层精英替换一个位置，总数不变。
  pool=spec.enemyIds; size=spec.size;
  const n=spec.kind==='group'?2:(MAP.rollCount ? MAP.rollCount(size, () => Random.random('enemy', 'enemy')) : size[0] + Math.floor(Random.random('enemy', 'enemy') * (size[1] - size[0] + 1)));
  /** @type {(ReturnType<typeof scaledEnemy>[]) & {risk?:string, strategy?:string, encounterId?:string, encounterKind?:string, rewardKind?:string, fallbackReason?:string}} */
  const list = [];
  // 只对新局第三层普通遭遇轮换；独立种子盐不推进地图、掉落或遭遇随机流。
  // 人数沿原掷数；替代只取该层人数区间允许的普通敌人，精英与旧档完全沿原路径。
  const cells = game.layerData?.[layerIdx]?.logical || [];
  const ordinal = cells.map((cell, index) => ({ cell, index })).filter(item => item.cell.def?.type === 'battle')
    .findIndex(item => item.index === game.trackPos);
  const alternatives = game.encounterRotationVersion === 1 && layerIdx === 2 && spec.kind === 'entry' && ordinal >= 0
    ? (enc.entries || []).filter(entry => entry.size?.[0] <= n && entry.size?.[1] >= n &&
      MAP.monsters[entry.id] && !MAP.monsters[entry.id].elite) : [];
  const rotation = alternatives.length > 1 ? hashSeed(`${game.mapSeed ?? game.seed}:third-layer-encounters:v1`) + ordinal : null;
  for (let i = 0; i < n; i++) {
    const originalId=spec.kind==='group'?pool[i]:pool[Math.floor(Random.random('enemy', 'enemy') * pool.length)];
    const id=rotation === null ? originalId : alternatives[(rotation + i) % alternatives.length].id;
    const tpl = MAP.monsters[id];
    list.push(scaledEnemy({ ...tpl }));
  }
  if (enc.guaranteedElite?.length) {
    const id = enc.guaranteedElite[Math.floor(Random.random('enemy', 'enemy') * enc.guaranteedElite.length)];
    list[0] = scaledEnemy({ ...MAP.monsters[id] });
  }
  // 元数据不参与战斗结算，仅用于战前预告和战斗内提示；旧敌人对象仍保持原字段。
  list.risk = risk;
  list.strategy = strategy;
  list.encounterId=rotation === null ? spec.encounterId : `rotation:${list.map(enemy => enemy.id).join('+')}`;
  list.encounterKind=spec.kind; list.rewardKind=spec.rewardKind; list.fallbackReason=spec.fallbackReason;
  return list;
}


export function openBlankSafePage() {
  game.state = 'modal';
  nodeShell({
    tone: 'safe', icon: '[[icon:check]]', title: uiText('安全地带', 'Safe Area'),
    sub: uiText('风雪暂歇，前方仍有路可走。', 'The snow lets up. The road continues ahead.'),
    body: `<div class="blank-safe-gain">
      <p class="gain-big">${uiText('无事发生', 'Nothing Happened')}</p>
      <p class="ov-note">${uiText('没有埋伏或拾获，可整理背包后继续前行。', 'No ambush or supplies here. Organize your backpack before moving on.')}</p>
    </div>`,
    foot: `<button class="ov-btn ok fire-done-btn" data-act="blankSafeDone" data-cancel="default"><svg class="svg-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h13M12 5.5 18.5 12 12 18.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg> 继续探索</button>`,
  });
  UI.act('blankSafeDone', () => finishInstant());
}

// 战斗格 → 遭遇战（encounter 已在场景前组建好传入，保证场景与战斗一致）
export async function openBattleCell(def, encounter) {
  const current = captureBattleContext(game);
  const source = captureOverlayPage(UI);
  const canRecover = () => game.state === 'idle' && current() && source.current() && !game.battleActive && !nodeContentEndedAt(game);
  game.state = 'modal';
  let list = encounter;
  const result = await startBattle(game, () => {
    list ||= buildEncounter(game.layerIdx);
    return { foes:list, options:{ isBoss:false, layer:game.layerIdx, name:list[0].name,
      risk:list.risk, strategy:list.strategy, encounterId:list.encounterId, encounterKind:list.encounterKind,
      rewardKind:list.rewardKind, fallbackReason:list.fallbackReason } };
  });
  if (result !== false || !canRecover()) return result;

  game.state = 'modal';
  nodeShell({ tone:'safe', icon:'[[icon:cross]]', showExit:false,
    title:uiText('战斗未能加载', 'Battle Could Not Load'),
    sub:uiText('可以重试当前遭遇。若仍加载失败，先返回地图，再刷新并继续存档。',
      'Retry this encounter. If it still fails, return to the map, then reload and continue your saved run.'),
    body:nodeOpt('battleEntryRetry', uiText('重试战斗', 'Retry Battle'), '', 'ok'),
    foot:`<button class="ov-btn" type="button" data-act="battleEntryBack" data-cancel="default">${uiText('返回地图', 'Back to Map')}</button>`,
  });
  const page = captureOverlayPage(UI);
  const canChoose = () => page.current() && current() && game.state === 'modal' && !game.battleActive && !nodeContentEndedAt(game);
  UI.act('battleEntryRetry', () => canChoose() ? enterNode('battle', () => openBattleCell(def, list)) : false);
  UI.act('battleEntryBack', () => canChoose() ? finishInstant() : false);
  return false;
}

// 搜刮点 / 事件卡搜刮容器：处理完回待机并存档（场景演出后由本函数自行收尾）
export function openChestsOnCell(chests, text, opts) {
  if (nodeContentEndedAt(game)) return false;
  UI.log(`[[icon:archive]] ${text || '回收了' + SDT.Chests.dropText(chests)}`, 'loot');
  SDT.Chests.open(game, chests, () => {
    game.state = 'idle';
    UI.refresh(game);
  }, { ...opts, onCell:true, beforeComplete:() => { if (opts?.consumeNode) consumeCurrentCell(); } });
}

export function resumeChestsOnCell(saved) {
  if (nodeContentEndedAt(game)) return false;
  return SDT.Chests.restore(game, saved, () => {
    game.state = 'idle'; UI.refresh(game);
  }, { beforeComplete:() => { if (saved.context.consumeNode) consumeCurrentCell(); } });
}

// 固定奖励复用搜刮点的逐张领取与存档恢复；同地点可整理后继续，前往下一节点后结束。
export function openFixedRewardsOnCell(cards, source, { consumeNode = false, heroRoadBattles, pearlResourceId } = {}) {
  if (nodeContentEndedAt(game)) return false;
  const saved = { version:1, seed:game.seed, layerIdx:game.layerIdx, trackPos:game.trackPos,
    queue:[{ kind:'small' }], index:1, context:{ onCell:true, consumeNode,
      ...(heroRoadBattles ? { heroRoadBattles } : {}), ...(pearlResourceId ? { pearlResourceId } : {}) },
    current:{ kind:'small', cards:cards.filter(Boolean), coins:0, coinsReceived:false,
      taken:[], lost:[], source, title:'领取奖励' } };
  setBagReturnHook(null);
  const opened = resumeChestsOnCell(saved);
  if (opened && typeof game.persistSave !== 'function') saveRunCheckpoint(saveGame);
  return opened;
}

// 即时效果（经场景演出后结算）；after = 效果完成后的续流回调
// 拾取类在场景里用大字标明结算（v0.22：明确告诉玩家发生了什么）
// opts.silent：跳过获得演出（搜刮点/基地等调用方自带卡牌展示界面，2026-09-13）
export function grantEventCard(tpl, opts = {}) {
  if (!tpl) return false;
  const pearlResource = tpl.id === 'tt2-pearlbox' && opts.pearlResourceId
    ? SDT.Cards.all().find(card => card.id === opts.pearlResourceId && card.type === '资源') : null;
  if (tpl.id === 'tt2-pearlbox' && opts.pearlResourceId && !pearlResource) return false;
  const feedback = action => {
    try { action(); } catch (error) { console.warn('[reward] 获得反馈未完成', error); }
  };
  const canReceive = game.canReceiveCard
    ? game.canReceiveCard(tpl)
    : (game.ownedCards.some(o => o.card.name === tpl.name) || game.canAcceptCard(tpl));
  if (!canReceive) {
    // 2026-09-09 老板 #12：收不下要当场给提示（音效+日志，口径同 addItem），不能只默默掉在原地
    feedback(() => SDT.Sound.sfx('deny'));
    feedback(() => UI.log(`[[icon:bag]] 背包放不下（${game.bagCapacityText?.() || `${usedSlots()}/${bagCap()} 格`}${tpl.type !== '资源' ? '；新普通牌需通用空格，同名未满仍可叠放' : ''}），【${esc(tpl.name)}】未领取，请整理背包后重试`, 'warn'));
    return false;
  }
  const entry = createCardInstance(tpl, newUid());
  const storedResource = pearlResource ? { ...createCardInstance(pearlResource, newUid()), stored:1 } : null;
  game.ownedCards.push(opts.heroRoadBattles > 0 ? { ...entry, heroRoadBattles:opts.heroRoadBattles } : entry);
  if (storedResource) game.ownedCards.push(storedResource);
  if (storedResource) feedback(() => UI.log(`[[icon:pearl-box]] 珍珠盒内含【${esc(pearlResource.name)}】`, 'loot'));
  if (opts.heroRoadBattles > 0) feedback(() => UI.log(`[[icon:lock]] 【${esc(tpl.name)}】再赢 ${opts.heroRoadBattles} 场战斗后解锁`, 'sys'));
  feedback(() => UI.log(`[[icon:archive]] 获得卡牌【<b>${esc(tpl.name)}</b>】`, 'loot'));
  // 2026-09-13 老板：发卡要有奖励动画，不能静默进背包——统一走获得演出
  //（传说卡保留金色光柱 + legend 音效，普通卡中性演出；多张连发自动排队逐张播）
  // opts.reason：获得原因文字（2026-09-20 老板：火堆等发牌点要说明"为什么给这张牌"），可省略
  if (!opts.silent) feedback(() => UI.showCardReward(tpl, opts.reason));
  // 阿猫的礼物（2026-09-12 实装）：「发现或随机获取该牌时，回复1点能量并获取另1张随机卡牌」
  // 地图侧没有能量概念，只结算附赠卡；战斗内触发走 battle.core fireCatGift（含能量）
  if (tpl.id === 'tt2-apollo') {
    const pool = SDT.Cards.all().filter(c => SDT.Cards.isRandomObtainable(c) && c.id !== 'tt2-apollo');
    if (pool.length) {
      const got = pool[Math.floor(Random.random('loot', 'reward') * pool.length)];
      feedback(() => UI.log('[[icon:bolt]] <b>阿猫的礼物</b>：随机获取触发，附赠另 1 张随机卡牌', 'loot'));
      // 搜刮点可把已掷定附赠保留为独立待领卡；本体与附赠各自记领取状态。
      if (typeof opts.deferAcquiredCard === 'function') opts.deferAcquiredCard(got);
      else grantEventCard(got);   // 旧非搜刮点入口保留原行为；池内排除自身，无递归风险
    }
  }
  return true;
}
// ESM：循环导入下本模块体先于 game.session 执行，顶层读 game 会 TDZ，延迟到 boot 统一绑定
export const FIRE_RESTORABLE = (card) => card.type !== '道具' && card.type !== '装备';
// opts = { title, icon, tone, sub }：调用方传入当前来源的标题与说明。
// 祭坛和「破庙冥想」复原分支各用自身身份；不传 opts 时默认「营火休整」。
export function openPocketRestore(picks, done, opts = {}, transaction = null) {
  if (nodeContentEndedAt(game)) return false;
  const record = opts.restoreRecord;
  if (record && nodeRestoreAt(game) !== record) return false;
  const txn = transaction || { left: record?.left ?? picks, finished: false, current: captureBattleContext(game) };
  if (txn.finished || !txn.current()) return;
  game.state = 'modal';
  const isRestorable = opts.isRestorable || FIRE_RESTORABLE;
  const restorable = () => game.usedPocket.filter(p => isRestorable(p.card));
  const cell = `${game.layerIdx},${game.trackPos}`;
  const sourceCurrent = () => txn.current() && (!record || game.nodeRewards?.[cell] === record);
  let surface, pendingFocus = null, renderedRows = [];
  const rememberView = () => {
    if (UI.el?.ovBody?.firstElementChild !== surface || !surface?.querySelector('.pocket-restore-content')) return;
    const buttons = [...surface.querySelectorAll('button[data-act="restoreOne"]')];
    const focused = surface.contains(document.activeElement) ? document.activeElement : null;
    const index = buttons.indexOf(focused);
    txn.view = { focused:!!focused, focusNode:focused, entry:renderedRows[index]?.item,
      index, scrollTop:surface.querySelector('.pocket-restore-content').scrollTop };
  };
  const checkpoint = (kind, card = null) => {
    rememberView();
    if (kind === 'finish') opts.onFinish?.();
    const mapDone = kind === 'return' || !done || done === finishInstant;
    let continued = false;
    if (kind !== 'claim' && mapDone) {
      if (game.chainMove) cancelLegacyChainMove();
      game.state = 'idle';
    }
    const pending = createRoomCheckpoint({
      UI, save:saveGame, isCurrent:sourceCurrent,
      renderRetry:({ saved, isCurrent }) => {
        UI.showOverlay('', `<section class="battle-decision pocket-restore" data-decision-kind="pocket-restore">
          <header class="battle-decision-head"><h3>${opts.icon || '[[icon:fire]]'} ${opts.title || '营火休整'}</h3></header>
          <div class="battle-decision-content"><p class="ov-note" role="status">${saved
            ? '复原进度已保存，继续页面尚未完成。' : '本次复原结果已保留，保存尚未完成。'}</p></div>
          <footer class="battle-decision-actions"><button type="button" class="ov-btn ok" data-act="restoreRetry">${saved ? '继续' : '重试保存'}</button></footer>
        </section>`, 'discover');
        UI.act('restoreRetry', () => isCurrent() ? runCheckpoint() : false);
      },
      complete:async (isCurrent, commit, prepare) => {
        if (!isCurrent()) return false;
        let showCard = kind === 'claim';
        if (kind === 'claim') {
          if (commit(() => { render(); return true; }) === false) return false;
          txn.checkpoint = null;
        } else {
          let presented = false;
          const present = render => {
            const result = commit(render);
            if (result !== false) presented = true;
            return result;
          };
          const handoff = { commit:present, prepare, isCurrent, saved:true };
          const result = mapDone || continued ? true : await done(undefined, handoff);
          if (result === false) return false;
          if (!isCurrent()) return false;
          continued = true;
          if (!presented && closeNodePage(isCurrent, present) === false) return false;
          showCard = !!UI.el.overlay?.hidden || !!UI.el.overlay?.classList.contains('closing');
          txn.finished = true;
          txn.checkpoint = null;
        }
        if (card && showCard && sourceCurrent()) {
          const onMap = kind !== 'claim';
          const host = onMap ? document.getElementById('viewport') : UI.el?.ovBody;
          const page = captureOverlayPage(UI), { body, overlay, root } = page;
          try {
            playOutcomeFeedback(host,{kind:'restore',cards:[card],source:opts.title || '卡牌复原',
              extra:opts.feedbackExtra || '', surface:onMap ? host : null,blocking:!onMap,
              cardHTML:entry=>SDT.Cards.cardHTML(entry,'sm'),
              isCurrent:()=>sourceCurrent() && page.matches({ includeRoot:false }) &&
                (body?.firstElementChild === root || (onMap && overlay?.hidden && !body?.firstElementChild))});
          } catch (error) { console.warn('[restore] 复原演出未完成', error); }
        }
        return true;
      },
    });
    function runCheckpoint() {
      return pending.run().then(result => {
        const focus = pendingFocus;
        pendingFocus = null;
        if (result && focus) focus();
        return result;
      });
    }
    txn.checkpoint = pending;
    return runCheckpoint();
  };
  const render = () => {
    if (txn.finished || !sourceCurrent()) return;
    if (!txn.checkpoint) rememberView();
    const view = txn.view || { focused:false, scrollTop:0 };
    const left = record?.left ?? txn.left;
    const list = restorable();
    const rows = list.map(item => ({ item, card:item.card, count:item.count, name:item.card.name,
      id:item.card.id, variant:item.variantKey || item.card.variantKey || '' }));
    renderedRows = rows;
    const blockedSummary = summarizePocketCounts(game.usedPocket.filter(p => !isRestorable(p.card)));
    const blockedN = blockedSummary.value;
    const title = opts.title || '营火休整';
    const icon = opts.icon || '[[icon:fire]]';
    const cardsHTML = list.length
      ? list.map((p, index) => {
        const debit = planPocketRestore(p);
        const quantityReason = debit.ok === false ? (debit.reason === 'inexact-count-debit' ? '消耗区数量无法准确扣减' : '当前消耗区数量无法复原')
          : record && (p.count < 1 || !p.card.id) ? '当前消耗区状态或数量不满足复原条件' : '';
        const capacity = game.bagCapacityText?.() || uiText(`${usedSlots()}/${bagCap()} 格`, `${usedSlots()}/${bagCap()} slots`);
        const capacityReason = game.canReceiveCard(p.card) ? '' : uiText(`背包放不下：${capacity}`, `Backpack is full (${capacity})`);
        const reason = left <= 0 ? uiText('复原次数已用完', 'No restores left') : capacityReason || translateGameText(quantityReason);
        const name = displayCardName(p.card);
        const rules = localizedCardDescription(p.card.desc || '', p.card.id, p.card);
        const label = uiText(`${name}，消耗区剩余 ${p.count} 张，复原 1 张回背包${reason ? `，${reason}` : ''}`,
          `Restore one ${name} to the backpack (${p.count} in the Spent Pile)${reason ? `. ${reason}` : ''}`);
        return `
          <button type="button" class="bt-card fire-restore-card${reason ? ' off' : ''}" data-view-key="${escAttr(JSON.stringify([p.card.id || p.card.name, p.variantKey || p.card.variantKey || '', index]))}" data-act="restoreOne" data-cancel="false" data-i="${index}" data-name="${escAttr(p.card.name)}" ${reason ? 'disabled aria-disabled="true"' : ''}
            aria-label="${escAttr(label)}" aria-description="${escAttr(rules)}"
            title="${escAttr(reason || rules || name)}">
            <span class="pocket-restore-art" aria-hidden="true">${SDT.Cards.cardHTML(p.card, 'sm')}</span>
            <span class="pocket-restore-caption"><b>${esc(name)}</b><span>${esc(reason || uiText(`复原 1 张 · 剩余 ${p.count} 张`, `Restore 1 · ${p.count} Left`))}</span></span>
          </button>`;
      }).join('')
      : `<p class="ov-empty">${uiText(`（消耗区里没有可复原的卡牌${blockedN ? `——另有 ${blockedSummary.display} 张道具/装备不可在此复原` : ''}）`, 'There are no eligible cards to restore from the Spent Pile.')}</p>`;
    const html = `<section class="battle-decision pocket-restore" data-decision-kind="pocket-restore">
      <header class="battle-decision-head"><h3>${icon} ${translateGameText(title)}</h3><span>${uiText(`消耗区 · ${list.length} 种可复原卡牌`, `Spent Pile · ${list.length} eligible card types`)}</span></header>
      <div class="battle-decision-summary">
        <p class="ov-note" role="status" aria-live="polite" aria-atomic="true">${uiText(`还可复原 <b>${left}</b> 张（最多 ${picks} 张）`, `<b>${left}</b> of ${picks} restores left`)}</p>
        <p class="ov-note">${opts.sub != null ? translateGameText(opts.sub) : `<span class="eps-fate">${uiText('复原=撤离全额带回，否则每张仅 1/3 幸存', 'Restored cards return with you on extraction. Each card left here has a one-in-three chance to survive.')}</span>`}${blockedN ? uiText(` · 道具/装备共 ${blockedSummary.display} 张不可复原`, ` · ${blockedSummary.display} Item or Equipment cards cannot be restored.`) : ''}</p>
      </div>
      <div class="battle-decision-content pocket-restore-content"><div class="bt-hand fire-restore-hand">${cardsHTML}</div></div>
      <footer class="battle-decision-actions"><div class="ov-btns">${record ? `<button type="button" class="ov-btn ok" data-act="restoreReturn" data-cancel="default">${uiText(`返回地图 · 保留 ${left} 次复原`, `Back to Map · Keep ${left} Restore${left === 1 ? '' : 's'}`)}</button><button type="button" class="ov-btn" data-act="restoreBag">${uiText('整理背包', 'Organize Backpack')}</button><button type="button" class="ov-btn fire-done-btn" data-act="fireDone">${uiText(left ? '结束复原 · 放弃剩余次数' : '结束复原', left ? 'Finish and Forfeit Unused Restores' : 'Finish Restoring')}</button>` : `<button type="button" class="ov-btn ok fire-done-btn" data-act="fireDone" data-cancel="default" aria-label="${uiText('继续探索，结束复原并返回地图', 'Finish Restoring and Return to the Map')}"><svg class="ic svg-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h13M12 5.5 18.5 12 12 18.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg> ${uiText('继续探索', 'Continue Exploring')}</button>`}</div></footer>
      </section>`;
    if (surface?.isConnected && UI.el?.ovBody?.firstElementChild === surface && !UI.el?.overlay?.hidden
        && !UI.el?.overlay?.classList.contains('closing')) {
      const template = surface.ownerDocument.createElement('template');
      template.innerHTML = SDT.Icons?.rich?.(html) || html;
      syncViewChildren(surface, template.content.firstElementChild);
    } else {
      UI.showOverlay('', html, 'discover');
      surface = UI.el?.ovBody?.firstElementChild;
    }
    surface?.querySelectorAll('.pocket-restore-art [tabindex]').forEach(el => el.removeAttribute('tabindex'));
    const content = surface?.querySelector('.pocket-restore-content');
    if (content) content.scrollTop = view.scrollTop;
    if (view.focused && (document.activeElement === view.focusNode || document.activeElement === document.body)) {
      const focusedPage = captureOverlayPage(UI), previousFocus = document.activeElement;
      const restoreFocus = () => {
        if (!sourceCurrent() || txn.finished || !focusedPage.matches()
          || UI.el?.overlay?.hidden || UI.el?.overlay?.classList.contains('closing')
          || (document.activeElement !== previousFocus && document.activeElement !== document.body)) return;
        const buttons = [...surface.querySelectorAll('button[data-act="restoreOne"]:not(:disabled)')];
        (buttons.find(button => rows[Number(button.dataset.i)]?.item === view.entry)
          || buttons[Math.min(view.index, buttons.length - 1)] || surface.querySelector('[data-act="fireDone"]'))?.focus({ preventScroll:true });
      };
      if (txn.checkpoint) pendingFocus = restoreFocus;
      else restoreFocus();
    }
    const active = nodeActionBinding(game, UI, 'fireDone');
    const renderedSurface = surface;
    const live = () => active() && sourceCurrent() && !txn.finished && !txn.checkpoint &&
      (!renderedSurface || UI.el?.ovBody?.firstElementChild === renderedSurface);
    const finish = () => {
      if (!live()) return false;
      if (record && !finishNodeRestore(game, record)) return false;
      return checkpoint('finish');
    };
    UI.act('restoreOne', (d) => {
      if (!live()) return;
      if (d.i == null && game.usedPocket.filter(item => item.card.name === d.name && isRestorable(item.card)).length !== 1) return;
      const matches = d.i == null ? rows.filter(row => row.name === d.name)
        : Number.isInteger(Number(d.i)) ? rows.filter((_, index) => index === Number(d.i)) : [];
      if (matches.length !== 1) return;
      const row = matches[0], p = row.item;
      if (!game.usedPocket.includes(p) || p.card !== row.card || p.count !== row.count || p.card.name !== row.name
        || p.card.name !== d.name || p.card.id !== row.id || (p.variantKey || p.card.variantKey || '') !== row.variant
        || !isRestorable(p.card) || (record?.left ?? txn.left) <= 0) return;
      // 2026-09-06 #18：背包满时不能复原
      const card = p.card;
      if (!game.canReceiveCard(card)) { UI.log(`[[icon:bag]] 背包放不下（${game.bagCapacityText?.() || `${usedSlots()}/${bagCap()} 格`}），无法复原`, 'warn'); SDT.Sound.sfx('deny'); return; }
      const debit = planPocketRestore(p);
      if (!debit.ok) {
        UI.log('消耗区数量无法准确扣减，未复原卡牌；请选择其他卡牌。', 'warn');
        SDT.Sound.sfx('deny'); return;
      }
      if (record) {
        if (!claimNodeRestore(game, record, { name:d.name, entry:p, isRestorable,
          canReceive:c => game.canReceiveCard(c), newUid })) {
          UI.log('当前消耗区状态或数量不满足复原条件。请选择其他卡牌。', 'warn');
          SDT.Sound.sfx('deny'); return;
        }
      } else {
        const restored = createCardInstance(card, newUid());
        p.count = debit.next;
        if (p.count <= 0) game.usedPocket.splice(game.usedPocket.indexOf(p), 1);
        game.ownedCards.push(restored);
        txn.left--;
      }
      try { UI.log(`[[icon:sparkles]] 【<b>${esc(card.name)}</b>】已复原，回到背包`, 'ok'); }
      catch (error) { console.warn('[restore] 复原播报未完成', error); }
      const finished = (record?.left ?? txn.left) <= 0;
      if (finished && record) finishNodeRestore(game, record);
      return checkpoint(finished ? 'finish' : 'claim', card);
    });
    UI.act('fireDone', finish);
    if (record) {
      UI.act('restoreReturn', () => {
        if (!live()) return;
        return checkpoint('return');
      });
      UI.act('restoreBag', () => { if (live()) { rememberView(); bagSlots.showBackpack(); } });
    }
    // Bind each mounted source, including redraws, while keeping its remaining uses.
    setBagReturnHook(commit => !txn.checkpoint && !txn.finished && sourceCurrent()
      ? commit(() => openPocketRestore(picks, done, opts, txn)) : false);
  };
  render();
  return true;
}

// ---------- 角色选择（开局从全部角色中自由选 1，与 5 张初始攻击一起获得 1 张该角色随机卡） ----------
// 各角色的背景故事与出发任务（角色选择页展示）
