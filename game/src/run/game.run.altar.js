import { gameLanguage, translateGameText, uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';
import { eventSceneHTML } from '../ui/node-scene-view.js';
import { roomFooterHTML } from '../ui/room-footer.js';
import { claimEncounterOpening, encounterOpeningHTML } from '../ui/encounter-presentation.js';
import { createRoomActions, createRoomCheckpoint } from '../ui/room-actions.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { readCardInstanceUid } from '../ui/card-instance-dom-identity.js';
/* ============================================================

 * game.run.altar.js —— 祭坛/层间门/BOSS 门/火堆/职业选择/撤离整理（架构批次 4）
 *
 * 由 game.run.js 拆出。层位中间（L1）：依赖 game.run.scenes.js，反向不被其依赖；
 * FLOW（game.run.flow.js）依赖本文件。
 * ============================================================ */
import { bossAltarRequirement } from '../core/map-node-state.js';
import { characterFor } from '../core/characters.js';
import { installExpeditionFeedback } from '../ui/expedition-feedback.js';
import { showLayerPassage } from '../ui/map-passage.js';
import { openClassChoice as requestClassChoicePage } from './game.run.class-choice.js';
import { showRewardCardFeedback } from '../ui/reward-card-feedback.js';
import { altarRitualHTML, altarRewardHTML, sacrificeSelectionView, syncSacrificeSelection } from '../ui/node-decision-view.js';
import { fireRestDecisionHTML, initFireRestPreview } from '../ui/fire-rest-view.js';
import { playFireRestFeedback } from '../ui/fire-rest-feedback.js';
import { afterOutcomeFeedback } from '../ui/outcome-feedback.js';
import { patchRewardScene, captureRewardActionFocus, restoreRewardActionFocus, rewardSceneHTML, rewardCardUnitHTML, rewardClaimHTML, rewardExitHTML } from '../ui/reward-scene-view.js';
import { altarFragmentChoiceAt, claimEntrySupply, claimResourceReward, entrySupplyAt, nodeActionBinding, nodeContentEndedAt, reserveAltarFragmentChoice } from './node-reward-state.js';
import { beginNodeRestore, nodeRestoreAt } from './node-restore-state.js';
import { bagSlots } from '../hub/game.bag.bridge.js';
import { setBagReturnHook } from '../hub/bag-return-hook.js';
import { esc, escAttr } from '../core/shared.js';
import { planPocketRestore, projectPocketRestoreCandidates, summarizePocketCounts } from '../hub/used-pocket-quantity.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { MAP, MODES, bagCap, curLayer, enterLayer, game, getActiveSlot, newUid, saveGame, scaledEnemy, usedSlots } from './game.session.js';
import { buildExtractionReceipt, createExtractionCommands, extractionPocketOutcome, extractionSourceKey, validatePendingExtraction } from '../hub/extraction.commands.js';
import { canSacrificeCard, emergencyExitPaymentState } from '../hub/sacrifice-policy.js';
import { openBaseHub } from '../hub/game.hub.js';
import { extractionDoneHTML, extractionStashHTML, extractionRarityRank } from '../ui/extraction-rewards-view.js';
import { updateExtractionStash } from '../ui/extraction-stash-update.js';
import { captureOverlayReturnState, restoreOverlayReturnState } from '../ui/overlay-return-state.js';
import { bindSettlementActions } from '../ui/settlement-report.js';
import { playExtractionCinematic } from '../ui/departure-transition.js';
import { playMapEnding } from './map-ending.js';
import { createEventLifecycle } from './event-lifecycle.js';
import { createAltarMemoryRoom } from './altar-memory-room.js';
import { emergencyExitScene } from '../ui/emergency-exit-view.js';

import { Sfx, _set_cardPageOpen } from '../hub/game.cardslib.js';
import { Random, SeededRandomService } from '../core/random.js';
import { captureBattleContext, startBattle } from '../battle/battle-loader.js';
import { FIRE_RESTORABLE, cancelLegacyChainMove, consumeCurrentCell, enterNode, finishInstant, finishSavedInstant, grantEventCard, nodeOpt, nodeShell, openFixedRewardsOnCell, openPocketRestore, openShop } from './game.run.scenes.js';
import { RunStorage } from '../hub/game.storage.js';
import { commitBaseAndRun, readSettlementReceipt, recoverSlot } from '../hub/recovery.commands.js';
/* ESM 垫片：window.SDT 命名空间的模块内引用（由 main.js 的加载顺序保证已存在） */
const SDT = window.SDT;
const UI = window.SDT.UI;
/** @type {(options: Parameters<typeof installExpeditionFeedback>[0] & {cardHTML?:(card: import('../hub/game.store.types.js').CardSnapshot) => string}) => ReturnType<typeof installExpeditionFeedback>} */ (installExpeditionFeedback)({
  isCurrentCell: key => game.runActive && key === `${game.layerIdx},${game.trackPos}`,
  cardHTML: card => SDT.Cards.cardHTML(card),
});
const extractionCommands = createExtractionCommands({
  getActiveSlot, runStore: RunStorage, baseApi: SDT.Base,
  recovery: { commitBaseAndRun, readSettlementReceipt, recoverSlot }, game,
  random: () => Random.random('pocket'), characterFor,
  makePocketStream(snapshot) {
    const stream = new SeededRandomService(snapshot?.seed ?? Random.seed);
    stream.restore(snapshot || { seed: Random.seed });
    return { random: () => stream.random('pocket'), snapshot: () => stream.snapshot() };
  },
  restoreRandom(snapshot) { if (snapshot) Random.restore(snapshot); },
  addXpToProgress: SDT.Meta.addXpToProgress,
  xpMultiplier: () => MODES[game.mode]?.xpMul || 1,
});

function altarPageBinding(act) {
  const active = nodeActionBinding(game, UI, act);
  const slotId = getActiveSlot();
  const surface = UI.el?.ovBody?.firstElementChild;
  return () => active() && getActiveSlot() === slotId && !UI.el?.overlay?.hidden &&
    (!surface || UI.el?.ovBody?.firstElementChild === surface);
}

const altarFeedback = action => {
  try { action(); } catch (error) { console.warn('[altar] 反馈呈现未完成', error); }
};
function saveAltarProgress(complete) {
  const context = captureBattleContext(game, getActiveSlot), base = SDT.Base, generation = base._selectionGeneration;
  const checkpoint = createRoomCheckpoint({ UI, save:saveGame,
    isCurrent:() => context() && SDT.Base === base && base._selectionGeneration === generation,
    complete,
    renderRetry:({ saved, run, isCurrent }) => {
      setBagReturnHook(null);
      nodeShell({ tone:'altar', icon:'[[icon:altar]]', title:saved ? uiText('祭坛进度已保存', 'Altar Progress Saved') : uiText('继续祭坛操作', 'Continue at the Altar'),
        sub:saved ? uiText('继续完成本次操作。', 'You can finish this action now.') : uiText('本局进度已保留，保存后继续。', 'Your progress is retained. Save before continuing.'),
        body:nodeOpt('altarCheckpointRetry', saved ? uiText('继续打开结果', 'Resume Results') : uiText('保存并继续', 'Save and Continue'), uiText('沿本次操作继续', 'Continue the current action'), 'ok') });
      UI.act('altarCheckpointRetry', () => isCurrent() ? run() : false);
      altarFeedback(() => UI.refresh(game));
    },
  });
  return checkpoint.run();
}
function closeAltarPage() {
  return finishSavedInstant();
}
function leaveAltar(handoff = null) {
  if (game.chainMove) altarFeedback(() => cancelLegacyChainMove());
  if (handoff?.saved) return finishSavedInstant(undefined, handoff);
  return saveAltarProgress(closeAltarPage);
}

function restorablePocketSummary() {
  return summarizePocketCounts(game.usedPocket, entry => {
    if (!FIRE_RESTORABLE(entry.card) || !planPocketRestore(entry).ok) return 0;
    return Number(entry.count);
  });
}

export function openFireRest(after = finishSavedInstant, { storyboard = false } = {}) {
  if (nodeContentEndedAt(game)) return false;
  const cellKey = `${game.layerIdx},${game.trackPos}`;
  const runOwner = game.discoveredPairs, slotOwner = getActiveSlot();
  game.nodeRewards ||= {};
  game.state = 'modal';
  /** @type {Extract<import('../hub/game.store.types.js').NodeReward, {type:'fire'}> | null} */
  let record = game.nodeRewards[cellKey]?.type === 'fire' ? game.nodeRewards[cellKey] : null;
  // Older fire receipts already granted both effects; they never reopen either action.
  const used = key => !!record && (record.healUsed === undefined || record[key] === true);
  const complete = () => used('healUsed') && used('restoreUsed');
  let resolving = false, saveFailed = false, leaveSaved = false, continueFailed = false;
  let currentPage = () => false;
  const currentFire = () => `${game.layerIdx},${game.trackPos}` === cellKey && game.state === 'modal'
    && game.discoveredPairs === runOwner && getActiveSlot() === slotOwner;
  const leave = async () => {
    if (resolving) return false;
    const ownsPage = currentPage;
    if (complete() && !record.continued) {
      record.continued = true; consumeCurrentCell(); leaveSaved = false;
    }
    resolving = true;
    try {
      if (!leaveSaved) {
        leaveSaved = await saveRunCheckpoint(saveGame);
        saveFailed = !leaveSaved;
      }
      if (!currentFire() || !ownsPage()) return false;
      if (saveFailed) { render(); return false; }
      continueFailed = false;
      try {
        if (await after(complete()) !== false) return true;
      } catch (error) { console.warn('[fire] 休整进度已保存，继续流程未完成', error); }
      if (currentFire() && ownsPage()) { continueFailed = true; render(); }
      return false;
    } finally { resolving = false; }
  };
  const retrySave = async () => {
    if (resolving) return;
    const ownsPage = currentPage;
    resolving = true;
    try { leaveSaved = await saveRunCheckpoint(saveGame); saveFailed = !leaveSaved; }
    finally { resolving = false; }
    if (currentFire() && ownsPage()) render();
  };
  const restoreCandidates = () => {
    const canReceive = entry => game.canReceiveCard ? game.canReceiveCard(entry.card) : usedSlots() < bagCap();
    const available = projectPocketRestoreCandidates(game.usedPocket, {
      isRestorable:entry => FIRE_RESTORABLE(entry.card), canReceive,
    });
    const fits = game.usedPocket.some(item => FIRE_RESTORABLE(item.card) && canReceive(item));
    return { fits, available };
  };
  const render = () => {
    const pool = game.usedPocket.filter(item => FIRE_RESTORABLE(item.card));
    const pocketSummary = restorablePocketSummary();
    const restorable = pocketSummary.value;
    const { fits, available } = restoreCandidates();
    const restoreReason = fits && !available.length ? '消耗区数量无法准确扣减，暂不能复原' : '';
    const restored = (record?.restoredIds || []).map(id => SDT.Cards.all().find(card => card.id === id)).filter(Boolean);
    const bonus = record?.bonusReceived && SDT.Cards.all().find(card => card.id === record.classCardId);
    const cards = [...restored, ...(bonus ? [bonus] : [])];
    const receipt = cards.length ? `<div class="fire-result-layout"><div class="fire-result-cards">${cards.map((card, i) => `<div><span class="fire-result-label">${i < restored.length ? '已复原' : '额外获得'}</span><button type="button" class="event-choice-card" data-act="fireResultCard" data-i="${i}" aria-label="放大查看${escAttr(card.name)}">${SDT.Cards.cardHTML(card,'sm')}</button></div>`).join('')}</div></div>` : '';
    nodeShell({ tone:'fire', asset:'scene-fire-bg', icon:'[[icon:fire]]', title:'营火休整', sub:storyboard ? '借营火回复生命，或从消耗区复原卡牌。' : '', fireStoryboard:storyboard,
      body:fireRestDecisionHTML({ heal:MAP.rules.fireHeal, chance:Math.round(MAP.rules.fireClassCardChance * 100),
        hp:game.hp, maxHp:game.maxHp, restorable, restorableText:pocketSummary.display, hasRestorable:pool.length > 0, fits, restoreReason, capacity:game.bagCapacityText?.() || `${usedSlots()}/${bagCap()} 格`,
        healUsed:used('healUsed'), restoreUsed:used('restoreUsed'), hpFull:game.hp >= game.maxHp,
        hpGain:record?.hpGain || 0, restoredCount:restored.length }, { receipt, storyboard,
        notice:saveFailed ? `<div class="campfire-save"><p role="status">${uiText("休整效果已生效，进度未保存，请重试保存后离开。", "Rest is complete. Retry saving before leaving.")}</p><button type="button" data-act="fireRetrySave">${uiText("重试保存", "Retry Save")}</button></div>` : continueFailed ? `<div class="campfire-save"><p role="status">${uiText("休整进度已保存，继续流程尚未完成，请重试继续。", "Rest progress is saved. Retry to continue.")}</p></div>` : '' }),
      foot:roomFooterHTML({ tag:'div',
        back:complete() ? '' : `<button type="button" data-act="fireBag">${uiText('整理背包', 'Organize Backpack')}</button>`,
        actions:`<button type="button" class="room-proceed" data-act="fireDone" data-cancel="default">${translateGameText(saveFailed ? '重试保存并返回地图' : continueFailed ? '重试继续' : complete() ? '继续探索' : '返回地图')}</button>`,
      }),
    });
    initFireRestPreview(UI.el.ovBody);
    const active = nodeActionBinding(game, UI, 'fireDone');
    const page = captureOverlayPage(UI);
    currentPage = () => active() && page.matches();
    UI.act('fireHeal', () => { if (active()) return perform('heal'); });
    UI.act('fireRestore', () => { if (active()) return perform('restore'); });
    UI.act('fireRetrySave', () => { if (active()) return retrySave(); });
    UI.act('fireBag', () => {
      if (!active() || resolving) return;
      leaveSaved = false; continueFailed = false;
      bagSlots.showBackpack();
    });
    for (const act of ['fireDone','fireLeave','eventExit']) UI.act(act, () => { if (active() && !resolving) return leave(); });
    UI.act('fireResultCard', data => {
      if (!active() || resolving) return;
      const card = cards[Number(data.i)];
      if (card) UI.showCardZoom(card, { hideNote:true, presentation:'expedition' });
    });
    setBagReturnHook(commit => {
      if (!currentFire()) return false;
      return commit(() => {
        leaveSaved = false; continueFailed = false;
        render();
        const page = UI.el.ovBody.firstElementChild;
        requestAnimationFrame(() => { if (currentFire() && UI.el.ovBody.firstElementChild === page) /** @type {HTMLElement} */ (page?.querySelector('[data-act="fireBag"]'))?.focus({preventScroll:true}); });
      });
    });
  };
  const perform = async kind => {
    const usage = kind === 'heal' ? 'healUsed' : 'restoreUsed';
    if (resolving || used(usage) || (kind === 'heal' && game.hp >= game.maxHp)) return;
    if (kind === 'restore') {
      const { fits, available } = restoreCandidates();
      if (!available.length) {
        if (fits) {
          UI.log('消耗区数量无法准确扣减，未消耗复原机会。', 'warn');
          SDT.Sound.sfx('deny');
        }
        return;
      }
    }
    leaveSaved = false; continueFailed = false;
    resolving = true;
    const ownsPage = currentPage;
    const restoredCards = [];
    let bonus = null;
    try {
      record ||= { version:1, type:'fire', hpBefore:game.hp, hpAfter:game.hp, hpGain:0,
        restoredIds:[], classCardId:null, bonusReceived:false, healUsed:false, restoreUsed:false, bonusRolled:false };
      game.nodeRewards[cellKey] = record;
      if (kind === 'heal') {
        record.hpBefore = game.hp;
        game.heal(MAP.rules.fireHeal, { deferFeedback:() => {} });
        record.hpAfter = game.hp;
        record.hpGain = Math.max(0, game.hp - record.hpBefore);
        record.healUsed = true;
      }
      if (!record.bonusRolled) {
        record.bonusRolled = true;
        if (Random.random('card', 'reward') < MAP.rules.fireClassCardChance) {
          const card = SDT.Cards.randomClassCard(game.myClass);
          if (card) {
            record.classCardId = card.id;
            record.bonusReceived = !!grantEventCard(card, { silent:true });
            if (record.bonusReceived) bonus = card;
          }
        }
      }
      if (kind === 'restore') {
        const before = record.restoredIds.length;
        for (let i = 0; i < 2; i++) {
          const { available } = restoreCandidates();
          if (!available.length) break;
          const { entry:item, next } = available[Math.floor(Random.random('pocket') * available.length)];
          const uid = newUid();
          item.count = next;
          if (item.count <= 0) game.usedPocket.splice(game.usedPocket.indexOf(item), 1);
          game.ownedCards.push({ uid, card:{ ...item.card } });
          record.restoredIds.push(item.card.id);
          restoredCards.push(item.card);
        }
        record.restoreUsed = record.restoredIds.length > before;
      }
      if (complete()) consumeCurrentCell();
      const [saved] = await Promise.allSettled([saveRunCheckpoint(saveGame),
        Promise.resolve().then(() => playFireRestFeedback(UI.el?.ovBody, { kind,
          hpBefore:record.hpBefore, hpAfter:record.hpAfter, maxHp:game.maxHp, cards:restoredCards,
          cardHTML:card => SDT.Cards.cardHTML(card, 'sm'), isCurrent:() => currentFire() && ownsPage() }))]);
      saveFailed = saved.status !== 'fulfilled' || !saved.value;
      if (!currentFire() || !ownsPage()) return;
      // Presentation errors must not interrupt the saved receipt or keep actions locked.
      try { UI.log(kind === 'heal' ? `[[icon:fire]] 回复 ${record.hpGain} 点生命`
        : `[[icon:fire]] 复原 ${record.restoredIds.length} 张卡牌`, 'ok'); } catch { /* Saved receipt survives log failures. */ }
      try { UI.refresh(game); } catch { /* Next render restores the saved result. */ }
    } finally { resolving = false; }
    if (!currentFire() || !ownsPage()) return;
    render();
    const rewardRecord = record;
    if (bonus) showRewardCardFeedback(UI.el?.ovBody, [bonus], { mode:'page', token:rewardRecord, sceneSelector:'.fire-rest-plan',
      isCurrent:() => currentFire() && game.nodeRewards?.[cellKey] === rewardRecord });
  };
  render();
  altarFeedback(() => SDT.Sound.sfx('fireEnter'));
}


export async function openEntrySupply() {
  const supply = entrySupplyAt(game);
  if (!supply) return false;
  supply.entered = true;   // 记录打开状态；移动闸门仅在补给全部领取后解锁。
  game.state = 'modal';
  const slot = getActiveSlot(), token = game.discoveredPairs, map = game.layerData, seed = game.seed;
  let saveFailed = false, saving = false, currentPage = () => false;
  let claimNotice = '', bagPresentation = null, progress = null;
  const cards = () => supply.cardIds.map(id => SDT.Cards.all().find(card => card.id === id));
  const claimActions = { take:'entrySupplyTake' };
  const isCurrent = () => entrySupplyAt(game) === supply && getActiveSlot() === slot
    && game.discoveredPairs === token && game.layerData === map && game.seed === seed;
  const saveProgress = async ({ received = [], fresh = true } = {}) => {
    if (saving || !currentPage()) return false;
    if (fresh || !progress) progress = createRoomCheckpoint({ UI, save:saveGame, isCurrent, pageRequired:false,
      complete:(_current, commit) => commit(() => {
        saveFailed = false;
        UI.refresh(game);
        showResult();
        if (received.length) showRewardCardFeedback(UI.el?.ovBody, received,
          { mode:'page', token:supply, sceneSelector:'.entry-supply-strips', isCurrent });
        return true;
      }),
      renderRetry:({ saved, run, isCurrent:retryCurrent }) => {
        saveFailed = !saved;
        game.state = 'modal';
        setBagReturnHook(null);
        UI.showOverlay('随行补给', `<section class="entry-supply-retry"><p class="reward-notice" role="status">${saved
          ? '补给进度已保存，结果页面尚未恢复。重试只恢复页面，不会再次领取。'
          : '补给与已领取结果保留在当前对局，进度尚未保存，请重试。'}</p><button type="button" class="ov-btn ok" data-act="entrySupplyRetrySave">${saved ? '恢复补给页面' : '保存并恢复补给'}</button></section>`, 'page');
        currentPage = retryCurrent;
        UI.act('entrySupplyRetrySave', () => retryCurrent() ? run() : false);
      },
    });
    saving = true;
    try { return await progress.run(); }
    finally { saving = false; }
  };
  const finish = async () => {
    if (saveFailed && !await saveProgress({ fresh:false })) return false;
    return finishSavedInstant();
  };
  const showResult = (presentation = null) => {
    const complete = supply.taken.length === supply.cardIds.length;
    const previousBody = UI.el?.ovBody, retained = currentPage();
    const focus = captureRewardActionFocus(retained ? previousBody : null, { trackActiveElement:true });
    const position = presentation || (retained ? captureOverlayReturnState(previousBody.firstElementChild) : null);
    const reward = rewardSceneHTML({ className:`pg reward-v14 entry-reward-scene entry-supply-strips${complete ? ' reward-complete' : ''}`, title:'随行补给', source:'', rule:'', count:supply.cardIds.length - supply.taken.length,
      cards:cards().map((card, i) => card ? rewardCardUnitHTML({card,face:SDT.Cards.cardHTML(card),index:i,readAction:'clsEntryCard',className:supply.taken.includes(i)?'got':'',action:rewardClaimHTML({index:i,cardName:card.name,state:supply.taken.includes(i)?'received':'pending',actions:claimActions})}) : `<p class="reward-empty">${uiText("该职业补给暂不可用", "These class supplies are unavailable.")}</p>`).join(''),
      actions:`${complete ? rewardExitHTML('clsEntryContinue') : supply.cardIds.length - supply.taken.length > 1 ? `<button type="button" class="reward-secondary" data-act="entrySupplyTakeAll">${uiText('全部收下', 'Claim All')}</button>` : ''}${complete ? '' : `<div class="entry-supply-status" role="status" aria-live="polite"><b>${supply.taken.length} / ${supply.cardIds.length}</b></div>`}`,
      footer:`<button class="reward-bag" data-act="entrySupplyBag">${uiText('整理背包', 'Organize Backpack')}</button>${saveFailed ? `<button type="button" class="reward-bag" data-act="entrySupplyRetrySave">${uiText("重试保存", "Retry Save")}</button><p class="entry-save-warning" role="status">${uiText("补给进度尚未保存成功，请重试保存；暂勿刷新页面。", "Supply progress has not been saved. Retry saving before refreshing.")}</p>` : ''}${complete || !claimNotice ? '' : `<span class="reward-notice" role="status">${claimNotice}</span>`}`,
    });
    const html = eventSceneHTML({ tone:'entry', title:uiText('随行补给', 'Entry Supplies'),
      sub:uiText('收下两张职业卡后继续探索。', 'Claim both class cards to continue exploring.'),
      body:reward, showExit:false });
    if (!retained || !patchRewardScene(previousBody, SDT.Icons.rich(html))) UI.showOverlay('', html, 'page');
    const active = nodeActionBinding(game, UI, complete ? 'clsEntryContinue' : 'entrySupplyBag');
    const page = captureOverlayPage(UI), surface = page.root;
    const ownsPage = currentPage = () => isCurrent() && active() && page.matches();
    restoreOverlayReturnState(surface, position, { isCurrent:ownsPage });
    restoreRewardActionFocus(surface, focus, { claimActions:['entrySupplyTake'],
      returnActions:['clsEntryContinue','entrySupplyBag'] });
    setBagReturnHook(commit => {
      if (!isCurrent()) return false;
      return commit(() => {
        game.state = 'modal';
        const presentation = bagPresentation;
        bagPresentation = null;
        showResult(presentation);
        return true;
      });
    });
    UI.act('clsEntryContinue', () => { if (!saving && ownsPage() && supply.taken.length === supply.cardIds.length) return finish(); });
    UI.act('clsEntryCard', data => {
      if (saving || !ownsPage()) return;
      const index = Number(data.i), card = cards()[index];
      const source = /** @type {HTMLElement} */ (surface?.querySelector(`[data-act="clsEntryCard"][data-i="${index}"]`));
      if (card) UI.showCardZoom(card, { from:source, returnFocus:source, hideNote:true, presentation:'expedition',
        footer:rewardClaimHTML({index,cardName:card.name,state:supply.taken.includes(index)?'received':'pending',zoom:true,actions:claimActions}) });
    });
    UI.act('entrySupplyTake', data => { if (!saving && ownsPage()) return take(Number(data.i)); });
    UI.act('entrySupplyTakeAll', () => { if (!saving && ownsPage()) return take(); });
    UI.act('entrySupplyRetrySave', async () => {
      if (saving || !ownsPage()) return false;
      return saveProgress({ fresh:false });
    });
    UI.act('entrySupplyBag', () => {
      if (saving || !ownsPage()) return;
      /** @type {HTMLElement & {_closeCardZoom?: (immediate?: boolean) => void}} */ (document.getElementById('cardZoom'))?._closeCardZoom?.(true);
      bagPresentation = captureOverlayReturnState(surface);
      bagSlots.showBackpack();
    });
  };
  const take = async (index = null) => {
    if (index !== null && !Number.isInteger(index)) return;
    const received = claimEntrySupply(game, { findCard:id => SDT.Cards.all().find(card => card.id === id),
      canReceive:card => game.canReceiveCard ? game.canReceiveCard(card) : usedSlots() < bagCap(), newUid, index });
    if (!received.length) {
      /** @type {HTMLElement & {_closeCardZoom?: (immediate?: boolean) => void}} */ (document.getElementById('cardZoom'))?._closeCardZoom?.(true);
      claimNotice = '当前补给未领取，仍保留在入口。请整理背包后再试。';
      UI.log('[[icon:bag]] 当前补给未领取，请整理背包后再试', 'warn');
      showResult();
      return;
    }
    claimNotice = '';
    /** @type {HTMLElement & {_closeCardZoom?: (immediate?: boolean) => void}} */ (document.getElementById('cardZoom'))?._closeCardZoom?.(true);
    if (supply.taken.length === supply.cardIds.length) consumeCurrentCell();
    return saveProgress({ received });
  };
  // 进入本节点即展示待领卡牌；查看卡面和逐张收下仍由玩家操作。
  showResult();
  return saveProgress();
}
// 消耗区复原选牌（picks = 最多复原张数；done = 结束回调）
// 2026-09-09 老板实测：原文字行在整屏场景壳上看不清、也不显示卡面——改为真卡面网格，点卡即复原
// 需求 #12：消耗的装备不能在火堆复原（与道具一样）——列表里直接滤掉，不可选
export function openClassChoice(options = {}) { return requestClassChoicePage(options); }

export function openDoorModal(door, cellDef) {
  game.state = 'modal';
  game.discoveredPairs.add(door.pair);
  const target = game.layerData[door.toLayer] || { name: `第${door.toLayer + 1}层` };
  const targetEnglish = game.layerData[door.toLayer]?.nameEn || `Floor ${door.toLayer + 1}`;
  const shopOpen = () => cellDef?.type === 'shop' && !nodeContentEndedAt(game) && !game.visited?.[`${game.layerIdx},${game.trackPos}`];
  // 2026-09-09 需求 #13：只能在第三层（紧急撤离点）与第四层（终局撤离点）撤离——
  // 环间门不再提供撤离选项，只能向深处走
  nodeShell({
    tone: 'door', icon: '[[icon:door]]', title: translateGameText('层间门'),
    sub: door.reverse ? uiText('通过层间门返回上一层。', 'Use the gate to return to the previous floor.')
      : uiText('通过层间门进入下一层。换层前可以整理背包。', 'Use the gate to enter the next floor. You can organize your backpack first.'),
    body:
      nodeOpt('goDoor', uiText(`${door.reverse ? '返回' : '进入'}${target.name}`,
        `${door.reverse ? 'Return to' : 'Enter'} ${targetEnglish}`), '', 'ok', 'data-cancel="false"') +
      (shopOpen() ? nodeOpt('doorShop', uiText('查看补给站', 'Visit Supply Shop'),
        uiText('向层间门旁的商队补充卡牌。', 'Pick up cards from the traders by the gate.')) : ''),
    foot:`<button class="ov-btn" data-act="doorBag">${uiText('整理背包', 'Organize Backpack')}</button><button class="ov-btn" data-act="doorBack" data-cancel="true">${uiText('返回地图', 'Back to Map')}</button>`,
  });
  const active = altarPageBinding('goDoor');
  let entering = false;
  setBagReturnHook(commit => commit(() => openDoorModal(door, cellDef)));
  UI.act('doorBag', () => { if (active() && !entering) bagSlots.showBackpack(); });
  UI.act('doorBack', () => { if (!active() || entering) return; return finishInstant(); });
  UI.act('goDoor', () => {
    if (!active() || entering) return;
    entering = true;
    setBagReturnHook(null);
    const passage = showLayerPassage(game, game.layerIdx, door.toLayer);
    // The layer curtain already owns the handoff; do not stack the map-return veil.
    UI.hideOverlay({ immediate: true });
    UI.log(`通过层间门前往 <b>${target.name}</b>。`, 'sys');
    // 穿门换层走镜头补间（2026-09-27 二轮动效）：壁纸交叉溶解 + 相机滑入新环，不再硬切
    try { enterLayer(door.toLayer, door.arriveAt, { glideCam: true, endPreviousNode:true }); }
    catch (error) { passage?.dispose(); throw error; }
    SDT.Sound.sfx('layerEnter');
  });
  UI.act('doorShop', () => { if (active() && !entering && shopOpen()) openShop('door:' + door.pair); });
  UI.refresh(game);
}

// ---------- 第四层终局：祭坛格（弃3激活选奖励）→ 首脑格 → 终局撤离点 ----------
// 祭坛：弃掉背包 3 张牌激活后二选一奖励；集齐 2 枚员工通行证A碎片可不走弃牌直接换能力卡。
// 停留本格时可继续处理；前往下一节点后内容结束。首脑格必须先激活祭坛。
export function resumeNodeRestore() {
  const record = nodeRestoreAt(game);
  if (!record) return false;
  const done = record.source === 'altar-offering' ? (_completed, handoff = null) => {
    if (game.altarActivated && !game.altarRewardPending) return leaveAltar(handoff);
    return handoff ? handoff.commit(() => openAltarRitual()) : openAltarRitual();
  } : finishInstant;
  return openPocketRestore(record.total, done, {
    tone:'altar', icon:'[[icon:altar]]', title:uiText('祭坛回赠 · 复原', 'Altar Reward · Restoration'), restoreRecord:record,
  });
}

const altarMemoryRoom = createAltarMemoryRoom({
  game, UI,
  get Cards() { return SDT.Cards; },
  get Meta() { return SDT.Meta; },
  Sound:SDT.Sound, newUid, random:() => Random.random('loot', 'reward'), nodeShell, nodeOpt,
  saveProgress:saveAltarProgress, leave:() => leaveAltar(),
  openBag:() => bagSlots.showBackpack(), setBagReturnHook,
});

export function openAltarRitual(def) {
  if (game.altarSkipped) return finishInstant();
  if (nodeContentEndedAt(game)) return false;
  if (resumeNodeRestore()) return;
  game.state = 'modal';
  // 需求（2026-09-13 老板）：祭坛的选项和奖励只能选一次——激活后不再重复展示弃3/碎片等
  // 激活选项：奖励未领取时重进直接进回赠面板；奖励已领取则本格视为完全消耗
  if (game.altarActivated && game.altarRewardPending && !altarMemoryRoom.readRecord()) { openAltarReward(); return; }
  if (altarMemoryRoom.readRecord() || game.altarRules === 2 && !game.altarActivated) {
    return altarMemoryRoom.open();
  }
  if (game.altarActivated) {
    altarFeedback(() => UI.log(uiText('[[icon:altar]] 这座祭坛的仪式已经完成', '[[icon:altar]] This altar’s ritual is already complete.'), 'sys'));
    return leaveAltar();
  }
  const frags = game.fragments || 0;
  const fragmentChoice = altarFragmentChoiceAt(game);
  const fragmentCard = fragmentChoice && SDT.Cards.all().find(card => card.id === fragmentChoice.cardIds[0]);
  nodeShell({
    tone: 'altar', icon: '[[icon:altar]]', title: uiText('污染祭坛', 'Corrupted Altar'), exitAction:'altarLeave',
    sub: uiText('沉睡的祭坛等待你的献礼。', 'The dormant altar awaits your offering.'),
    body:encounterOpeningHTML('altar', { animate:claimEncounterOpening(game, 'altar') }) + altarRitualHTML({ fragments:frags, capacity:game.bagCapacityText?.() || `${usedSlots()}/${bagCap()} ${uiText('格', 'slots')}`,
      availableCards:sacrificeCards().length, hasItem:sacrificeCards('道具').length > 0,
      itemUsed:game.altarItemSacrificed, restorable:restorablePocketSummary().value,
      fragmentCardName:fragmentCard ? displayCardName(fragmentCard) : '', fragmentUnavailable:!!fragmentChoice && !fragmentCard }),
    foot:`<button class="ov-btn" data-act="altarBag">${uiText('整理背包', 'Manage Backpack')}</button>`,
  });
  const markActivated = () => {
    game.altarActivated = true;
    game.visited = game.visited || {};
    game.visited[game.layerIdx + ',' + game.trackPos] = 1;   // 激活成功才消耗本格
    altarFeedback(() => SDT.Sound.sfx('altarActivate'));
  };
  const active = altarPageBinding('altarOn3');
  const act = createRoomActions(UI, active);
  setBagReturnHook(commit => {
    if (game.altarActivated && !game.altarRewardPending && !nodeRestoreAt(game)) return false;
    return commit(() => openAltarRitual(def));
  });
  act('altarBag', () => { bagSlots.showBackpack(); });
  // 献祭道具复原（2026-09-10 需求）：1 张道具卡 → 从消耗区复原 2 张；
  // 每座祭坛限一次（2026-09-19 老板定版：真加一次性锁，标记随存档持久化）
  act('altarItemRestore', () => {
    if (game.altarActivated) return;
    if (game.altarItemSacrificed) { UI.log(uiText('[[icon:altar]] 这座祭坛的道具献祭已经受理过了', '[[icon:altar]] This altar has already accepted an Item offering.'), 'warn'); return; }
    if (!sacrificeCards('道具').length) { UI.log(uiText('[[icon:bag]] 背包里没有道具卡可供献祭', '[[icon:bag]] There are no Item cards in your backpack to offer.'), 'warn'); return; }
    const restorableN = restorablePocketSummary().value;
    if (!game.usedPocket.length || !restorableN) { UI.log(uiText('[[icon:bag]] 消耗区里没有可复原的卡牌——先去战斗吧', '[[icon:bag]] There are no cards eligible for restoration in the Spent Pile. Fight a battle first.'), 'warn'); return; }
    openBagSacrifice(1, (chosen, present) => {
      game.altarItemSacrificed = true;   // 确认献祭才上锁；取消献祭不上锁
      beginNodeRestore(game, { source:'altar-offering', picks:Math.min(2, restorableN) });
      // 祭坛道具路径的复原页跟祭坛身份，不落默认「营火休整」（同 openAltarReward 口径）
      return saveAltarProgress(ownsPage => {
        altarFeedback(() => SDT.Sound.sfx('altarOffer'));
        const name = esc(displayCardName(chosen[0].card));
        altarFeedback(() => UI.log(uiText(`[[icon:altar]] 献上道具【<b>${name}</b>】——从消耗区复原卡牌（本祭坛的道具献祭已用完）`,
          `[[icon:altar]] Offered <b>${name}</b>. Restore cards from your Spent Pile. This altar has used its Item offering.`), 'loot'));
        return present({destination:uiText('祭坛', 'Altar'),keepPage:true},()=>resumeNodeRestore(),ownsPage);
      });
    }, () => openAltarRitual(def), '道具');
  });
  act('altarOn3', () => {
    if (game.altarActivated) return;
    if (sacrificeCards().length < 3) { UI.log(uiText('[[icon:bag]] 背包卡牌不足 3 张，无法激活祭坛', '[[icon:bag]] You need 3 eligible backpack cards to activate the altar.'), 'warn'); return; }
    openBagSacrifice(3, (chosen, present) => {
      markActivated();
      game.altarRewardPending = true;
      return saveAltarProgress(ownsPage => {
        const names = chosen.map(o => esc(displayCardName(o.card)));
        altarFeedback(() => UI.log(uiText(`[[icon:altar]] 献上 ${names.map(name => `【${name}】`).join('')}——<b>祭坛苏醒了</b>，请选择一项奖励`,
          `[[icon:altar]] Offered ${names.join(', ')}. <b>The altar has awakened.</b> Choose one reward.`), 'loot'));
        return present({destination:uiText('祭坛', 'Altar'),activate:true,keepPage:true},()=>openAltarReward(),ownsPage);
      });
    }, () => openAltarRitual(def));
  });
  act('altarFragHero', async () => {
    if (game.altarActivated || (game.fragments || 0) < 2) return;
    // 2026-09-10 留言 #30：职业缺失/英雄池为空时此前只写一条侧边日志就 return——
    // 玩家点了按钮界面毫无变化，看起来像「碎片无法激活」。改为弹窗明示，碎片原样保留。
    const pool = game.myClass ? SDT.Cards.classPool(game.myClass).filter(c => c.type === '能力卡') : [];
    const characterId = game.characterId || characterFor(game.myClass)?.id || game.myClass;
    const choice = reserveAltarFragmentChoice(game, { characterId,
      drawCard:() => pool.length ? pool[Math.floor(Random.random('loot', 'reward') * pool.length)] : null });
    const card = choice && SDT.Cards.all().find(item => item.id === choice.cardIds[0]);
    if (!choice || !card) {
      nodeShell({
        tone: 'altar', icon: '[[icon:altar]]', title: uiText('碎片兑换 · 暂不可用', 'Fragment Exchange · Unavailable'),
        sub: choice ? uiText('本次兑换卡牌暂不可用，原选择与碎片继续保留。', 'The exchange card is currently unavailable. Your choice and fragments are retained.')
          : uiText(`${game.myClass ? '【' + esc(game.myClass) + '】职业目前没有可兑换的能力卡' : '还没有选定职业'}——员工通行证A碎片已原样保留（现有 ${(game.fragments || 0)} 枚）`,
            `${game.myClass ? `No Ability card is available for ${esc(translateGameText(game.myClass))}.` : 'No class is selected.'} You still have ${game.fragments || 0} Employee Pass A fragments.`),
        body: nodeOpt('altarFragBack', uiText('返回祭坛', 'Back to Altar'), uiText('换个方式激活，或留着碎片以后再兑', 'Activate the altar another way or keep the fragments for later'), '', 'data-cancel="default"'),
      });
      const backActive = altarPageBinding('altarFragBack');
      UI.act('altarFragBack', () => { if (backActive()) openAltarRitual(def); });
      altarFeedback(() => UI.refresh(game));
      return false;
    }
    if (choice.taken !== null) return leaveAltar();
    // 先发牌、后扣碎片：背包满时发卡会被拒收（现场播报），不能白扣 2 枚碎片
    const previous = new Set(game.ownedCards);
    const received = claimResourceReward(choice, 0, () => grantEventCard(card,{silent:true}),
      () => game.ownedCards.some(entry => !previous.has(entry) && entry.card?.id === card.id));
    if (!received) {
      await saveAltarProgress(() => {
        openAltarRitual(def);
        const button = UI.el?.ovBody?.querySelector('[data-act="altarFragHero"] .choice-detail');
        if (button) button.textContent = uiText(`本次兑换「${card.name}」已保存；整理背包后可继续，仍持有 ${game.fragments || 0} 枚碎片。`,
          `Exchange for “${displayCardName(card)}” saved. Make room in your backpack to continue. You still have ${game.fragments || 0} fragments.`);
        return true;
      });
      return false;
    }
    game.fragments = (game.fragments || 0) - 2;
    markActivated();
    if (game.chainMove) altarFeedback(() => cancelLegacyChainMove());
    return saveAltarProgress(ownsPage => {
      altarFeedback(() => UI.log(uiText(`[[icon:gem]] 献上 2 枚员工通行证A碎片（剩 ${game.fragments}）——获得本职业能力卡【<b>${esc(card.name)}</b>】；<b>祭坛苏醒了</b>`,
        `[[icon:gem]] Offered 2 Employee Pass A fragments (${game.fragments} left) and received the Ability card <b>${esc(displayCardName(card))}</b>. <b>The altar has awakened.</b>`), 'loot'));
      return afterOutcomeFeedback(UI.el?.ovBody,{kind:'activate',compact:false,blocking:true,
        cost:uiText('员工通行证A碎片 −2', 'Employee Pass A Fragments −2'),isCurrent:ownsPage},()=>{
        UI.showCardReward(card,uiText('祭坛碎片兑换', 'Altar Fragment Exchange'));
        return closeAltarPage();
      });
    });
  });
  act('altarLeave', leaveAltar);
  UI.refresh(game);
}

// 激活后的奖励二选一（弃 3 张已支付）。奖励只能领取一次：进入即置待领标记，
// 领取消耗标记；关闭面板仍可在当前地点继续，前往下一节点后未领内容作废。
function openAltarReward() {
  if (nodeContentEndedAt(game)) return false;
  altarFeedback(() => SDT.Sound.sfx('altarReward'));
  game.state = 'modal';
  game.altarRewardPending = true;
  // 2026-09-10 留言 #33：消耗区没有可复原卡牌（或全是不可复原的道具/装备）时，
  // 选项①要如实标注——否则选了它只会看到空列表，感觉「无法复原」
  const pocketSummary = restorablePocketSummary();
  const restorableN = pocketSummary.value;
  nodeShell({
    tone: 'altar', icon: '[[icon:altar]]', title: uiText('祭坛回赠 · 二选一', 'Altar Reward · Choose One'), exitAction:'altarRewardLeave',
    sub: uiText('祭坛已苏醒。', 'The altar has awakened.'),
    body:altarRewardHTML({ capacity:game.bagCapacityText?.() || `${usedSlots()}/${bagCap()} ${uiText('格', 'slots')}`, restorable:restorableN, restorableText:pocketSummary.display }),
  });
  const active = altarPageBinding('altarRewardLeave');
  const act = createRoomActions(UI, active);
  act('altarRewardRestore', async () => {
    if (!game.altarRewardPending || !restorableN) return;
    const record = beginNodeRestore(game, { source:'altar-reward', picks:Math.min(3, restorableN) });
    if (!record) return;
    game.altarRewardPending = false;   // 选择已锁定，未用完的次数由节点复原记录接管。
    return saveAltarProgress(ownsPage => {
      altarFeedback(() => UI.log(uiText(`[[icon:heart]] 祭坛回赠：回复 <b>${record.hpGain}</b> 点生命（${game.hp}/${game.maxHp}）`,
        `[[icon:heart]] Altar reward: Restored <b>${record.hpGain}</b> HP (${game.hp}/${game.maxHp}).`), 'heal'));
      return afterOutcomeFeedback(UI.el?.ovBody,{kind:'heal',hpBefore:record.hpBefore,hpAfter:record.hpAfter,
        maxHp:game.maxHp,source:uiText('祭坛回赠', 'Altar Reward'),blocking:true,isCurrent:ownsPage},()=>resumeNodeRestore());
    });
  });
  act('altarRewardLoot', () => {
    if (!game.altarRewardPending) return;
    const legend = SDT.Cards.all().filter(c => c.rarity === '传说' && SDT.Cards.isRandomObtainable(c));
    const equips = SDT.Cards.all().filter(c => c.type === '装备' && SDT.Cards.isRandomObtainable(c));
    const legendPick = legend.length ? legend[Math.floor(Random.random('loot', 'reward') * legend.length)] : null;
    // 同一奖励内不得重复（2026-09-13 老板口径）：传说装备卡（骷髅王剑/混沌之眼等）同时
    // 属于两个池，两池各自随机时会把同一张牌发两次；装备池里排掉已发的那张再抽
    const restEquips = equips.filter(c => !legendPick || (c.id !== legendPick.id && c.name !== legendPick.name));
    const equipPick = restEquips.length ? restEquips[Math.floor(Random.random('loot', 'reward') * restEquips.length)] : null;
    const key = `${game.layerIdx},${game.trackPos}`, previous = game.nodeChestRewards?.[key];
    const runOwner = game.discoveredPairs, slotOwner = getActiveSlot(), mapOwner = game.layerData;
    game.altarRewardPending = false;   // 选择已确定，待领卡牌由持久化领奖页接管。
    let opened = false;
    try { opened = openFixedRewardsOnCell([legendPick, equipPick], '祭坛回赠 · 传说卡与装备卡') === true; }
    catch { /* 已建立的待领奖励仍由节点保存协议承接。 */ }
    if (!opened && game.discoveredPairs === runOwner && getActiveSlot() === slotOwner && game.layerData === mapOwner
      && `${game.layerIdx},${game.trackPos}` === key
      && (!game.nodeChestRewards?.[key] || game.nodeChestRewards[key] === previous)) {
      game.altarRewardPending = true;
      if (active()) openAltarReward();
    }
  });
  act('altarRewardLeave', leaveAltar);
  UI.refresh(game);
}

// 首脑格：激活祭坛或通过指南针绕过仪式后开放，胜利后终局撤离点放行。
export function openBossGate() {
  if (nodeContentEndedAt(game)) return false;
  game.state = 'modal';
  setBagReturnHook(null);
  UI.hideOverlay();
  if (!game.altarActivated && !game.altarSkipped) {
    nodeShell({ tone:'battle', asset:'scene-battle-bg', icon:'[[icon:skull]]', title:'祭坛未激活',
      sub:bossAltarRequirement(game),
      foot:`<button class="ov-btn" data-act="bossGateLockedBack" data-cancel="true">${uiText("返回地图", "Back to Map")}</button>`,
    });
    const active = altarPageBinding('bossGateLockedBack');
    UI.act('bossGateLockedBack', () => {
      if (!active()) return;
      return finishInstant();
    });
    UI.refresh(game);
    return;
  }
  const rules = MAP.rules;
  nodeShell({ tone:'battle', asset:'scene-battle-bg', icon:'[[icon:skull]]', title:'首脑迎战',
    sub:uiText(`首脑战使用独立牌库：开战前整理并选择 ${rules.bossDeckSize} 张招式、装备或能力卡，不足时全部编入；另加入 ${rules.starterSha} 张初始攻击。背包其余卡牌不会消失。`, `The boss battle uses a separate deck. Choose up to ${rules.bossDeckSize} Technique, Equipment, or Ability cards. You also get ${rules.starterSha} Basic Attacks. The rest of your cards stay in your backpack.`),
    body:encounterOpeningHTML('boss', { animate:claimEncounterOpening(game, 'boss') }) + nodeOpt('bossGateFight','继续迎战',uiText(`起手抽 ${rules.battleStartDraw} 张，每回合抽 ${rules.battleTurnDraw} 张，手牌上限 ${rules.battleHandMax} 张。请先检查随身卡牌。`, `Draw ${rules.battleStartDraw} cards to start and ${rules.battleTurnDraw} each turn. Your hand holds up to ${rules.battleHandMax} cards. Check your loadout before starting.`), 'ok') +
      `<p class="reward-notice">${uiText("先看敌方意图，高伤回合先用护盾、护甲或格挡减伤；对方有防护或元素庇幕时，如有破甲牌，可施加破甲再集中攻击。", "Check enemy intents. Guard against heavy attacks with shields, armor, or block. Use Armor Break against protected targets before committing your attacks.")}</p>`,
    foot:`<button class="ov-btn" data-act="bossGateBag">${uiText("整理背包", "Organize Backpack")}</button><button class="ov-btn" data-act="bossGateBack" data-cancel="default">${uiText("返回地图", "Back to Map")}</button>`,
  });
  const active = altarPageBinding('bossGateFight');
  let entering = false;
  const act = createRoomActions(UI, () => active() && !entering);
  setBagReturnHook(commit => commit(openBossGate));
  act('bossGateBag', () => { bagSlots.showBackpack(); });
  act('bossGateBack', () => finishInstant());
  act('bossGateFight', () => {
    entering = true;
    setBagReturnHook(null);
    return enterNode('boss', () => {
      // 本层只抽取一次首脑；重进和读档沿用 bossPlan。
      if (game.bossPlan == null) game.bossPlan = Math.floor(Random.random('boss', 'enemy') * MAP.altar.bosses.length);
      const b = MAP.altar.bosses[game.bossPlan % MAP.altar.bosses.length];
      const bossFoe = scaledEnemy(b);
      bossFoe.boss = true;
      return startBattle(game, bossFoe, { isBoss:true, name:b.name });
    }, openBossGate);
  });
  UI.refresh(game);
}

function sacrificeCards(filterType) { return game.ownedCards.filter(owned => canSacrificeCard(owned, filterType)); }

// 背包献祭选卡器：确认 n 张后回调；紧急撤离由后续事务统一支付。
// onCancel：取消时的回流（缺省回祭坛面板）
function openBagSacrifice(n, done, onCancel, filterType, { emergency = false, deferPayment = false } = {}) {
  game.state = 'modal';
  const sel = new Set();
  const back = onCancel || (() => openAltarRitual(curLayer()?.logical?.[game.trackPos]?.def));
  let eligible = [];
  const slotId = getActiveSlot(), seed = game.seed, runToken = game.discoveredPairs, map = game.layerData;
  const layerIdx = game.layerIdx, trackPos = game.trackPos;
  const current = () => getActiveSlot() === slotId && game.seed === seed && game.discoveredPairs === runToken &&
    game.layerData === map && game.layerIdx === layerIdx && game.trackPos === trackPos;
  let finished = false;
  let hand = null;
  const render = () => {
    if (finished || !current()) return;
    const scrollTop = hand?.scrollTop ?? 0;
    game.state = 'modal';
    eligible = sacrificeCards(filterType);
    const allowed = new Set(eligible.map(owned => owned.uid));
    for (const uid of sel) if (!allowed.has(uid)) sel.delete(uid);
    // 2026-09-10 留言 #31/#32：原文字行看不清也看不到卡面——改为真卡面网格（口径同火堆复原），
    // 点卡选中/取消，选中卡挂黄铜图钉角标
    const view = sacrificeSelectionView({ cards:eligible, selectedUids:sel, required:n, filterType, emergency,
      cardHTML:(card, size) => SDT.Cards.cardHTML(card, size) });
    UI.showOverlay(view.title, view.html, view.mode);
    setBagReturnHook(commit => !finished && current() ? commit(render) : false);
    // 重绘会替换滚动容器；只延续本次选牌的位置，新会话从顶部开始。
    hand = UI.el?.ovBody?.querySelector('.sac-hand');
    if (hand) hand.scrollTop = scrollTop;
    syncSacrificeSelection(UI.el.ovBody, { selectedUids:sel, required:n });
    const active = altarPageBinding('sacConfirm');
    const act = createRoomActions(UI, () => !finished && active());
    act('sacPick', (d) => {
      const uid = readCardInstanceUid(d);
      const o = eligible.find(x => x.uid === uid);
      if (!o || !game.ownedCards.includes(o) || !canSacrificeCard(o, filterType)) return;
      if (sel.has(o.uid)) sel.delete(o.uid);
      else if (sel.size < n) sel.add(o.uid);
      Sfx.tick();
      syncSacrificeSelection(UI.el.ovBody, { selectedUids:sel, required:n });
    });
    act('sacCancel', () => {
      finished = true; setBagReturnHook(null); UI.hideOverlay(); back();
    });
    act('sacConfirm', () => {
      const chosen = eligible.filter(o => sel.has(o.uid) && game.ownedCards.includes(o) && canSacrificeCard(o, filterType));
      if (chosen.length !== n) { render(); return; }
      finished = true;
      setBagReturnHook(null);
      // 紧急撤离与整理快照同次支付；普通祭坛献祭仍在确认时生效。
      if (!deferPayment) game.ownedCards = game.ownedCards.filter(o => !sel.has(o.uid));
      const body = UI.el?.ovBody;
      const present = (options, next, ownsPage = () => current() && active()) => afterOutcomeFeedback(body,{...options,kind:'sacrifice',compact:false,
        blocking:true,surface:body,cards:chosen.map(entry=>entry.card),
        cardHTML:card=>SDT.Cards.cardHTML(card,'sm'),isCurrent:ownsPage},()=>{
        if (!options.keepPage) UI.hideOverlay(); return next();
      });
      return done(chosen,present);
    });
  };
  render();
}

// 撤离点弹窗（四层定版：只能在第三层紧急撤离、第四层击败首脑后终局撤离）
//   第三层紧急撤离点：献祭 3 张卡牌后撤离；
//   第四层终局撤离点：击败首脑后无条件撤离（未击败则锁定）。
export { emergencyExitPaymentState };

let emergencyEventLifecycle;

export function openEmergencyModal() {
  game.state = 'modal';
  // 随身币不随撤离带回（Item 18 / 离局清零）——撤离面板显式提醒未花掉的币（2026-09-19 审计 D-2）
  const coinHint = game.coins > 0
    ? `<p class="ov-note">[[icon:coin]] 撤离时，剩余 <b class="gold">${game.coins}</b> 金币将清零。</p>`
    : '';
  const def = curLayer()?.logical?.[game.trackPos]?.def;
  const isEmergency = def && def.type === 'emergencyExit';
  if (isEmergency) {
    const eventFlow = emergencyEventLifecycle ||= createEventLifecycle({
      game, UI, saveGame, nodeShell, nodeOpt, setBagReturnHook,
      captureRunContext:() => captureBattleContext(game, getActiveSlot),
    });
    const current = eventFlow.beginRequest();
    if (!current) return;
    const bindEventPage = () => {
      const active = eventFlow.eventPageBinding('stayHere', current);
      setBagReturnHook(commit => current() ? commit(openEmergencyModal) : false);
      UI.act('emergencyReturn', () => active() ? eventFlow.closeEventFlow() : false);
      UI.act('stayHere', () => active() ? eventFlow.closeEventFlow() : false);
      UI.act('emergencyBag', () => { if (active()) bagSlots.showBackpack(); });
      return active;
    };
    // 第三层 · 紧急撤离点（旧档在第 1/2/4 层生成的撤离点一律停用）
    if (game.layerIdx !== 2) {
      eventFlow.eventNodeShell(emergencyExitScene({ locked:true, available:sacrificeCards().length, coins:game.coins }), current);
      bindEventPage();
      UI.refresh(game);
      return;
    }
    eventFlow.eventNodeShell(emergencyExitScene({ available:sacrificeCards().length, coins:game.coins }), current);
    const active = bindEventPage();
    UI.act('payExit', () => {
      if (!active()) return;
      if (!emergencyExitPaymentState(sacrificeCards().length).canPay) {
        UI.log('[[icon:cross]] 背包卡牌不足 3 张，无法支付紧急撤离的代价', 'warn');
        SDT.Sound.sfx('error');
        return;
      }
      setBagReturnHook(null);
      UI.hideOverlay();
      openBagSacrifice(3, (chosen, present) => {
        return doExtract({ sacrificeUids:chosen.map(entry => entry.uid),
          beforeReveal:()=>present({destination:'撤离信标',keepPage:true},()=>true) });
      }, () => openEmergencyModal(), undefined, { emergency:true, deferPayment:true });
    });
    UI.refresh(game);
    return;
  }
  // 第四层 · 终局撤离点：击败首脑后无条件撤离
  if (game.bossKilled) {
    nodeShell({
      tone: 'exit', icon: '[[icon:exit]]', title: '终局撤离点',
      sub: '已击败首脑，可以直接撤离。',
      body:
        coinHint +
        nodeOpt('payExit', '立即撤离', '带回物资并整理入库。', 'ok', 'data-cancel="false"') +
        nodeOpt('stayHere', '返回地图', '', '', 'data-cancel="true"'),
    });
  } else {
    nodeShell({
      tone: 'exit', icon: '[[icon:lock]]', title: '终局撤离点',
      sub: '击败第四层的首脑后即可撤离。',
      body: nodeOpt('stayHere', '返回地图', '', '', 'data-cancel="true"'),
    });
  }
  const active = altarPageBinding('stayHere');
  UI.act('payExit', () => {
    if (!active() || !game.bossKilled) return;
    SDT.Sound.sfx('extractionConfirm');
    UI.log('启动撤离信标，准备返回基地', 'sys');
    UI.hideOverlay();
    return doExtract();
  });
  UI.act('stayHere', () => { if (!active()) return; UI.hideOverlay(); game.state = 'idle'; UI.refresh(game); });
  UI.refresh(game);
}

// 撤离成功 → 「整理入库」交互：把背包中的物品放回仓库（不入库的会丢失）。
// 「初始攻击」为初始牌不可入库；木材/口粮自动入库；消耗区逐张 1/3 概率保留（散失的不复原）。
const extractionCardChoices = pending => (pending?.remainingCards || [])
  .filter(stack => stack.card.type === '资源')
  .map(stack => ({ ...stack, card: { ...stack.card } }));
let extractLeft = null;   // 待整理的卡牌堆 [{card, count}]（撤离整理页暂存）
let extractionStarting = false;
let extractViewRevision = 0;

export function resumeExtraction(pending) {
  const checked = validatePendingExtraction(pending);
  if (!checked.ok) return checked;
  game.pendingExtraction = pending;
  game.extractionPending = false;
  game.runActive = true;
  game.state = 'modal';
  extractLeft = extractionCardChoices(pending);
  renderExtractStash();
  return { ok: true };
}

/** @param {{beforeReveal?:()=>unknown|Promise<unknown>, sacrificeUids?:(string|number)[]}} [options] */
export async function doExtract({beforeReveal, sacrificeUids} = {}) {
  if (!game.runActive || game.pendingExtraction || extractionStarting) return false;
  const payment = sacrificeUids?.slice();
  const startedFromSlot = getActiveSlot();
  const seed = game.seed, runToken = game.discoveredPairs, map = game.layerData;
  const layerIdx = game.layerIdx, trackPos = game.trackPos;
  const sameRun = () => getActiveSlot() === startedFromSlot && game.runActive && game.seed === seed
    && game.discoveredPairs === runToken && game.layerData === map && game.layerIdx === layerIdx && game.trackPos === trackPos;
  const page = captureOverlayPage(UI), mayClear = page.hidden || page.closing;
  const ownsPage = () => sameRun() && page.matches({ allowCleared:mayClear });
  const continuing = game.extractionPending && typeof game.extractionPending === 'object';
  extractionStarting = true;
  let pendingToken;
  try {
  // 撤离前先落盘（09-27 撤离保存失败修复）：saveGame 只在部分节点结算时触发——
  // 低血速通路线（跳搜刮点、直奔撤离点）可全程零存档，begin 的 readCurrent 读到
  // 不存在的 RUN_KEY 报「版本或结构无效」→ extractRetry 重试页每按一次都重复失败，
  // 玩家被锁死在撤离页。首次预存失败不能拿旧快照与当前内存混合提交；
  // 已有 token 表示此前预存成功，事务重试须沿用它（此时 saveGame 会拒写）。
  if (!continuing) {
    const saved = await saveRunCheckpoint(saveGame);
    if (!ownsPage()) return false;
    if (startedFromSlot && !saved) {
      UI.log(uiText('[[icon:cross]] 撤离前进度未保存，整理尚未开始；请检查存档错误并重试',
        '[[icon:cross]] Could not save before extraction. Sorting has not started. Check your save and try again.'), 'warn');
      showExtractionRetry(false, payment);
      return false;
    }
  }
  const initialIdentity = startedFromSlot ? RunStorage.readIdentity(startedFromSlot) : null;
  pendingToken = continuing
    ? /** @type {{slotId:number,runId:string}} */ (game.extractionPending) : { slotId: startedFromSlot, runId: initialIdentity?.ok ? initialIdentity.value.runId : null };
  game.extractionPending = pendingToken;
  game.state = 'modal';
    const started = await extractionCommands.begin({ sacrificeUids:payment });
    if (game.extractionPending !== pendingToken || !sameRun()) return false;
    if (!started.ok) {
      if (pendingToken.slotId !== startedFromSlot ||
          (pendingToken.runId && started.runId && pendingToken.runId !== started.runId)) return false;
      pendingToken.runId ||= started.runId || null;
      if (!ownsPage()) return false;
      UI.log(uiText(`[[icon:cross]] 撤离整理尚未保存：${started.message || started.code}，可重试`,
        `[[icon:cross]] Extraction sorting was not saved. ${extractionSaveFailure(started)}`), 'warn');
      showExtractionRetry(true, payment);
      return false;
    }
    if (getActiveSlot() !== startedFromSlot) return false;
    if (pendingToken.slotId !== startedFromSlot || (pendingToken.runId && pendingToken.runId !== started.value.runId)) return false;
    if (startedFromSlot) {
      const identity = RunStorage.readIdentity(startedFromSlot);
      if (!identity.ok || identity.value.runId !== started.value.runId) return false;
    }
    game.extractionPending = false;
    game.pendingExtraction = started.value;
    game.runActive = true;
    if (!ownsPage()) return true;
    // Payment and extraction already have their persisted receipt before this visual pause.
    if (payment?.length) UI.log(uiText('[[icon:crystal]] 献祭了 3 张卡牌——紧急信标充能完毕', '[[icon:crystal]] Sacrificed 3 cards. The emergency beacon is charged.'), 'sys');
    if (beforeReveal) { await beforeReveal(); if (!ownsPage()) return true; }
    SDT.Sound.sfx('extractionSuccess');
    SDT.Sound.music('title');
    const { totalPocketCount } = started.value;
    const pocket = extractionPocketOutcome(started.value, SDT.Base.isSha);
    if (totalPocketCount > 0) {
      UI.log(uiText(
        `[[icon:pocket]] 撤离结算：消耗区 <b>${totalPocketCount}</b> 张逐张以 1/3 概率结算；实际带回 ${pocket.keptCount} 张待复原，丢失 ${pocket.lostCount} 张${pocket.ruleLost ? `（含 ${pocket.ruleLost} 张不符合带出条件）` : ''}`,
        `[[icon:pocket]] Extraction: <b>${totalPocketCount}</b> cards in the Spent Pile, each with a one-in-three recovery chance. Brought back for restoration: ${pocket.keptCount}. Lost: ${pocket.lostCount}${pocket.ruleLost ? ` (${pocket.ruleLost} were ineligible)` : ''}.`,
      ), 'sys');
    }
    extractLeft = extractionCardChoices(started.value);
    renderExtractStash();
    return true;
  } catch (error) {
    if (!pendingToken || game.extractionPending !== pendingToken || !ownsPage()) return false;
    UI.log(uiText(`[[icon:cross]] 撤离整理保存遇到错误：${error?.message || error}，请重试`,
      '[[icon:cross]] Could not save extraction sorting. Try again.'), 'warn');
    showExtractionRetry(true, payment);
    return false;
  } finally {
    extractionStarting = false;
  }
}

/** @param {boolean} [checkpointSaved] @param {(string|number)[]} [sacrificeUids] */
function showExtractionRetry(checkpointSaved = true, sacrificeUids = undefined) {
  game.state = 'modal';
  const message = checkpointSaved ? uiText(
    `<p>撤离结算尚未确认，请重试恢复同一笔撤离。</p><p class="ov-note">[[icon:info]] 撤离前的完整行装已保存。重新进入时，尚未成交会保留原卡牌；已成交会继续整理${sacrificeUids?.length ? '，不会再次献祭' : ''}。</p>`,
    `<p>Extraction has not been confirmed. Retry to resume this extraction.</p><p class="ov-note">[[icon:info]] Your full pre-extraction loadout was saved. Reopening keeps the original cards if extraction is still pending or resumes sorting if it was committed.${sacrificeUids?.length ? ' You will not sacrifice cards twice.' : ''}</p>`,
  ) : uiText(
    `<p>撤离前的进度未保存，整理尚未开始${sacrificeUids?.length ? '，所选卡牌尚未献祭' : ''}。请检查存储空间或档位冲突后重试。</p><p class="ov-note">[[icon:info]] 此时退出会回到上一次成功保存的位置。</p>`,
    `<p>Could not save before extraction. Sorting has not started.${sacrificeUids?.length ? ' The selected cards were not sacrificed.' : ''} Check storage space and slot conflicts before retrying.</p><p class="ov-note">[[icon:info]] Leaving now returns you to the last successful save.</p>`,
  );
  UI.showOverlay('', `<div class="pg hub"><h2>${uiText('撤离结算待恢复', 'Extraction Recovery Pending')}</h2>${message}<button class="ov-btn ok" data-act="extractRetry">${uiText('重试撤离整理', 'Retry Extraction Sorting')}</button></div>`, 'page');
  const active = altarPageBinding('extractRetry');
  UI.act('extractRetry', () => { if (!active()) return; UI.hideOverlay(); return doExtract({ sacrificeUids }); });
}

function extractionFinishSignature() {
  const pending = game.pendingExtraction;
  return JSON.stringify([getActiveSlot(), pending?.runId, pending?.requestSeq, pending?.sourceIdentityVersion,
    pending?.remainingCards?.map(s => [pending.sourceIdentityVersion === 1 ? extractionSourceKey(s) : s.card.id ?? null, s.card.name, s.count])]);
}

function extractionSaveFailure(result) {
  const chinese = result.message || result.code || '请重试';
  if (gameLanguage() !== 'en') return chinese;
  if (result.code === 'STALE_REVISION') return 'The save changed. Retry to load the current sorting state.';
  if (result.code === 'REQUEST_PENDING') return 'Retry the pending transaction before making another selection.';
  return 'Check your save and try again.';
}

function renderExtractStash(notice = '', finishSignature = null, presentation = null) {
  const B = SDT.Base;
  const viewRevision = ++extractViewRevision;
  const viewSlot = getActiveSlot();
  const viewRunId = game.pendingExtraction?.runId;
  let surface = null, updating = false;
  const stillThisView = (finished = false) => viewRevision === extractViewRevision && getActiveSlot() === viewSlot && !UI.el?.overlay?.hidden &&
    (!surface || UI.el?.ovBody?.querySelector('#exMain') === surface) &&
    (game.pendingExtraction?.runId === viewRunId || (finished && !game.runActive && !game.pendingExtraction));
  const pending = game.pendingExtraction;
  const pendingCardSelections = extractionCommands.pendingCardSelection(viewRunId, viewSlot) || [];
  const pendingDepositCount = pendingCardSelections.reduce((count, selection) => count + selection.count, 0);
  const recoveryNotice = pendingDepositCount ? uiText(
    `上次入库尚待确认：${pendingCardSelections.map(selection => `${selection.name} ×${selection.count}`).join('、')}。请重试这笔入库后继续整理。`,
    `Previous deposit still pending: ${pendingCardSelections.map(selection => `${translateGameText(selection.name)} ×${selection.count}`).join(', ')}. Retry that deposit before continuing.`,
  ) : '';
  const pocket = extractionPocketOutcome(pending, B.isSha);
  const receipt = buildExtractionReceipt({ game, pending, isSha: B.isSha, xpMul: MODES[game.mode]?.xpMul || 1 });
  const broughtByName = new Map();
  for (const o of game.ownedCards) {
    if (o.brought) broughtByName.set(o.card.name, (broughtByName.get(o.card.name) || 0) + 1);
  }
  const room = Math.max(0, B.stashRoom());
  const totalLeft = extractLeft.reduce((n, s) => n + s.count, 0);
  game.state = 'done';
  _set_cardPageOpen(false); // Esc cannot bypass the explicit finish-and-loss action.
  const stashHTML = extractionStashHTML({
    remainingCards: extractLeft, savedCards: receipt.savedCards, keptPocket: pocket.keptCards,
    pocketKept: pocket.keptCount, pocketLost: pocket.lostCount, pocketRuleLost: pocket.ruleLost,
    wood: receipt.netTake.wood, rations: receipt.netTake.rations,
    stashUsed: B.stashUsed(), stashCap: B.stashCap(), room, coins: game.coins,
    shaN: game.ownedCards.filter(o => B.isSha(o.card)).length, starterSha: MAP.rules.starterSha,
    otherN: game.inventory.filter(i => i.name !== '木材' && i.name !== '口粮').reduce((n, i) => n + i.count, 0),
    broughtByName, sourceIdentityVersion: pending.sourceIdentityVersion, cardHTML: (card, size) => SDT.Cards.cardHTML(card, size),
    rarityOf: card => SDT.Cards.rarityOf?.(card) || card.rarity,
    resourceOnly:pending.resourceOnly === true, notice:notice || recoveryNotice, confirmFinish: finishSignature !== null, pendingDepositCount,
  });
  const liveStash = /** @type {HTMLElement} */ (UI.el?.ovBody?.querySelector('#exMain'));
  if (liveStash?.dataset.extractionRunId === viewRunId && !UI.el.overlay.hidden
    && !UI.el.overlay.classList.contains('closing')) {
    updateExtractionStash(liveStash, SDT.Icons.rich(stashHTML));
    surface = liveStash;
  } else {
    UI.showOverlay('', stashHTML, 'page');
    surface = UI.el?.ovBody?.querySelector('#exMain') || null;
  }
  if (surface) surface.dataset.extractionRunId = viewRunId;
  restoreOverlayReturnState(surface, presentation, { isCurrent:stillThisView });
  if (pendingDepositCount) surface?.querySelector('button[data-act=exRetryStash]')?.focus({ preventScroll:true });
  else if (finishSignature !== null) surface?.querySelector('button[data-act=exCancelFinish]')?.focus({ preventScroll:true });
  const inspect = stacks => d => {
    if (!stillThisView() || updating) return;
    const card = stacks[Number(d.i)]?.card;
    if (card) UI.showCardZoom?.(card, { hideNote: true, presentation: 'expedition' });
  };
  UI.act('exInspect', inspect(extractLeft));
  UI.act('exSavedInspect', inspect(receipt.savedCards));
  UI.act('exPocketInspect', inspect(pocket.keptCards));
  const setSaving = (message = uiText('正在保存入库选择…', 'Saving your deposit selection…')) => {
    updating = true;
    surface?.setAttribute('aria-busy', 'true');
    const status = surface?.querySelector('.exr-notice');
    if (status) status.textContent = message;
  };
  const saveCards = async (selections, label) => {
    if (!stillThisView() || updating || !selections.length) return;
    const beforeSave = captureOverlayReturnState(surface);
    setSaving();
    let saved;
    try { saved = await extractionCommands.updateCards(selections, viewRunId, viewSlot); }
    catch (error) { saved = { ok: false, message: error?.message || String(error) }; }
    if (!stillThisView()) return;
    if (!saved.ok) {
      const detail = extractionSaveFailure(saved);
      UI.log(uiText(`[[icon:cross]] ${label}未保存：${detail}，可重试`, `[[icon:cross]] ${label} was not saved. ${detail}`), 'warn');
      renderExtractStash(uiText(`入库尚未保存：${detail}。原选择仍保留。`, `The deposit was not saved. Your selection was kept. ${detail}`), null, beforeSave);
      return;
    }
    if (saved.count) {
      SDT.Sound.sfx('stashDeposit');
      const room = B.stashRoom();
      UI.log(uiText(`[[icon:archive]] ${label}：<b>${saved.count}</b> 张已放入仓库（仓库余 ${room} 格）`,
        `[[icon:archive]] ${label}: <b>${saved.count}</b> stored in the warehouse (${room} slots free).`), 'loot');
    }
    extractLeft = extractionCardChoices(saved.value);
    // Deposits may remove/reindex rows; retain reading position without focusing another card.
    renderExtractStash(saved.count ? uiText(`已入库 ${saved.count} 张，选择已保存。`, `Cards stored: ${saved.count}. Your selection was saved.`) : uiText('没有卡牌入库，请根据当前仓库空位重新选择。', 'No cards were stored. Review the available warehouse space and choose again.'), null,
      saved.count ? { ...beforeSave, focus:null } : beforeSave);
  };
  const selectionFor = (stack, count) => ({ name:stack.card.name, count,
    ...(pending.sourceIdentityVersion === 1 ? { sourceKey:extractionSourceKey(stack) } : {}) });
  const canChooseDeposit = () => stillThisView() && !updating && !pendingDepositCount;
  UI.act('exRetryStash', () => pendingDepositCount ? saveCards(pendingCardSelections, uiText('上次入库', 'Previous Deposit')) : false);
  UI.act('exStash', d => {
    if (!canChooseDeposit()) return;
    const s = extractLeft[Number(d.i)];
    const take = s ? Math.min(s.count, Math.max(0, B.stashRoom())) : 0;
    if (take) return saveCards([selectionFor(s, take)], uiText(`【${esc(s.card.name)}】入库`, `Store ${esc(displayCardName(s.card))}`));
  });
  UI.act('exAll', () => {
    if (!canChooseDeposit() || totalLeft > B.stashRoom()) return;
    return saveCards(extractLeft.map(s => selectionFor(s, s.count)), uiText('全部入库', 'Store All'));
  });
  const storeOrderedCards = (ordered, label) => {
    if (!canChooseDeposit()) return;
    let left = B.stashRoom();
    const selections = [];
    for (const s of ordered) {
      if (left <= 0) break;
      const take = Math.min(s.count, left);
      selections.push(selectionFor(s, take));
      left -= take;
    }
    return saveCards(selections, label);
  };
  UI.act('exSmart', () => storeOrderedCards(
    extractLeft.slice().sort((a, b) => SDT.Cards.sellPrice(b.card) - SDT.Cards.sellPrice(a.card)), uiText('按估值入库', 'Store by Value')));
  UI.act('exRarity', () => storeOrderedCards(extractLeft.slice().sort((a, b) =>
    extractionRarityRank(b.card, card => SDT.Cards.rarityOf?.(card) || card.rarity)
      - extractionRarityRank(a.card, card => SDT.Cards.rarityOf?.(card) || card.rarity)), uiText('按稀有度入库', 'Store by Rarity')));
  const finish = async () => {
    if (!canChooseDeposit()) return;
    const pendingAtFinish = game.pendingExtraction;
    const isFinalExit = curLayer()?.logical?.[game.trackPos]?.def?.type === 'exit';
    const endingCharacter = isFinalExit ? (game.characterId || game.myClass) : null;
    const beforeSave = captureOverlayReturnState(surface);
    setSaving(uiText('正在保存整理结果…', 'Saving your results…'));
    let saved;
    try { saved = await extractionCommands.finish(viewRunId, viewSlot); }
    catch (error) { saved = { ok: false, message: error?.message || String(error) }; }
    if (!stillThisView(true)) return;
    if (!saved.ok) {
      const detail = extractionSaveFailure(saved);
      UI.log(uiText(`[[icon:cross]] 整理完成未保存：${detail}，可重试`, `[[icon:cross]] Sorting results were not saved. ${detail}`), 'warn');
      renderExtractStash(uiText(`完成整理尚未保存：${detail}。已入库的卡牌仍保留。`, `Sorting results were not saved. Cards already stored were kept. ${detail}`), null, beforeSave);
      return;
    }
    const finalReceipt = saved.receipt || saved.value?.output?.receipt ||
      buildExtractionReceipt({ game, pending: pendingAtFinish, isSha: B.isSha, xpMul: MODES[game.mode]?.xpMul || 1 });
    showExtractDone(finalReceipt, endingCharacter);
  };
  UI.act('exFinish', () => {
    if (!canChooseDeposit() || finishSignature !== null) return;
    extractLeft = extractionCardChoices(game.pendingExtraction);
    if (!extractLeft.length) return finish();
    renderExtractStash('', extractionFinishSignature(), captureOverlayReturnState(surface));
  });
  UI.act('exCancelFinish', () => {
    if (!canChooseDeposit() || finishSignature === null) return;
    extractLeft = extractionCardChoices(game.pendingExtraction);
    renderExtractStash('', null, captureOverlayReturnState(surface));
    /** @type {HTMLButtonElement} */ (UI.el?.ovBody?.querySelector('[data-act=exFinish]'))?.focus({ preventScroll:true });
  });
  UI.act('exConfirmFinish', () => {
    if (!canChooseDeposit() || finishSignature === null) return;
    if (finishSignature !== extractionFinishSignature()) {
      extractLeft = extractionCardChoices(game.pendingExtraction);
      renderExtractStash(uiText('待入库卡牌已变化，请重新确认。', 'The cards awaiting storage have changed. Review your selection and confirm again.'), null, captureOverlayReturnState(surface));
      return;
    }
    return finish();
  });
}

// 整理完成 → 撤离结算 → 返回基地
// 2026-10-03 老板（SYS-02）：clear 突出「击破首脑+本局关键收获」短收束，extract 突出「安全撤离」；
// 主体文案随结局区分，数字（行动/用时/净带回/散失/首探经验）一律读回执字段。
function showExtractDone(receipt, endingCharacter) {
  const B = SDT.Base;
  const r = receipt && typeof receipt === 'object' ? receipt : {};
  const net = r.netTake || {};
  game.extractionPending = false;
  extractLeft = null;
  // 跑局记录改读同一回执：结局/层/行动/时长以回执为准（SYS-02 唯一事实源）
  SDT.Agent?.recorder?.recordRun(r.outcome || (game.bossKilled ? 'clear' : 'extract'),
    { receipt, savedCards: Array.isArray(r.savedCards) ? r.savedCards : [] });
  const wasClear = r.outcome === 'clear';
  UI.log(uiText(
    `<b>[[icon:exit]] ${wasClear ? '首脑突破，撤离成功！' : '撤离成功！'}</b>共 ${esc(r.actions ?? 0)} 次行动；` +
      `运回基地：木材×${esc(net.wood ?? 0)}、口粮×${esc(net.rations ?? 0)}，本局入库 ${esc(net.cardsStashed ?? 0)} 张（仓库现有 ${B.stashUsed()}/${B.stashCap()} 张）`,
    `<b>[[icon:exit]] ${wasClear ? 'Boss defeated. Extraction successful!' : 'Extraction successful!'}</b> Actions: ${esc(r.actions ?? 0)}. ` +
      `Returned to base: Wood ×${esc(net.wood ?? 0)}, Rations ×${esc(net.rations ?? 0)}. Cards stored this run: ${esc(net.cardsStashed ?? 0)} (${B.stashUsed()}/${B.stashCap()} occupied).`,
  ), 'ok');
  SDT.Sound.music('success');
  UI.showOverlay('', extractionDoneHTML({
    receipt: r, stashUsed: B.stashUsed(), stashCap: B.stashCap(),
    collectionCount: Object.keys(B.data.collection).length, baseCoins: B.data.coins,
    hp: game.hp, maxHp: game.maxHp, cardHTML: (card, size) => SDT.Cards.cardHTML(card, size),
    rarityOf: card => SDT.Cards.rarityOf?.(card) || card.rarity,
  }), 'page');
  const doneSurface = UI.el?.ovBody?.querySelector('#exDone');
  const doneSlot = getActiveSlot(), doneBaseSlot = B.slot;
  const doneContext = captureBattleContext(game, getActiveSlot);
  const doneCurrent = () => doneContext() && getActiveSlot() === doneSlot && SDT.Base === B && B.slot === doneBaseSlot &&
    !game.runActive && !game.pendingExtraction && doneSurface?.isConnected && !UI.el?.overlay?.hidden &&
    !UI.el?.overlay?.classList?.contains('closing') && UI.el?.ovBody?.querySelector('#exDone') === doneSurface;
  const playSettlementMotion = () => {
    if (!doneCurrent()) return;
    if (wasClear) altarFeedback(() => SDT.Sound.sfx('runClear'));
    playExtractionCinematic(doneSurface).catch(error => console.warn('撤离演出未完成', error));
  };
  UI.act('exDoneInspect', d => {
    if (!doneCurrent()) return;
    const card = r.savedCards?.[Number(d.i)]?.card;
    if (card) UI.showCardZoom?.(card, { hideNote: true, presentation: 'expedition' });
  });
  bindSettlementActions({ UI, isCurrent:doneCurrent, actions:{ goBase:() => openBaseHub('deploy') } });
  if (doneSurface) {
    if (wasClear && r.layersReached === 4 && r.bossKilled === true && endingCharacter) {
      playMapEnding(endingCharacter, { onDone:playSettlementMotion });
    } else playSettlementMotion();
  }
  UI.refresh(game);
}
