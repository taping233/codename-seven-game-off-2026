import { uiText } from '../../ui/game-language.js';
import '../../../css/battle-storybook.css';
import { RULE_CONFIG } from '../../core/rule-config.js';
import { readCardInstanceUid, cardInstanceUidKey } from '../../ui/card-instance-dom-identity.js';
import { bindEndTurnHold } from '../../ui/end-turn-hold.js';
import { openRunMenu } from '../../ui/run-top-bar.js';
import { battleSettingsIcon, battleBackIcon, battleExitIcon } from '../../ui/battle-menu-icons.js';
import { captureRuntimeStageContext, beginRuntimeStage } from '../../core/runtime-trace-stages.local.js';
/** @typedef {import("./battle.dom.types.js").BattleElement} BattleElement */
/* ESM 垫片：window.SDT 命名空间的模块内引用（由 main.js 的加载顺序保证已存在） */
const SDT = window.SDT;
const UI = window.SDT.UI;

import { createBattleStageView, setBattleRenderGuard } from './battle.stage-view.js';
import { ownsHandPageFeedback } from './battle.effect-feedback.js';
import { bindBattlePageAction, isInteractiveBattlePage } from './battle.page-activity.js';
import { sdtDefine } from '../../core/sdt-facade.js';
import { rect as uiRect } from '../../ui/ui-scale.js';
import { esc, escAttr } from '../../core/shared.js';
import { displayCardName, localizedCardDescription } from '../../cards/card-language.js';
import { battleText } from './battle-language.js';
import { storeGet, storeSet } from '../../core/storage.js';
import { on as onBattleEvent } from '../../core/event-bus.js';
import { groupHandCards, orderHandGroups, createStableHandSlots } from '../core/battle.hand.js';
import { getPace, setPace } from '../runtime/battle.pace.js';
import { schedulePresentationMs } from '../runtime/battle.clock.js';
import { renderCombatPiles, consumedPileUids } from './battle.piles.view.js';
import { careerSkillButtonHTML } from './battle.skill-view.js';
import { renderInfusionSelection } from './battle.infusion-view.js';
import { renderHandSelection } from './battle.hand-selection-view.js';
import { createHandMaterialSelection } from './battle.hand-material-selection.js';
import { infusionHandCards } from './battle.infusion-material-state.js';
import { createBattlePotionUse } from './battle.potion-use.js';
import { discoverInfusionNote } from './battle.discover-infusion.js';
import { battleDiscoverBodyHTML } from './battle.discover-view.js';
import { bindDiscoverObservation } from './battle.discover-observation.js';
import { bindBattleDecisionInspection, restoreCombatScene } from './battle.decision-shell.js';
import { battleChoiceBodyHTML, battleDiscoverLifecycleNote } from './battle.decision-content.js';
import { createDiscoverInputGate } from './battle.discover-input.js';
import { forecastEnemyTurn } from './battle.turn-forecast.js';
import { battleRestartHTML, bindBattleRestart } from '../../ui/settings-battle-restart.js';
import { createBattleSceneryCapture } from './battle.scenery.js';
import { attach as attachUnitFrames, hide as hideUnitFrames, cacheStats as frameCacheStats } from './battle.frames.js';
import { BattleSession, commands, configureBattleRenderer, getSnapshot, getBattleLiveness, R, infuseOf, findEffectiveCard as findCard, markDreadShown, infusionFuelReason, targetSide, pileTip, refillDrawPile, takeCardAnims } from '../core/battle.core.js';
const readPresentationSnapshot = () => BattleSession.getPresentationSnapshot?.() ?? getSnapshot();
import { renderDeckSelection, renderGrave, renderDeckPileView, showBattleDecision } from './battle.overlays.js';
import { mountHandLayer, updateHand, mountUnitLayer, updateUnits, HAND_PAGE_SIZE } from './battle.layers.js';
import { spawnFloats } from './battle.vfx.js';
import { captureBattleView, animateBattleTransition } from './battle.anim.view.js';
import { aim, aimPlayedAt, selectCardByClick, startAim, cancelAim, canPreserveAim, resumeAimAfterRender, setClickSelectedUid, updateClickSelectionUI } from './battle.aim.js';
import { createBattleEntryGate, waitForBattleImages } from './battle.presentation-ready.js';
import { presentVictory } from './battle.victory.js';
import { showThoughtBubble } from './battle.hover.js';

const battlePresentation = document.documentElement.dataset.battlePresentation;
const captureBattleScenery = createBattleSceneryCapture(battlePresentation);
const battleEnergyArt = battlePresentation === 'storybook'
  ? new URL('../../../assets/scenes/battle-storybook/energy.webp', import.meta.url).href
  : new URL('../../../assets/ui/battle-controls-glass-1016/energy.webp', import.meta.url).href;
let sceneryConfig = null;
let sceneryStage = null, sceneryToken = null, sceneryWorld = null, sceneryFront = null;
let sceneryReady = null;
const battleEntry = createBattleEntryGate();
let renderGeneration = 0;
const battleStageView = createBattleStageView({
  UI, rich: html => SDT.Icons.rich(html), ownsHandPageFeedback,
  onReplace: () => { clearPotionTip(); clearBattleScenery(); },
  onMount: (stage, token) => { battleEntry.begin(stage, token, UI.el.overlay); stage.classList.add('bt-entrance'); },
  onPotionsChange: () => potionUse.onPotionsChange(),
  ownsPotionPanel: (parent, node) => potionUse.ownsPanel(parent, node),
});
let sceneryObserver = null, sceneryHideObserver = null, sceneryFrame = 0;
const potionUse = createBattlePotionUse({ UI, getSnapshot:readPresentationSnapshot, commands });
const handMaterials = createHandMaterialSelection({ getSnapshot:readPresentationSnapshot, commands, findCard, requestRender:() => render() });
if (import.meta.hot) import.meta.hot.dispose(() => potionUse.dispose());
function clearPotionTip() {
  potionUse.close();
}
function clearBattleScenery() {
  sceneryObserver?.disconnect(); sceneryObserver = null;
  sceneryHideObserver?.disconnect(); sceneryHideObserver = null;
  if (sceneryFrame) cancelAnimationFrame(sceneryFrame);
  sceneryFrame = 0;
  sceneryStage?.removeEventListener('pointermove', scheduleSceneryLayout);
  sceneryStage?.removeEventListener('pointerover', scheduleSceneryLayout);
  sceneryStage?.removeEventListener('pointerout', scheduleSceneryLayout);
  sceneryWorld?.remove(); sceneryFront?.remove();
  sceneryStage?.classList.remove('has-painted-scenery');
  sceneryStage = null; sceneryToken = null; sceneryWorld = null; sceneryFront = null;
  sceneryReady = null;
  sceneryConfig = null;
}
function scheduleSceneryLayout() {
  if (sceneryFrame) return;
  sceneryFrame = requestAnimationFrame(() => { sceneryFrame = 0; layoutBattleScenery(); });
}
function layoutBattleScenery() {
  if (!sceneryStage?.isConnected || sceneryStage._battleToken !== sceneryToken || !sceneryWorld || !sceneryConfig) return;
  // Full-stage layers follow CSS sizing; their geometry is fixed at mount.
  if (sceneryConfig.stageLayers) return;
  const arena = /** @type {BattleElement} */ (sceneryStage.querySelector('.sts-arena'));
  const a = uiRect(arena), overlay = uiRect(UI.el.overlay);
  if (!a.width || !a.height) return;
  const figure = /** @type {HTMLImageElement} */ (sceneryStage.querySelector('.sts-me .sts-figure img')) || /** @type {BattleElement} */ (sceneryStage.querySelector('.sts-me .sts-figure'));
  const figureRect = figure ? uiRect(figure) : null;
  const localWidth = arena.clientWidth, localHeight = arena.clientHeight;
  if (!localWidth || !localHeight) return;
  const sx = a.width / localWidth, sy = a.height / localHeight;
  // Follow the standing layout, not an attack/entrance transform that would move the floor.
  const figureHeight = figure?.offsetHeight || 0;
  let footprint = figure, foot = figureHeight;
  while (footprint && footprint !== arena) { foot += footprint.offsetTop; footprint = /** @type {HTMLElement} */ (footprint.offsetParent); }
  if (!figureHeight || footprint !== arena) foot = figureRect?.height ? (figureRect.bottom - a.top) / sy : localHeight - 70;
  const width = Math.max(localWidth, localHeight * sceneryConfig.aspect);
  const height = width / sceneryConfig.aspect;
  const x = (localWidth - width) / 2, y = foot - height * sceneryConfig.footLine;
  const worldStyle = `left:${x}px;top:${y}px;width:${width}px;height:${height}px;clip-path:inset(${Math.max(0,-y)}px ${Math.max(0,x+width-localWidth)}px ${Math.max(0,y+height-localHeight)}px ${Math.max(0,-x)}px);`;
  if (!sceneryFront) { sceneryWorld.style.cssText = worldStyle; return; }
  // HUD 本身可透明且零高；只为实际可见控件开孔，保留其余前景覆盖地面。
  const protectedNodes = sceneryStage.querySelectorAll('.sts-topbar, .sts-nameplate, .sts-intent, .sts-arena-caption, .bt-potions, .bt-potion-use, .bt-infuse, .bt-card, .sts-energy-wrap, .sts-hand-tools, .sts-tactics, .bt-thought-bubble, .sts-unit.can-target, #aimArrow');
  const holes = [...protectedNodes].map(node => {
    const r = uiRect(node);
    const padding = node.matches('.sts-unit.can-target') ? 10 : 4;
    return r.width && r.height ? `<rect x="${r.left - a.left - x * sx - padding}" y="${r.top - a.top - y * sy - padding}" width="${r.width + padding * 2}" height="${r.height + padding * 2}" fill="black"/>` : '';
  }).join('');
  const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * sx}" height="${height * sy}"><mask id="m" maskUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="black"/><rect x="${-x * sx}" y="${-y * sy}" width="${a.width}" height="${a.height}" fill="white"/>${holes}</mask><rect width="100%" height="100%" fill="white" mask="url(#m)"/></svg>`;
  // Finish sampling protected controls before changing scenery geometry.
  sceneryWorld.style.cssText = worldStyle;
  sceneryFront.style.left = `${a.left - overlay.left + x * sx}px`;
  sceneryFront.style.top = `${a.top - overlay.top + y * sy}px`;
  sceneryFront.style.width = `${width * sx}px`; sceneryFront.style.height = `${height * sy}px`;
  if (sceneryFront._maskMarkup !== mask) {
    sceneryFront.style.maskImage = `url("data:image/svg+xml,${encodeURIComponent(mask)}")`;
    sceneryFront._maskMarkup = mask;
  }
}
function syncBattleScenery(stage, token, config) {
  if (!stage || !config) { clearBattleScenery(); return Promise.resolve(false); }
  if (sceneryStage !== stage || sceneryToken !== token || sceneryConfig !== config || !sceneryWorld?.isConnected || (config.foreground && !sceneryFront?.isConnected)) {
    clearBattleScenery(); sceneryStage = stage; sceneryToken = token;
    sceneryConfig = config;
    stage.dataset.sceneryKey = config.key;
    sceneryWorld = document.createElement('div'); sceneryWorld.className = 'battle-scene-world';
    if (config.stageLayers) sceneryWorld.style.cssText = 'left:0;top:0;width:100%;height:100%;';
    sceneryWorld.hidden = true;
    sceneryWorld.setAttribute('aria-hidden', 'true');
    for (const key of config.image ? ['static'] : ['far', 'mid', 'ground'].filter(name => config[name])) {
      const image = document.createElement('img'); image.src = config.image || config[key];
      image.className = `battle-scene-layer scene-${key}`; image.alt = ''; image.draggable = false;
      sceneryWorld.appendChild(image);
    }
    /** @type {BattleElement} */ (stage.querySelector('.sts-arena')).prepend(sceneryWorld);
    if (config.foreground) {
      sceneryFront = document.createElement('img'); sceneryFront.src = config.foreground;
      if (config.stageLayers) sceneryFront.style.cssText = 'left:0;top:0;width:100%;height:100%;';
      sceneryFront.className = 'battle-scene-foreground'; sceneryFront.alt = ''; sceneryFront.draggable = false;
      sceneryFront.hidden = true;
      sceneryFront.setAttribute('aria-hidden', 'true'); (config.stageLayers ? stage : UI.el.overlay).appendChild(sceneryFront);
    }
    const world = sceneryWorld, front = sceneryFront;
    const images = [.../** @type {NodeListOf<HTMLImageElement>} */ (world.querySelectorAll('img')), ...(front ? [front] : [])];
    sceneryReady = Promise.all(images.map(image => typeof image.decode === 'function' ? image.decode() : new Promise((/** @type {(value?: void) => void} */ resolve, reject) => {
      if (image.complete && image.naturalWidth) { resolve(); return; }
      image.addEventListener('load', resolve, { once:true });
      image.addEventListener('error', reject, { once:true });
    }))).then(() => {
      if (sceneryStage !== stage || sceneryToken !== token || stage._battleToken !== token
        || sceneryWorld !== world || sceneryFront !== front || sceneryConfig !== config || !stage.isConnected || UI.el.overlay.hidden
        // Retained secondary pages are still this battle's live presentation.
        // A successful decode may finish after the panel changes the UI mode.
        || (UI._lastMode !== 'battle' && !/** @type {BattleElement} */ (UI.el.ovBody?.querySelector('.battle-secondary-layer')))
        || !images.every(image => image.complete && image.naturalWidth > 0)) return false;
      world.hidden = false; if (front) front.hidden = false;
      stage.classList.add('has-painted-scenery'); layoutBattleScenery();
      return true;
    }).catch(error => {
      if (sceneryStage === stage && sceneryToken === token && sceneryWorld === world) console.warn('[battle:scenery] painted layer unavailable', error);
      return false;
    });
    if (!config.stageLayers && typeof ResizeObserver !== 'undefined') {
      sceneryObserver = new ResizeObserver(scheduleSceneryLayout);
      sceneryObserver.observe(stage); sceneryObserver.observe(/** @type {BattleElement} */ (stage.querySelector('.sts-arena')));
      const footprint = /** @type {BattleElement} */ (stage.querySelector('.sts-me .sts-figure'));
      if (footprint) sceneryObserver.observe(footprint);
    }
    if (typeof MutationObserver !== 'undefined') {
      sceneryHideObserver = new MutationObserver(() => { if (UI.el.overlay.hidden) clearBattleScenery(); });
      sceneryHideObserver.observe(UI.el.overlay, { attributes:true, attributeFilter:['hidden'] });
    }
    if (front && !config.stageLayers) {
      stage.addEventListener('pointermove', scheduleSceneryLayout);
      stage.addEventListener('pointerover', scheduleSceneryLayout);
      stage.addEventListener('pointerout', scheduleSceneryLayout);
    }
  }
  layoutBattleScenery();
  return sceneryReady;
}
const clearSceneryOnMode = event => { clearPotionTip(); if (event.detail !== 'battle' && !/** @type {BattleElement} */ (UI.el.ovBody?.querySelector('.battle-secondary-layer'))) { clearBattleScenery(); battleEntry.cancel(); } };
const closeBattlePresentation = () => { renderGeneration++; battleStageView.dispose(); clearPotionTip(); battleEntry.cancel(); };
document.addEventListener('sdt-overlay-mode', clearSceneryOnMode);
document.addEventListener('sdt-overlay-close', closeBattlePresentation);
if (import.meta.hot) import.meta.hot.dispose(() => {
  document.removeEventListener('sdt-overlay-mode', clearSceneryOnMode);
  document.removeEventListener('sdt-overlay-close', closeBattlePresentation);
  clearPotionTip();
  renderGeneration++; battleStageView.dispose();
  clearBattleScenery(); battleEntry.dispose();
});

// Subscribe once per module, never per render. A departed/older battle cannot
// put its warning on a newly mounted stage, even while asynchronous work finishes.
const unsubscribeRuleWarning = onBattleEvent('battle:rule-rejected', event => {
  const overlay = UI.el.overlay;
  const stage = /** @type {BattleElement} */ (UI.el.ovBody?.querySelector('.battle-stage.sts'));
  if (!SDT.game?.battleActive || !overlay?.isConnected || overlay.hidden || UI._lastMode !== 'battle'
    || !stage?.isConnected || !overlay.contains(stage) || stage._battleToken !== event?.battleToken
    || readPresentationSnapshot().battleToken !== event?.battleToken) return;
  showThoughtBubble(event.message);
});
if (import.meta.hot) import.meta.hot.dispose(unsubscribeRuleWarning);

/* battle.view.js —— 战斗渲染：战场 DOM/手牌/指向施法箭头/拖拽预览 */
  const bagSlam = commands.bagSlam;             // 需求 #9：背包砸击
  const slamSkillOf = commands.slamSkill;       // 2026-10-02 老板：砸击换五职业分化技能（含牧师翻面态）
  const endTurn = commands.endTurn;
  const surrender = commands.surrender;   // 玩法定版：主动撤离视为本局失败
  const openGrave = commands.openGrave;
  const openDeckView = commands.openDeckView;
  const closeDeckView = commands.closeDeckView;
  const pickDiscover = commands.pickDiscover;
  const pickChoice = commands.pickChoice;
  const useEquipSkill = commands.useEquipSkill;
  // 双击放大已退役（2026-09-12 老板定向：紧凑手牌 + 单击展开完整卡面取代）

  // ---------- 渲染 ----------
  // 手牌一栏最多9叠；超出的用分栏按钮切换，单击详情不改变分组与牌序。
  let handPage = 0;
  let handPageBattleToken = null;
  let handPageRevision = 0;
  /** @type {Animation[]} */
  let handPageAnimations = [];
  const stableHandSlots = createStableHandSlots();
  // HAND_PAGE_SIZE 已随 updateHand 迁往 battle.layers.js（壳经 import 引入——批5）
  // 紧凑手牌（2026-09-12 老板二次定向）：常态只露牌面+名字，**悬停**弹出完整描述，
  // 点击直接选目标；详情按钮或 Shift 快捷键查看，拖拽可直接提交。
  // 发现选卡的飞入起点（2026-09-10 留言 #36）：发现浮层会整块替换战斗视图，抽卡动画取样不到
  // 旧手牌位——点中候选卡的瞬间记下它的屏幕矩形，让新卡从「被选中的那张卡」飞回手牌
  let discoverSrcRect = null;
  const discoverInput = createDiscoverInputGate();

  function combatStateCopy(snapshot, handCards, handRuleContext) {
    const { phase = 'player', energy = 0, infusing, choosing, handSelecting,
      pendingTarget, pendingItem, slamPending, dartPending, busy } = snapshot;
    if (phase === 'enemy') return { label: uiText("敌方行动", "Enemy Turn"), detail: uiText("敌人正在行动", "Enemies are acting"), tone: 'foe' };
    if (busy || phase === 'resolving') return { label: uiText("结算中", "Resolving"), detail: uiText("正在结算当前动作", "Resolving the current action"), tone: 'focus' };
    if (infusing) {
      const count = `${infusing.picked?.length || 0}/${infusing.need}`;
      return { label: uiText('注能选牌', 'Select Infusion Materials'), detail: uiText(`已选 ${count} 张`, `${count} cards selected`), tone: 'focus' };
    }
    if (choosing || handSelecting) return { label: uiText("选择中", "Selecting"), detail: uiText("完成当前选择后继续", "Finish the current selection to continue"), tone: 'focus' };
    if (pendingTarget || pendingItem || slamPending || dartPending) return { label: uiText("选择目标", "Select a Target"), detail: battleText(pendingTarget?.hint) || uiText("点击高亮目标 · Esc 取消", "Select a highlighted target · Esc to cancel"), tone: 'focus' };
    const playable = handCards.some(entry =>
      commands.getCardPlayAvailability(entry.uid, undefined, false, handRuleContext).status !== 'rejected');
    if (playable) return { label: uiText("你的行动", "Your Turn"), detail: '', tone: 'self' };
    if (energy > 0) return { label: uiText("你的行动", "Your Turn"), detail: uiText("当前没有可用卡牌", "No playable cards"), tone: 'warn' };
    return { label: uiText("你的行动", "Your Turn"), detail: uiText("能量已耗尽", "Out of energy"), tone: 'warn' };
  }

  // 对战开始时效果卡牌浮现 2 秒（2026-09-16 老板：含对战开始时效果的卡牌在对战开始时在中心浮现卡牌外观然后消失）
  let flashedBattleToken = null;
  function showBattleStartEquipFlash(equippedList, battleToken) {
    if (flashedBattleToken === battleToken || !equippedList || !equippedList.length) return;
    const cards = equippedList.filter(e => e.card && /对战开始时/.test(String(e.card.desc || '')));
    if (!cards.length) return;
    flashedBattleToken = battleToken;
    const container = document.createElement('div');
    container.className = 'bt-start-equip-flash';
    container.innerHTML = cards.map(e => {
      const wrap = document.createElement('div');
      wrap.className = 'bt-start-equip-card';
      wrap.innerHTML = SDT.Cards.cardHTML(e.card, 'sm');
      const label = document.createElement('span');
      label.className = 'bt-start-equip-label';
      label.textContent = displayCardName(e.card);
      wrap.appendChild(label);
      return wrap.outerHTML;
    }).join('');
    document.body.appendChild(container);
    schedulePresentationMs(() => { container.classList.add('fade-out'); }, 2000);
    schedulePresentationMs(() => { container.remove(); }, 2600);
  }
  // 只在同一场战斗的主舞台仍在屏幕上时复用外壳。弹层/设置页会通过
  // showOverlay 更新模式、焦点和遮罩；从它们返回时必须重新走该入口。
  function render(snapshot, backgroundOnly = false, transaction = null) {
    // One context per outer call; recursive background refresh shares it. Timing
    // ends synchronously, without awaiting or replacing the readiness promise.
    const traceContext = transaction ? transaction.traceContext : captureRuntimeStageContext();
    const finishRender = !transaction && traceContext && beginRuntimeStage('battle-render-sync', traceContext);
    try {
    // Only a snapshot acquired by this call is reusable as live input. Public
    // callers may supply a deliberately projected/stale presentation snapshot.
    const acquiredHere = snapshot === undefined;
    if (acquiredHere) snapshot = readPresentationSnapshot();
    if (handMaterials.isSubmitting()) return;
    // Reject a departed public snapshot before invalidating the current scene.
    if (getBattleLiveness()?.battleToken !== snapshot.battleToken) return;
    const tx = transaction || { generation:++renderGeneration, live:acquiredHere ? snapshot : null };
    if (!transaction && traceContext) tx.traceContext = traceContext;
    const isCurrent = () => tx.generation === renderGeneration && getBattleLiveness()?.battleToken === snapshot.battleToken;
    if (!transaction) setBattleRenderGuard(UI, isCurrent);
    if (!isCurrent()) return;
    // Refresh the retained scene from the current snapshot before covering it.
    // This is view-only: phase/resources stay real, and existing selection DOM
    // remains mounted until the presenter captures its focus and scroll.
    const materialSelection = backgroundOnly ? null : handMaterials.project(snapshot);
    const secondary = snapshot.choosing || snapshot.discovering
      || snapshot.viewingGrave || snapshot.viewingDeck;
    if (secondary && !snapshot.deckSelection && !backgroundOnly) {
      render({ ...snapshot, choosing:null, discovering:null, handSelecting:null, infusing:null,
        viewingGrave:false, viewingDeck:false }, true, tx);
      if (!isCurrent()) return;
    }
    // Sample the old DOM before updating it, limited to cards and pile positions
    // that the current animation batch actually consumes.
    const animEvents = takeCardAnims();
    const prevView = animEvents.length ? captureBattleView(animEvents) : null;
    const preserveAim = !!aim && canPreserveAim(snapshot);
    if (snapshot.phase !== 'player' || snapshot.busy || snapshot.pendingItem || snapshot.slamPending || snapshot.dartPending) setClickSelectedUid(null);
    const {
      mode, turn, energy, maxEnergy, busy, phase = 'player', opts, player, pstat,
      foes, hand, drawPile, infusing, discovering, choosing,
      pendingTarget, viewingGrave, dreadShown, deckSelection,
      potionBar, pendingItem, slamPending, dartPending, viewingDeck,
    } = snapshot;
    if (!discovering && !backgroundOnly) discoverInput.reset();
    if (aim && !preserveAim) cancelAim();
    UI.hideTooltip();
    if (!isCurrent()) return;   // U8：重渲染摘换手牌节点时 mouseleave 不触发，防 tooltip 残留
    // 战斗中弹层接管（墓地/牌库/抉择/选牌/发现）：序列帧层挂在 overlay 直下不随 ovBody
    // 销毁；覆盖场景时隐藏，避免序列帧立绘浮在弹层之上。
    // 卸下 sprite 恢复静态立绘，关闭弹层走主渲染 attach 自动恢复
    if (viewingGrave || viewingDeck || choosing || discovering) hideUnitFrames();
    if (deckSelection) { renderDeckSelection(snapshot); return; }   // 战前编组：允许下次挂载时重置手牌层
    if (viewingGrave) { renderGrave(snapshot); return; }
    if (viewingDeck) { renderDeckPileView(snapshot); return; }
    if (choosing) {
      // 2026-09-08 抉择面板：人工 N 选一（复用发现面板的弹层交互）
      showBattleDecision(uiText("[[icon:question]] 抉择", "[[icon:question]] Choose an Effect"), battleChoiceBodyHTML(choosing), 'discover', snapshot);
      if (!isCurrent()) return;
      bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btChoicePick', (d) => pickChoice(d.i));
      UI.refresh(SDT.game);
      return;
    }
    if (discovering) {
      const inputTicket = discoverInput.bind(snapshot);
      if (!inputTicket) return;
      const discoverAction = {
        play: uiText("选择 1 张免费施放", "Choose one card to play for free"), potion: uiText("选择 1 张免费施放", "Choose one card to play for free"),
        playKeep: uiText("选中牌免费施放，其余候选置入手牌", "Play the selected card for free. Add the others to your hand."),
        noInfuse: uiText("选择 1 张置入手牌，使其无需注能", "Choose one card to add to your hand. It will need no infusion."),
        pouch: uiText("从锦囊取出 1 张施放", "Play one card from the pouch"), dup: uiText("选 1 张，获得两张复制并置入手牌", "Choose a card and add two copies to your hand"),
      }[discovering.act] || uiText("选择 1 张置入手牌", "Choose one card to add to your hand");
      const sourceCard = discovering.sourceCardId ? SDT.Cards.all().find(card => card.id === discovering.sourceCardId) : null;
      const discoverSource = sourceCard ? displayCardName(sourceCard) : '';
      const decay = Number(discovering.costDecayPerTurn) || (discovering.decayEachTurn ? 1 : 0);
      const discoverModifiers = [
        discovering.zeroCost ? uiText("所选牌费用变为 0", "The selected card costs 0") : '',
        discovering.priceArmor ? uiText("同时按所选牌估值获得护甲", "Gain Armor based on the selected card's value") : '',
        decay > 0 ? uiText(`所选牌每回合费用 -${decay}`, `The selected card costs ${decay} less each turn`) : '',
        discovering.consumeTempAtTurn ? uiText("所选临时牌在下回合开始时消耗", "The selected temporary card is consumed at the start of the next turn") : '',
        discovering.swapPair ? uiText("两张发现牌入手后交换费用", "Swap the costs of the two discovered cards when they enter your hand") : '',
      ].filter(Boolean);
      const fromDeckBottom = discovering.deckBottom && /** @type {readonly string[] | undefined} */ (discovering.deckBottomUids)?.length;
      const discoverNote = battleDiscoverLifecycleNote({ act:discovering.act, isBoss:mode === 'boss', fromDeckBottom });
      const candidates = discovering.options.map((option, i) => {
        const sourceUid = fromDeckBottom ? discovering.deckBottomUids[i] : null;
        const source = sourceUid != null ? findCard(sourceUid) : null;
        const c = source?.card || option;
        const sourceNote = source
          ? (SDT.game?.ownedCards?.some(entry => entry.uid === sourceUid) ? uiText("随身牌来源", "From your carried cards") : uiText("本场临时牌来源", "Temporary battle card"))
          : '';
        return { card:c, sourceNote, infusionNote:discoverInfusionNote(discovering.act, infuseOf(c)), equipmentNote:c.type === '装备' && (c.rules?.equip?.battleStart?.length || /对战开始时/.test(c.desc || ''))
          ? uiText("战中穿戴时立即补发开战效果", "Triggers its battle-start effect when equipped during combat") : '' };
      });
      showBattleDecision(uiText("[[icon:question]] 发现", "[[icon:question]] Discover"), battleDiscoverBodyHTML({
        candidates, cardHTML:(card, size) => SDT.Cards.cardHTML(card, size), action:discoverAction,
        remaining:discovering.n, source:discoverSource, note:discoverNote, modifiers:discoverModifiers, pageToken:inputTicket.pageToken,
        revealMs:inputTicket.remainingMs(),
      }), 'discover', snapshot);
      if (!isCurrent()) return;
      bindBattleDecisionInspection({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, cards:candidates.map(entry => entry.card), snapshot });
      const page = /** @type {BattleElement} */ (UI.el?.ovBody?.querySelector('.battle-decision[data-decision-kind="discover"]'));
      const panel = /** @type {BattleElement} */ (page?.querySelector('[data-battle-discover]'));
      const buttons = [...(/** @type {NodeListOf<BattleElement>} */ (page?.querySelectorAll('[data-act="btDiscover"]')) || [])];
      const isCurrentPage = () => inputTicket.isCurrent() && isInteractiveBattlePage(UI, page)
        && /** @type {BattleElement} */ (UI.el?.ovBody?.querySelector('.battle-decision[data-decision-kind="discover"]')) === page
        && panel?.getAttribute('data-discover-page') === inputTicket.pageToken;
      // A bounded visual update follows only this DOM page; no delayed callback
      // can unlock a replacement page or restart the round's admission deadline.
      let previousOpening = null;
      bindDiscoverObservation({ page, isCurrent:isCurrentPage, onRestore:() => paintInputReadiness() });
      const paintInputReadiness = () => {
        if (!isCurrentPage()) return;
        const opening = inputTicket.remainingMs() > 0;
        if (opening !== previousOpening) {
          previousOpening = opening;
          panel.setAttribute('aria-busy', String(opening));
          buttons.forEach(button => {
            if (opening) button.setAttribute('aria-disabled', 'true');
            else button.removeAttribute('aria-disabled');
          });
        }
        if (opening) requestAnimationFrame(paintInputReadiness);
      };
      if (typeof requestAnimationFrame === 'function') paintInputReadiness();
      UI.act('btDiscover', (d) => {
        if (!isCurrentPage()) return;
        const index = Number(d?.i);
        const el = buttons.find(button => button.dataset.i === String(index) && button.dataset.discoverPage === d?.discoverPage);
        if (!el?.isConnected || !page.contains(el) || !inputTicket.trySubmit(readPresentationSnapshot(), d?.discoverPage, index)) return;
        discoverSrcRect = uiRect(el);   // 布局口径：消费端喂 transform
        pickDiscover(index);
      });
      UI.refresh(SDT.game);
      return;
    }
    const cards = (typeof BattleSession.findEffectiveCards === 'function'
      ? BattleSession.findEffectiveCards(hand) : hand.map(findCard)).filter(Boolean);
    // Fresh for this synchronous render only; never retained by input callbacks.
    const handRuleContext = {};
    const materialInfusing = infusing;
    const infusingNow = !!materialInfusing;
    const selectingHand = !!materialSelection;
    // —— 法伤加成同步（2026-09-09 需求）：有法伤加成时，造成法术伤害的招式卡面
    // 数值实时显示为「卡面值 + 法伤加成」，数字略微放大（口径同 combat.dealDamage）
    const spellBonus = (player.spellPower || 0) + (/** @type {number} */ ((pstat.status && pstat.status.spellUp) || 0));
    // —— 同名卡堆叠（v0.32 杀戮尖塔式手牌）：同名同描述的卡只占一个位置，显示 ×N ——
    // 注能时每个实际 UID 单独成卡；已选材料移到独立容器，主卡保持完整可读。
    // 初始攻击最左、招式在前、装备在后；类别内部保留槽位，不改变hand语义顺序
    const stable = infusingNow
      ? { groups:infusionHandCards(cards, materialInfusing).filter(group => !materialInfusing.picked.includes(group.uids[0])).map((group, displaySlot) => ({ ...group, displaySlot })), count:cards.length - 1 }
      : selectingHand
        ? { groups:cards.map((entry, i) => ({ key:`hand-choice:${cardInstanceUidKey(entry.uid)}`, card:entry.card, uids:[entry.uid], displaySlot:i })), count:cards.length }
        : stableHandSlots(orderHandGroups(groupHandCards(cards)), snapshot.battleToken, snapshot.turn);
    const groups = stable.groups;
    const N = stable.count;
    // 分栏切页：只渲染当前栏的9叠，扇形布局按本栏实际张数计算。
    const handPages = infusingNow ? 1 : Math.max(1, Math.ceil(N / HAND_PAGE_SIZE));
    if (handPageBattleToken !== snapshot.battleToken) {
      handPageAnimations.forEach(animation => animation.cancel());
      handPageAnimations = [];
      handPageBattleToken = snapshot.battleToken;
      handPage = 0;
      handPageRevision++;
    }
    if (handPage >= handPages) handPage = handPages - 1;
    if (handPage < 0) handPage = 0;
    const pagingLocked = busy || !['player', 'targeting'].includes(phase)
      || !!(infusingNow || choosing || discovering || viewingGrave || snapshot.viewingDeck);
    const pageGroups = infusingNow ? groups : groups.filter(g => Math.floor(g.displaySlot / HAND_PAGE_SIZE) === handPage)
      .map(g => ({ ...g, displayIndex: g.displaySlot % HAND_PAGE_SIZE, displayCount: Math.min(HAND_PAGE_SIZE, N - handPage * HAND_PAGE_SIZE) }));
    // 手牌 DOM 由常驻层差分维护（见 mountHandLayer / updateHand）：这里只算分组与目标扇形位，
    // 不再拼整段手牌 HTML（批次A 架构对齐：手牌区不随整屏重渲染重建）
    const pileView = renderCombatPiles({
      mode,
      drawCount: drawPile,
      graveCount: consumedPileUids(snapshot),
      pileTip,
      cardBackHTML: SDT.Cards.cardBackHTML(),
      escAttr,
    });
    const drawPileHTML = pileView.draw;
    const pilesHTML = pileView.rest;
    const tip = mode === 'boss'
      ? uiText(`开局抽 ${R().battleStartDraw} · 每回合开始抽 ${R().battleTurnDraw} · 消耗牌堆不自动洗回，仅由卡牌效果取回`, `Draw ${R().battleStartDraw} at battle start · Draw ${R().battleTurnDraw} each turn · Only card effects retrieve consumed cards`)
      : uiText("按住手牌拖到合法目标或战场区域松开，或拿起后点击确认；数字键选牌，Enter 确认目标，Esc 取消。", "Drag a card onto a valid target or the battlefield, or pick it up and click to confirm. Number keys select cards, Enter confirms and Esc cancels.");
    // —— 道具栏（2026-09-12 老板定向）：战斗界面上方常驻，点击使用 / 拖到敌人身上 ——
    // 09-20 P1-7：空道具时整栏隐藏——顶部不再常驻「背包里没有道具」占位
    // 09-20 老板：药水说明不再挂系统 title（悬停延迟且触屏无效），改为自绘文字栏——
    // 悬停 / 按下药水时在药水栏正下方弹出（data-potion-idx 对应 potions 数组下标）
    const potions = (potionBar || []).map(potion => {
      const card = findCard(potion.uid)?.card;
      return { ...potion, name: card ? displayCardName(card) : battleText(potion.name),
        desc: localizedCardDescription(potion.desc, card?.id, card), why: battleText(potion.why) };
    });
    const showItemBar = potions.length > 0;
    const potionsHTML = showItemBar ? `
      <div class="bt-potions">
        <span class="bt-potions-label">${uiText("[[icon:flask]] 道具", "[[icon:flask]] Items")}</span>
        ${potions.length ? potions.map((p, pi) => p.usable === false
          ? `<div class="bt-potion off" role="button" tabindex="0" data-uid="${escAttr(p.uid)}"${typeof p.uid === 'number' ? ' data-uid-kind="number"' : ''} aria-label="${escAttr(uiText(`查看${p.name}：${p.why || p.desc}`, `View ${p.name}: ${p.why || p.desc}`))}" data-potion-idx="${pi}">
              ${SDT.Icons.img('flask')}<b>${esc(p.name)}</b>${p.count > 1 ? `<span class="bt-potion-n">×${p.count}</span>` : ''}
            </div>`
          : `<div class="bt-potion${p.aim === 'enemy' ? ' need-target' : ''}" role="button" tabindex="0" aria-label="${escAttr(uiText(`查看${p.name}：${p.desc}`, `View ${p.name}: ${p.desc}`))}${p.aim === 'enemy' ? uiText("，使用后选择目标，或拖向敌人", ". Choose a target after using it, or drag it onto an enemy.") : ''}" data-act="btPotion" data-uid="${escAttr(p.uid)}"${typeof p.uid === 'number' ? ' data-uid-kind="number"' : ''}
              ${p.aim === 'enemy' ? `data-potion-aim="1" data-target-label="${uiText('↳敌', '↳Target')}"` : ''}
              data-potion-idx="${pi}">
              ${SDT.Icons.img('flask')}<b>${esc(p.name)}</b>${p.count > 1 ? `<span class="bt-potion-n">×${p.count}</span>` : ''}
            </div>`).join('')
          : uiText("<span class=\"bt-potions-empty\">背包里没有道具</span>", "<span class=\"bt-potions-empty\">No items in your backpack</span>")}
      </div>` : '';
    const battleAssetKey = opts.isBoss
      ? ({ boss_general: 'battle-boss-general', boss_orc: 'battle-boss-orc', boss_elem: 'battle-boss-element' }[foes[0] && foes[0].id] || 'battle-boss-general')
      : 'battle-normal';
    const combatState = combatStateCopy(snapshot, cards, handRuleContext);
    // 背包技能按钮（2026-10-02 老板：砸击换五职业分化技能）：文案/费用/提示按当前职业与翻面态切换
    const slamSkillInfo = slamSkillOf();
    const skillState = busy || infusingNow || selectingHand ? 'locked' : slamSkillInfo.used ? 'used' : slamPending ? 'targeting' : energy < slamSkillInfo.cost ? 'unaffordable' : 'ready';
    const skillAvailability = { locked: busy ? uiText("结算中", "Resolving") : uiText("选择中", "Selecting"), used: uiText("已使用", "Used"), targeting: uiText("选目标", "Targeting"), unaffordable: uiText(`差 ${Math.max(0, slamSkillInfo.cost - energy)} 费`, `Need ${Math.max(0, slamSkillInfo.cost - energy)} more energy`), ready: uiText("可用", "Available") }[skillState];
    const skillEffect = slamSkillInfo.aimDesc || (slamSkillInfo.heal ? uiText('回复 ' + slamSkillInfo.heal + ' 生命', `Restore ${slamSkillInfo.heal} HP`) : uiText("随机获得1张牌", "Gain one random card"));
    // 战斗标题文字去掉（2026-09-13 留言）
    let restored = false;
    if (!backgroundOnly) {
      const restoreBody = UI.el.ovBody;
      const restoreScene = /** @type {BattleElement} */ (restoreBody?.querySelector('.battle-stage'));
      const restoringOwnedScene = restoreScene?._battleToken === snapshot.battleToken
        && !!restoreBody.querySelector('.battle-secondary-layer');
      const finishRestore = traceContext && beginRuntimeStage('battle-restore-sync', traceContext);
      try { restored = restoreCombatScene(UI, snapshot.battleToken, { isCurrent, traceContext }); }
      finally { finishRestore && finishRestore(); }
      // A failed owned restoration means a synchronous host/focus hook took over.
      // It is not permission to repaint that new page as a cold battle shell.
      if (restoringOwnedScene && !restored) return;
    }
    if (!isCurrent()) return;
    if (restored) tx.live = readPresentationSnapshot();
    let mounted;
    const finishShell = traceContext && beginRuntimeStage('battle-shell-sync', traceContext);
    try {
    mounted = battleStageView.show({
      token:snapshot.battleToken, assetKey:battleAssetKey, isBoss:!!opts.isBoss, phase, combatState, turn,
      energy, maxEnergy, energyArt:battleEnergyArt, mode, locked:busy || infusingNow || selectingHand, potions, potionsHTML,
      drawHTML:drawPileHTML, restHTML:pilesHTML,
      skillHTML:careerSkillButtonHTML({ skill:slamSkillInfo, state:skillState, availability:skillAvailability, effect:skillEffect,
        disabled:busy || infusingNow || selectingHand || slamSkillInfo.used || (energy < slamSkillInfo.cost && !slamPending) }),
      pageHTML:handPages > 1 ? `<div class="bt-hand-page has-more" role="group" aria-label="${uiText(`手牌栏位，当前第 ${handPage + 1} 栏，共 ${handPages} 栏`, `Hand page ${handPage + 1} of ${handPages}`)}">
            <div class="battle-hand-page-position" role="status" aria-live="polite"><span class="battle-control-icon" aria-hidden="true">[[icon:hand-pages]]</span><span class="battle-control-value"><b>${handPage + 1}</b><span>/${handPages}</span></span></div>
            <div class="battle-hand-page-nav"><button class="bt-hand-page-step" type="button" data-act="btHandPrev" data-hand-page-step="-1" aria-label="${uiText("上一栏", "Previous hand page")}" ${pagingLocked || handPage === 0 ? 'disabled' : ''}><span aria-hidden="true">‹</span></button><button class="bt-hand-page-step" type="button" data-act="btHandNext" data-hand-page-step="1" aria-label="${uiText("下一栏", "Next hand page")}" ${pagingLocked || handPage === handPages - 1 ? 'disabled' : ''}><span aria-hidden="true">›</span></button></div>
          </div>` : '',
    }, { backgroundOnly, isCurrent, validateHost:() => {
      tx.live = readPresentationSnapshot();
      return tx.live.battleToken === snapshot.battleToken && isCurrent();
    } });
    } finally { finishShell && finishShell(); }
    if (!mounted || !isCurrent()) return;
    const stageOwner = mounted.owner;
    stageOwner.stage._battleRenderCurrent = isCurrent;
    const liveInteractionSnapshot = tx.live || (tx.live = readPresentationSnapshot());
    if (liveInteractionSnapshot.battleToken !== snapshot.battleToken) return;
    updateClickSelectionUI();
    if (!isCurrent()) return;
    // A pager callback belongs to its mounted page and battle, including rapid input.
    const pageStage = stageOwner.stage;
    const pageControl = /** @type {BattleElement} */ (pageStage?.querySelector('.bt-hand-page'));
    const renderedPage = handPage, renderedRevision = handPageRevision;
    if (pageControl) pageControl.onfocus = () => {
      /** @type {HTMLButtonElement} */ (pageControl.querySelector('.bt-hand-page-step:not(:disabled)'))?.focus({ preventScroll:true });
    };
    const changeHandPage = step => {
      const current = readPresentationSnapshot();
      if (!pageControl || !isInteractiveBattlePage(UI, pageControl) || UI.el.ovBody.querySelector('.battle-stage.sts') !== pageStage
        || pageStage.querySelector('.bt-hand-page') !== pageControl || current.battleToken !== snapshot.battleToken
        || renderedRevision !== handPageRevision || renderedPage !== handPage || current.busy || current.actionQueueLength
        || !['player', 'targeting'].includes(current.phase)
        || current.infusing || current.choosing || current.discovering || current.viewingGrave || current.viewingDeck) return;
      const nextPage = renderedPage + step;
      if (nextPage < 0 || nextPage >= handPages) return;
      handPageAnimations.forEach(animation => animation.cancel());
      handPageAnimations = [];
      cancelAim(); setClickSelectedUid(null);
      const oldHand = pageStage.querySelector('.sts-hand');
      // Detached slots take the existing immediate cleanup path in updateHand.
      // Remove them before rendering so its delayed exit cannot cover the new page.
      oldHand?.getAnimations?.({ subtree:true }).forEach(animation => animation.cancel());
      oldHand?.querySelectorAll(':scope > .bt-slot').forEach(slot => slot.remove());
      handPage = nextPage;
      handPageRevision++;
      render();
      const nextStage = UI.el.ovBody.querySelector('.battle-stage.sts');
      if (nextStage !== pageStage || readPresentationSnapshot().battleToken !== snapshot.battleToken) return;
      const nextControl = nextStage.querySelector('.bt-hand-page');
      const focus = /** @type {HTMLButtonElement} */ (nextControl?.querySelector(`[data-hand-page-step="${step}"]:not(:disabled)`)
        || nextControl?.querySelector('.bt-hand-page-step:not(:disabled)'));
      focus?.focus({ preventScroll:true });
      if (!SDT.Motion?.reduceMotion?.()) {
        const slots = [...nextStage.querySelectorAll('.sts-hand > .bt-slot')];
        slots.forEach((slot, index) => {
          const animation = slot.animate?.([
            { transform:'translateY(140px)', opacity:0 },
            { transform:'translateY(0px)', opacity:1 },
          ], {
            duration:280, delay:index * 65, easing:'cubic-bezier(.22,1,.36,1)', fill:'backwards', composite:'add',
          });
          if (animation) handPageAnimations.push(animation);
        });
      }
    };
    UI.act('btHandPage', () => {}); // Retired cycle action cannot revive an old page button.
    UI.act('btHandPrev', () => changeHandPage(-1));
    UI.act('btHandNext', () => changeHandPage(1));
    // sts-note 底部说明行已删（留言 2026-09-06：把下面的文字都去掉）
    const playHandCard = (d) => {
      if (!/** @type {BattleElement} */ (UI.el.ovBody?.querySelector('.battle-stage')) || /** @type {BattleElement} */ (UI.el.ovBody.querySelector('.battle-secondary-layer')) || getBattleLiveness()?.battleToken !== snapshot.battleToken) return;
      const uid = readCardInstanceUid(d);
      if (materialSelection) { materialSelection.toggle(uid); return; }
      if (Date.now() - aimPlayedAt < 300) return;   // 指向松手刚打出，忽略残留 click
      const snap = readPresentationSnapshot();
      if (snap.infusing) {
        if (!infusing || snap.infusing.selectionId !== infusing.selectionId) return;
        if (groups.some(group => group.uids[0] === uid)) commands.selectInfusion(uid);
      }
      else selectCardByClick(uid, false, { autoSingleTarget: false, snapshot:snap });
    };
    UI.act('btPlay', playHandCard);
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btEnd', () => {
      const current = readPresentationSnapshot(), forecast = forecastEnemyTurn(current);
      if (!forecast.lethal) { endTurn(); return; }
      const generation = renderGeneration;
      showBattleDecision(uiText("回合结束可能致死", "Ending the Turn Could Be Fatal"), `<p class="ov-stats">${uiText(`当前 ${current.player.hp} 生命；估算承伤 ${forecast.damage}。`, `Current HP: ${current.player.hp}. Estimated damage: ${forecast.damage}.`)}</p><p class="ov-note">${forecast.note}</p><div class="ov-btns"><button class="ov-btn" data-act="btRiskBack" data-cancel="default">${uiText("返回操作", "Keep Playing")}</button><button class="ov-btn" data-act="btRiskContinue">${uiText("仍然结束回合", "End Turn Anyway")}</button></div>`, 'settings', current);
      if (generation !== renderGeneration || getBattleLiveness()?.battleToken !== current.battleToken) return;
      bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot:current }, 'btRiskBack', () => render());
      bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot:current }, 'btRiskContinue', () => {
        if (readPresentationSnapshot().battleToken !== current.battleToken) return;
        render(); endTurn();
      });
    }, '.battle-stage');
    bindEndTurnHold(UI.el.ovBody.querySelector('.sts-end-turn'), () => UI._acts.btEnd?.({}));
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btBossRules', () => {
      const generation = renderGeneration;
      const rules = mode === 'boss'
        ? `<p class="ov-stats">${uiText(`选择 ${R().bossDeckSize} 张招式、装备或能力卡，另加入 ${R().starterSha} 张初始攻击；不足时按可编数量开战。`, `Choose ${R().bossDeckSize} move, equipment or ability cards. Add ${R().starterSha} Starter Attacks. If there are too few cards, begin with the available cards.`)}</p><p class="ov-note">${uiText(`开局抽 ${R().battleStartDraw} 张，每回合抽 ${R().battleTurnDraw} 张，手牌上限 ${R().battleHandMax}。打出、弃置或消耗的牌统一进入消耗牌堆，不自动洗回，仅由卡牌效果取回。开战装备计入编组，混沌之眼增加5张上限。`, `Draw ${R().battleStartDraw} cards at battle start and ${R().battleTurnDraw} each turn. Your hand limit is ${R().battleHandMax}. Played, discarded and consumed cards enter the consumed pile. Card effects can retrieve them. Battle-start equipment counts toward the deck size, and Eye of Chaos increases the limit by 5.`)}</p>`
        : `<p class="ov-stats">${uiText(`随身可用牌开局入手，另有 ${RULE_CONFIG.battle.normalStarterDeckSize} 张初始攻击组成的本场牌库。`, `Usable carried cards start in your hand. Your battle deck contains ${RULE_CONFIG.battle.normalStarterDeckSize} Starter Attacks.`)}</p><p class="ov-note">${uiText(`开局和每回合不自动抽牌，只有抽牌效果从牌库取牌；库空后不补牌。打出、弃置或消耗的牌统一进入消耗牌堆，仅由卡牌效果取回。`, `Only draw effects take cards from your deck. An empty deck is never refilled. Played, discarded and consumed cards enter the consumed pile and can only be retrieved by card effects.`)}</p>`;
      showBattleDecision(mode === 'boss' ? uiText("首脑战 · 牌库规则", "Boss Battle · Deck Rules") : uiText("普通战 · 效果抽牌", "Standard Battle · Drawing Cards"), `${rules}<div class="ov-btns"><button class="ov-btn" data-act="btRulesBack" data-cancel="default">${uiText("返回战斗", "Back to Battle")}</button></div>`, 'settings', readPresentationSnapshot());
      if (generation !== renderGeneration || getBattleLiveness()?.battleToken !== snapshot.battleToken) return;
      bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot:readPresentationSnapshot() }, 'btRulesBack', () => render());
    }, '.battle-stage');
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btRunMenu', () => openRunMenu(UI), '.battle-stage');
    // 战斗设置（2026-09-13 留言：战斗界面保留设置键）——轻量浮层，不动 game.state，
    // 关闭直接重渲染战斗（openSettings 全功能版会清 overlay 导致战斗界面丢失）
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btSettings', () => {
      const generation = renderGeneration;
      showBattleDecision(`<span class="bt-settings-title">${battleSettingsIcon}<span>${uiText("战斗设置", "Battle Settings")}</span></span>`, `
        <div class="bt-settings">
          <label class="chk"><input type="checkbox" id="btSetMusic" ${SDT.Sound.musicMuted ? '' : 'checked'}> ${uiText("背景音乐", "Music")}</label>
          <label class="chk"><input type="checkbox" id="btSetSfx" ${SDT.Sound.sfxMuted ? '' : 'checked'}> ${uiText("音效", "Sound Effects")}</label>
          <label class="chk"><input type="checkbox" id="btSetShake" ${storeGet('sdt-reduce-shake') === '1' ? '' : 'checked'}> ${uiText("屏幕震动反馈", "Screen Shake")}</label>
          <label class="chk"><input type="checkbox" id="btSetPace" ${getPace() === 2 ? 'checked' : ''}> ${uiText("加快敌方行动（2 倍速）", "Faster Enemy Turns (2×)")}</label>
          ${battleRestartHTML({ SDT, game: SDT.game, buttonClass: 'ov-btn' })}
          <p class="ov-note">${uiText("更多设置可从主页或基地打开。", "Open the main menu or base for more settings.")}</p>
          <div class="ov-btns"><button type="button" class="battle-settings-back" data-act="btSettingsBack" data-cancel="default" aria-label="${uiText("返回战斗", "Back to Battle")}" title="${uiText("返回战斗", "Back to Battle")}">${battleBackIcon}</button></div>
        </div>`, true);
      // 迭代评审 09-20：删除无参 setDucked()——它被 setDucked 内部 !!v 强转成 false，
      // 战斗中关音乐会静默解除侧链压低；setMusicMuted 内部已走 syncBgm，无需额外调用
      if (generation !== renderGeneration || getBattleLiveness()?.battleToken !== snapshot.battleToken) return;
      const settingsPage = /** @type {BattleElement} */ (UI.el.ovBody.querySelector('.battle-decision'));
      if (!settingsPage) return;
      bindBattleRestart({ SDT, UI, game: SDT.game, page: settingsPage });
      const onSetting = handler => event => {
        if (isInteractiveBattlePage(UI, settingsPage) && readPresentationSnapshot().battleToken === snapshot.battleToken) handler(event);
      };
      const syncMusic = (on) => { SDT.Sound.setMusicMuted(!on); };
      document.getElementById('btSetMusic').addEventListener('change', onSetting((e) => syncMusic(e.target.checked)));
      document.getElementById('btSetSfx').addEventListener('change', onSetting((e) => { SDT.Sound.setSfxMuted(!e.target.checked); }));
      document.getElementById('btSetShake').addEventListener('change', onSetting((e) => { storeSet('sdt-reduce-shake', e.target.checked ? '0' : '1'); }));
      // 2× 演示倍率（迭代评审 09-20）：单一倍率同步缩放步进/序列帧/前摇/飘字四处时长（battle.pace.js）
      document.getElementById('btSetPace').addEventListener('change', onSetting((e) => { setPace(e.target.checked ? 2 : 1); }));
      bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot:readPresentationSnapshot() }, 'btSettingsBack', () => render());
    }, '.battle-stage');
    // U4（2026-09-19 走查）：BOSS 态两钮不再 disabled——点了给 log+音效说明原因，
    // 不再让玩家对着灰按钮悬停猜（dis 类保留禁用观感，但可接收点击）。
    UI.act('btFlee', () => {
      if (readPresentationSnapshot().opts.isBoss) {
        UI.log(uiText("[[icon:lock]] BOSS 战不可撤离——击败首脑或战败即终局", "[[icon:lock]] You cannot retreat from a boss battle. Win or lose to end the run."), 'warn');
        SDT.Sound.sfx('deny');
        return;
      }
      // 撤离=判负不可逆：两步确认防误触（同设置弹窗危险钮模式，2.6 秒后自动还原）。
      // W2-01（2026-09-27 R2）：arm 态此前只换文本——.arm 类全 css 无样式（评审实锤
      // 「无色彩升级」），不可逆钮埋在低危排里第二击即判负，危险度必须映射到视觉
      // 维度（透镜 #66）。battle.css 冻结、独立片 include 管线未通 → 模块级注入
      // 样式表（head 内 .ov-btn.ghost.arm 规则，!important 压 winter 底式）；实测
      // 异步环节可能剥 style 属性但不动 class，故样式挂类、内联仅作双保险。
      const btn = /** @type {BattleElement} */ (document.querySelector('#ovBody [data-act="btFlee"]'));
      if (!btn || btn.dataset.confirm) { surrender(); return; }   // 玩法定版：主动撤离=本局失败（烟雾弹走 fleeBattle 豁免）
      const prev = btn.innerHTML;
      const prevStyle = btn.getAttribute('style') || '';   // 模板自带的 margin:0 12px（危险钮间距分级）还原基准
      btn.dataset.confirm = '1';
      btn.innerHTML = `${battleExitIcon}<span>${uiText("确认撤离？", "Confirm Retreat?")}</span>`;
      btn.classList.add('arm');
      Object.assign(btn.style, {
        color: '#f6ddd6', background: '#61241f', borderColor: '#c96a5c',
        boxShadow: '0 0 10px rgba(201,106,92,.45), inset 0 0 8px rgba(120,40,32,.5)',
        transform: 'scale(1.07)',
      });
      setTimeout(() => {
        if (btn.isConnected) {
          delete btn.dataset.confirm; btn.classList.remove('arm'); btn.innerHTML = prev;
          btn.setAttribute('style', prevStyle);
        }
      }, 2600);
    });
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btGrave', () => { if (!readPresentationSnapshot().infusing) openGrave(); }, '.battle-stage');
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btDeck', () => { if (!readPresentationSnapshot().infusing) openDeckView(); }, '.battle-stage');
    UI.act('btDeckBack', closeDeckView);
    UI.act('btSlam', () => {
      if (materialSelection) return;
      if (Date.now() - aimPlayedAt < 300) return;   // 拖拽松手刚砸完，忽略残留 click（同药水栏口径）
      bagSlam();
    });   // 背包砸击按钮（2026-09-16 老板：改回按钮形态，置于手牌左侧）；09-20 老板：支持按住拖到敌人身上松手释放
    UI.act('btInfuseStart', (d) => commands.beginInfusion(readCardInstanceUid(d)));
    UI.act('btEquipSkill', (d) => useEquipSkill(readCardInstanceUid(d)));   // 已穿戴装备的限定技能（老板 #9）
    // —— 药水栏（2026-09-12 老板定向）：点击使用；敌方指向药水按住可拖到敌人身上 ——
    UI.act('btPotion', (d) => {
      if (materialSelection) return;
      if (Date.now() - aimPlayedAt < 300) return;   // 拖拽刚松手，忽略残留 click
      potionUse.open(readCardInstanceUid(d));
    });
    const body = UI.el.ovBody;
    // —— 药水栏/砸击绑定：节点跨渲染保留（场次组件局部更新），dataset 标记
    // 去重防监听器无界累积（此前每次 render 重挂，几十次渲染=同节点 N 套闭包）——
    /** @type {NodeListOf<BattleElement>} */ (body.querySelectorAll('.bt-potion[data-potion-aim="1"]')).forEach(el => {
      if (el.dataset.aimBound) return;
      el.dataset.aimBound = '1';
      el.addEventListener('pointerdown', (e) => { if (e.button === 0) startAim(e, el, 'potion'); });
    });
    // 砸击拖动释放（09-20 老板）：按住砸击按钮拖到敌人身上松手=结算；轻点仍走 btSlam 点选流
    /** @type {NodeListOf<HTMLButtonElement>} */ (body.querySelectorAll('.bt-slam-btn')).forEach(el => {
      if (el.dataset.aimBound) return;
      el.dataset.aimBound = '1';
      el.addEventListener('pointerdown', (e) => { if (e.button === 0) startAim(e, el, 'slam'); });
    });
    // 按住手牌拿起，拖过出牌线后在合法目标或区域松开提交；未过线松开后继续跟手，点击确认。
    // 数字键或卡面 Enter/空格选牌；无目标牌直接提交，需目标牌聚焦目标后再确认，注能牌沿既有流程。
    // 拿起态可用 Enter 确认合法目标，Esc 取消。
    // 敌人点选（砸击/药水点选）已改在单位常驻层创建槽位时绑一次（见 mountUnitLayer），
    // 不再随渲染重复挂——点击时读 readPresentationSnapshot() 实时态，避免闭包过期
    // 固定选区输入由常驻手牌层统一绑定，普通 click 复用同一个 playHandCard。
    // 人物去纸色背景，像模型一样站在场景里（art.js 内按图缓存，二次渲染零成本）
    // 手牌常驻层挂载 + 差分更新（批次A）：出牌动画事件已在 render 开头取样，常驻层与克隆飞行共用
    // 单位区常驻层挂载 + 差分更新（批次B）：玩家/随从/敌人节点跨渲染复用（须在手牌层之前挂载）
    const unitMounts = mountUnitLayer(body, snapshot.battleToken, stageOwner);
    if (unitMounts) updateUnits(unitMounts, snapshot, { isBoss: opts.isBoss, pendingTarget, pendingItem, slamPending, dartPending });
    // Selection instructions and cancellation share the status strip; no duplicate bubble.
    /** @type {BattleElement} */ (body.querySelector('.bt-thought-bubble[data-target-prompt]'))?.remove();
    if (SDT.Art.cutoutFigures) SDT.Art.cutoutFigures(body);
    const entryStage = stageOwner.stage;
    if (!isCurrent()) return;
    const simplifiedEntry = entryStage?.dataset.battleEntry === 'degraded';
    // 本场已选择简化显示时，选择面板返回也保留该结果，不重新创建失败的 GPU 画面。
    // The frame host is an overlay sibling, above the stage's stacking context.
    // Selection suspends it while the card workspace owns the foreground.
    const rosterArt = !!entryStage?.querySelector('#btSelf[data-roster-art]');
    if (infusingNow || (rosterArt && mounted.crossedHost)) hideUnitFrames();
    const framesReady = infusingNow || simplifiedEntry || rosterArt ? true : attachUnitFrames(body, { reusePainted:true });
    // 场景独立于 GPU 单位帧，等待底图完成解码再揭幕。
    if (!isCurrent()) return;
    const paintedReady = syncBattleScenery(entryStage, snapshot.battleToken, captureBattleScenery(snapshot, SDT.game?.layerIdx || 0));
    if (!isCurrent()) return;
    mountHandLayer(body, tip, snapshot.battleToken, playHandCard, stageOwner);
    showBattleStartEquipFlash(snapshot.equipped, snapshot.battleToken);
    const focusedHandUid = infusingNow && document.activeElement instanceof HTMLElement
      ? readCardInstanceUid(/** @type {BattleElement} */ (document.activeElement.closest('.sts-hand .bt-card'))?.dataset || {}) : null;
    let handAnim;
    const finishHand = traceContext && beginRuntimeStage('battle-hand-sync', traceContext);
    try {
    handAnim = updateHand(snapshot, prevView, pageGroups, animEvents, { spellBonus, mode, discoverSrcRect, handRuleContext, liveInteractionSnapshot, materialSelection });
    } finally { finishHand && finishHand(); }
    if (!isCurrent()) return;
    renderInfusionSelection({ UI, snapshot, getSnapshot:readPresentationSnapshot, findCard, infusionFuelReason, targetSide, commands, focusedHandUid, cardHTML:(card, size) => SDT.Cards.cardHTML(card, size) });
    if (!isCurrent()) return;
    renderHandSelection({ UI, snapshot, getSnapshot:readPresentationSnapshot, selection:materialSelection });
    potionUse.sync(entryStage, snapshot, potions);
    if (!isCurrent()) return;
    if (simplifiedEntry) battleEntry.begin(entryStage, snapshot.battleToken, UI.el.overlay);
    if (battleEntry.pending(entryStage)) {
      const images = waitForBattleImages(entryStage);
      battleEntry.wait(entryStage, snapshot.battleToken, [paintedReady, framesReady, images.promise], {
        cancelImages: images.cancel,
        onFallback: () => { hideUnitFrames(); },
      });
    }
    discoverSrcRect = null;
    if (preserveAim) resumeAimAfterRender(snapshot);
    // 牌局动画：离场克隆飞行 / 手牌区随回合显隐 / 能量与牌堆脉冲
    const anim = animateBattleTransition(prevView, body, animEvents, handAnim.flightMs);
    if (!isCurrent()) return;
    // BOSS 登场演出：竖线阴影压过场景 2.4s（每场一次）+ 开始动画（暗幕+立绘+名号亮相，约 1.5s）
    if (opts.isBoss && !dreadShown) {
      markDreadShown();
      const st = /** @type {BattleElement} */ (body.querySelector('.battle-stage'));
      if (st) { st.classList.add('fx-dread'); schedulePresentationMs(() => st.classList.remove('fx-dread'), 2500); }
      const bossFoe = foes[0];
      const bossName = (bossFoe && bossFoe.name) || '???';
      const art = bossFoe && bossFoe.id && SDT.Art.has(bossFoe.id)
        ? (SDT.Art.battleMonsterArt?.(bossFoe.id) || SDT.Art.monsterArt(bossFoe.id))
        : SDT.Icons.img('demon');
      const intro = document.createElement('div');
      intro.className = 'boss-intro';
      intro.innerHTML = `
        <div class="boss-intro-inner">
          <div class="boss-intro-tag">${uiText("BOSS战", "Boss Battle")}</div>
          <div class="boss-intro-art${SDT.game?.nestActive ? '' : ' sts-figure'}">${art}</div>
          <div class="boss-intro-title">${esc(bossName)}</div>
        </div>`;
      const ovEl = UI.el.overlay;
      if (!SDT.game?.nestActive) SDT.Art?.cutoutFigures?.(intro);
      if (ovEl) {
        ovEl.appendChild(intro);
        schedulePresentationMs(() => intro.remove(), 1800);   // 动画 1.6s + 缓冲后移除
      }
    }
    spawnFloats(body, anim.flightMs ? Math.min(340, anim.flightMs * 0.8) : 0);
    UI.refresh(SDT.game);
    return battleEntry.ready(entryStage, snapshot.battleToken);
    } finally { finishRender && finishRender(); }
  }


  export const Battle = Object.freeze({ ...BattleSession,
    presentVictory,
    _perf: Object.freeze({ frameCacheStats }),
    _test: Object.freeze({ refillDrawPile }),
  });
  sdtDefine('Battle', Battle);

function isActionStageReady(token) {
  const stage = battleStageView.current?.stage;
  return !!(stage && UI._lastMode === 'battle' && stage.parentElement === UI.el.ovBody
    && !stage.closest('[hidden], [inert]') && battleEntry.isReady?.(stage, token)
    && !handMaterials.isSubmitting()
    && !stage.matches('[data-infusion-mode], [data-hand-selecting]')
    && !UI.el.ovBody.querySelector('.battle-secondary-layer, .bt-potion-use'));
}

configureBattleRenderer(render, { readState:readPresentationSnapshot, isActionStageReady });

/* W2-01（2026-09-27 R2）：撤离 arm 态样式。battle.css 冻结、独立片 include 管线
 * 未通 → 模块级向 head 注入一条规则（term-tips 的「模块执行时 DOM 已解析」同款
 * 直接挂法）。!important 压 winter.css .ov-btn 底式；实测异步环节可能剥按钮的
 * style 属性但不动 class，故视觉挂 .arm 类而非内联。 */
if (!document.getElementById('btFleeArmStyle')) {
  document.head.insertAdjacentHTML('beforeend',
    '<style id="btFleeArmStyle">.ov-btn.ghost.arm{color:#f6ddd6!important;background:#61241f!important;border-color:#c96a5c!important;box-shadow:0 0 10px rgba(201,106,92,.45),inset 0 0 8px rgba(120,40,32,.5)!important;transform:scale(1.07)!important}</style>');
}

export { render };
