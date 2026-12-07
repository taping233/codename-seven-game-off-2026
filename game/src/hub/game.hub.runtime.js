import { characterFor } from '../core/characters.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { displayCardBackName } from '../ui/achievement-gallery.js';
import { gameLanguage, translateGameText, uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';
const SDT = window.SDT;
const UI = window.SDT.UI;
import { esc } from '../core/shared.js';
import { createOperationNotice } from '../ui/operation-notice.js';
import { MAP } from '../run/game.session.js';
import { game, getActiveSlot, setLobby, startNewGame } from '../run/game.session.js';
import { Sfx, configureCardNavigation, _set_cardPageOpen } from './game.cardslib.js';
import { readBase } from './base.commands.js';
import { selectSkin, stackKeyOf } from './collection.commands.js';
import { homeErrorMessage } from './command-errors.js';
import { createHubPreparationAdapter } from './game.hub.preparation-ports.js';
import '../../css/base-camp-rework.css';
import { presentHub, bindHubBrowse, restoreHubFocus, runHubOperation, createHubOperationScope } from './hub.presentation.js';
import { afterOutcomeFeedback } from '../ui/outcome-feedback.js';
import { bindWarehouse, clearWarehouseFilters, focusWarehouseForCharacter } from './hub.warehouse.js';
import { resourceStripHTML } from './hub.materials.js';
import { bindArchiveV3, isArchiveView, refreshArchiveBacks, selectArchiveBack, selectAchievementReward } from './hub.archive-v3.js';
import { runRewardClaim } from './hub.reward-feedback.js';
import { courtyardV3HTML, mountCourtyardV3 } from './hub.courtyard-v3.js';
import '../../css/base-panel-layout.css';
import { baseChapterShellHTML, baseRoomTitles } from './hub.navigation-v7.js';
import { bindBasePageMotionV7, animateBaseModeChangeV12 } from './base-page-motion-v7.js';
import { createTradeShopState, tradeShopV5HTML, bindTradeShopV5 } from './hub.trade-shop-v5.js';
import { bindPersonnel, setPersonnelGroup, setPersonnelSection, personnelViewKey, personnelPageKey, personnelBackTarget, upgradePetFromPersonnel } from './hub.personnel.js';
import { bindBaseMotion } from './base-motion-v4.js';
import { selectFacility } from './hub.facilities.js';
import { openBaseAchievementGallery } from './hub.achievement-gallery.js';
import { cancelPendingPageEntries } from '../ui/page-entry-cancellation.js';
import { runPageLoading } from '../ui/page-loading.js';
import { slots, homeRequestId } from './game.hub.bridge.js';
import { hubDeployHTML, openDepartPrep, setDeployPick } from './game.hub.depart.js';
import { hubStashHTML, openStashCardView, hubUpgradeHTML, hubClassesHTML, hubAchHTML } from './game.hub.pages.js';
import { hubShopStock } from './hub-shop-stock.js';
slots.renderHub = renderHub;   // 切片经桥回调重绘（勿直接 import 壳，contracts 拒环）
let preparationFeature = null;
const disposePreparation = () => preparationFeature?.dispose();

let hubTab = 'deploy';
let lastMotionView = '';
let hubRenderRevision = 0;
let hubCollectionView = 'cards';
let achievementReturn = 'cards';
let achievementTarget;
let tradeState = createTradeShopState();
let disposeTrade = () => {}, disposePersonnel = () => {};
let personnelInteractionHost = null;
let hubStashView = 'cards';
let hubPersonView = 'wu';
let disposeCourtyard = () => {};
const hubScroll = new Map();
const hubFocus = new Map();
let hubBrowseSlot = null;
let zoomFocusObserver = null;
const hubNotice = createOperationNotice();
const notice = (text, type = 'ok') => {
  const plain = document.createElement('template'); plain.innerHTML = String(text);
  return hubNotice.set(plain.content.textContent || '', type);
};
preparationFeature = createHubPreparationAdapter({
  SDT, UI,
  returnToBase: ({ isCurrent = () => true, commit = render => render() } = {}) => {
    if (!isCurrent()) return false;
    return commit(() => {
      const previousTab = hubTab;
      hubTab = 'deploy';
      try {
        const result = renderHub({ preservePreparation:true });
        if (result === false) hubTab = previousTab;
        return result;
      } catch (error) { hubTab = previousTab; throw error; }
    });
  },
  applyPicks: setDeployPick,
  openDeparture: ({ isCurrent = () => true } = {}) => isCurrent() ? openDepartPrep({ isCurrent }) : false,
});
  function openBaseHub(tab) {
    hubNotice.clear();
    if (hubBrowseSlot !== getActiveSlot()) {
      hubBrowseSlot = getActiveSlot();
      hubScroll.clear();
      hubFocus.clear();
      achievementReturn = 'cards';
      tradeState = createTradeShopState();
    }
    disposePreparation();
    game.state = 'modal';
    _set_cardPageOpen(true);
    setLobby(true);           // 基地也属于非对局界面：隐藏左侧栏
    hubTab = tab === 'home' ? 'deploy' : (tab || 'deploy');
    SDT.Sound.music('base');   // 基地氛围
    SDT.Art.hydrateSelectedSkins(SDT.Base.data.appearance?.selectedSkins);
    const openedBase = SDT.Base, openedSlot = openedBase.slot;
    Promise.resolve().then(() => SDT.Meta.checkUnlocks()).catch(() => {
      if (SDT.Base === openedBase && openedBase.slot === openedSlot) UI.log(uiText('成就进度检查未完成，可重新进入基地重试。', 'Could not check achievement progress. Reenter the base to try again.'), 'warn');
    });
    return renderHub();
  }

  function openDepartureFromBase() {
    const root = document.getElementById('hubMain'), revision = hubRenderRevision;
    const page = captureOverlayPage(UI);
    const base = SDT.Base, slot = getActiveSlot();
    return openDepartPrep({ isCurrent:() => hubRenderRevision === revision &&
      SDT.Base === base && base.slot === slot && getActiveSlot() === slot && document.getElementById('hubMain') === root &&
      !!root && root.dataset.page === 'deploy' && page.matches({ includeRevision:false })
      && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing') });
  }

  function renderHomeScene() { return false; }

  function hubBackTarget() {
    if (hubTab === 'classes') return personnelBackTarget();
    if (hubTab === 'stash' && hubStashView === 'pocket') return { action:'warehouseMain', label:uiText('返回仓库', 'Back to Warehouse') };
    if (hubTab === 'ach' && hubCollectionView !== 'cards') {
      if (hubCollectionView === 'classes') return { action:'rewardMain', label:uiText('返回奖励', 'Back to Rewards') };
      return { action:'archiveMain', label:uiText('返回收藏室', 'Back to Collection') };
    }
    return null;
  }

  function renderHub({ preservePreparation = false } = {}) {
    const renderRevision = ++hubRenderRevision;
    const previousPage = /** @type {HTMLElement} */ (document.querySelector('#hubMain .hub-page'));
    if (previousPage) hubScroll.set(previousPage.dataset.view, previousPage.scrollTop);
    const focused = document.activeElement?.closest?.('#hubMain [data-act], #hubMain [data-browser-key]');
    const currentFocus = focused ? { .../** @type {HTMLElement} */ (focused).dataset } : null;
    if (currentFocus && previousPage) hubFocus.set(previousPage.dataset.view, currentFocus);
    disposeCourtyard(); disposeCourtyard = () => {};
    disposeTrade(); disposeTrade = () => {};
    const B = SDT.Base;
    const M = SDT.Meta;
    const shopGoods = hubTab === 'shop' ? hubShopStock(B, SDT.Cards) : [];
    _set_cardPageOpen(true);      // Hub 页面：Esc / 点击背景可关闭
    // 页签切换时才播放入场动画（页内操作重渲染不闪）
    const viewKey = `${hubTab}/${hubTab === 'stash' ? hubStashView : hubTab === 'classes' ? `${hubPersonView}/${personnelViewKey()}` : hubTab === 'ach' ? hubCollectionView : hubTab === 'shop' ? tradeState.mode : ''}`;
    const motionViewKey = hubTab === 'classes' ? `classes/${personnelPageKey()}` : viewKey;
    const tabChanged = lastMotionView !== motionViewKey;
    lastMotionView = motionViewKey;
    const renderContext = M.hubRewardSummary({ collection:hubTab === 'ach' && hubCollectionView === 'classes' });
    if (hubTab === 'ach' && hubCollectionView === 'achievements') {
      zoomFocusObserver?.disconnect();
      disposePreparation();
      const slotId = B.slot, generation = B._selectionGeneration;
      const medalId = achievementTarget;
      achievementTarget = undefined;
      const isCurrent = () => hubRenderRevision === renderRevision && SDT.Base === B
        && B.slot === slotId && B._selectionGeneration === generation;
      return runPageLoading({ title:uiText('成就陈列室', 'Achievement Gallery'), detail:uiText('正在准备成就陈列室', 'Preparing the Achievement Gallery'),
        open:() => isCurrent() && openBaseAchievementGallery({
          ui:UI, base:B, meta:M, cards:SDT.Cards, medalId, isCurrent,
          onBack:() => { hubCollectionView = achievementReturn; return renderHub(); },
          onReward:id => {
            selectAchievementReward(id, B);
            hubCollectionView = 'rewards';
            return renderHub();
          },
        }),
      });
    }
    const body = hubTab === 'deploy' ? hubDeployHTML(renderContext, hubPersonView)
      : hubTab === 'stash' ? hubStashHTML(hubStashView)
      : hubTab === 'shop' ? tradeShopV5HTML({ base:B, cards:SDT.Cards, art:SDT.Art, goods:shopGoods, state:tradeState })
      : hubTab === 'upgrade' ? hubUpgradeHTML()
      : hubTab === 'classes' ? hubClassesHTML(hubPersonView)
      : hubTab === 'courtyard' ? courtyardV3HTML({ fishing:!!B.slot })
      : hubAchHTML(hubCollectionView, renderContext);
    presentHub(UI, baseChapterShellHTML({
      tab:hubTab, slot:getActiveSlot(), base:B, back:hubBackTarget(),
      viewKey, motionViewKey, tabChanged, body,
      notice:hubNotice.html({ className:`camp-notice${hubNotice.tone === 'warn' ? ' warning' : ''}`, tag:'div', keepEmpty:true }),
    }), SDT.Icons, hubTab);
    if (!preservePreparation) disposePreparation();
    const root = document.getElementById('hubMain'), slotId = B.slot, baseGeneration = B._selectionGeneration;
    const hubPage = captureOverlayPage(UI);
    const currentHub = () => hubRenderRevision === renderRevision && SDT.Base === B && B.slot === slotId && B._selectionGeneration === baseGeneration &&
      !!root && document.getElementById('hubMain') === root && hubPage.matches({ includeRevision:false })
      && !UI.el?.overlay?.hidden && !UI.el?.overlay?.classList.contains('closing');
    const hubAct = (name, action) => UI.act(name, (...args) => {
      if (!currentHub()) return;
      return action(...args);
    });
    let restoreSettled = null;
    const hubScope = createHubOperationScope({ isCurrent:currentHub, notice,
      log:(message, tone) => UI.log(message, tone),
      onSettled:() => {
        const cleanup = restoreSettled;
        restoreSettled = null;
        cleanup?.();
      },
    });
    const hubWrite = (name, action) => hubAct(name, (...args) => hubScope.run(() => action(...args), {
      controls:document.querySelectorAll(name === 'claimAch' || name === 'claimColl'
        ? '#hubMain [data-act="claimAch"], #hubMain [data-act="claimColl"]'
        : `#hubMain [data-act="${name}"], #cardZoom .cz-foot [data-act="${name}"]`),
    }));
    const hubUI = { act: hubAct, isCurrent: currentHub, showCardZoom: (...args) => UI.showCardZoom(...args), log: /** @param {Parameters<typeof UI.log>} args */ (...args) => UI.log(...args) };
    const page = document.querySelector('#hubMain .hub-page');
    if (page) {
      const top = hubScroll.get(viewKey) || 0;
      // A newly mounted page already starts at the top.
      if (page === previousPage || top !== 0) page.scrollTop = top;
      bindHubBrowse(document.getElementById('hubMain'), hubScroll, hubFocus);
      bindBasePageMotionV7(document.getElementById('hubMain'), { changed:tabChanged });
    }
    zoomFocusObserver?.disconnect();
    zoomFocusObserver = restoreHubFocus(viewKey, hubFocus);
    hubAct('hubTab', (d) => {
      const next = d.tab === 'home' ? 'deploy' : d.tab;
      if (typeof next !== 'string' || !Object.hasOwn(baseRoomTitles, next)) return;
      if (hubTab !== 'deploy' && next !== 'deploy' && next !== hubTab) return;
      /** @type {HTMLElement & {_closeCardZoom?: (immediate?: boolean) => void}} */ (document.getElementById('cardZoom'))?._closeCardZoom?.(true);
      if (next === 'shop' && ['buy', 'sell'].includes(d.tradeMode)) tradeState.mode = d.tradeMode;
      if (next === 'shop' && d.tradeKey) {
        tradeState.category = '';
        if (tradeState.mode === 'buy') tradeState.goodKey = d.tradeKey;
        else tradeState.sellKey = d.tradeKey;
      }
      if (next === hubTab && !d.view && !d.group && !d.character && !d.section && !d.facility && !d.tradeMode && !d.tradeKey) return;
      if (next === 'stash' && hubTab === 'deploy' && !d.character) { if (!d.view) hubStashView = 'cards'; clearWarehouseFilters(); }
      if (d.view && next === 'stash') { hubStashView = d.view; if (d.view === 'cards') { if (d.character) focusWarehouseForCharacter(d.character); else clearWarehouseFilters(); } }
      if (next === 'ach') {
        if (d.view === 'achievements') achievementReturn = hubTab === 'ach' ? hubCollectionView : 'cards';
        hubCollectionView = isArchiveView(d.view) ? d.view : 'cards';
      }
      if (d.character && next === 'classes') hubPersonView = characterFor(d.character)?.id || hubPersonView;

      if (next === 'classes' && !d.group && !d.character && !d.section) { setPersonnelGroup('people'); setPersonnelSection('profile'); }
      if (d.group && next === 'classes') setPersonnelGroup(d.group);
      if (d.section && next === 'classes') setPersonnelSection(d.section);
      if (d.facility && next === 'upgrade') selectFacility(d.facility);
      hubNotice.clear();
      if (next !== hubTab) SDT.Sound.sfx('navigate');
      hubTab = next;
      renderHub();
    });
    hubAct('hubStashView', (d) => {
      if (!['cards', 'pocket'].includes(d.view) || d.view === hubStashView) return;
      hubStashView = d.view;
      SDT.Sound.sfx('navigate');
      renderHub();
    });
    hubAct('hubHome', () => { hubTab = 'deploy'; renderHub(); });
    hubAct('hubCollectionView', (d) => {
      if (!isArchiveView(d.view)) return;
      if (d.view === hubCollectionView && !(d.view === 'backs' && d.id)) return;
      if (d.view === 'backs' && d.id) selectArchiveBack(d.id, B, SDT.Cards);
      SDT.Sound.sfx('navigate');
      if (d.view === 'achievements') achievementReturn = hubCollectionView;
      hubCollectionView = d.view;
      renderHub();
    });
    hubAct('warehouseMain', () => { hubStashView = 'cards'; SDT.Sound.sfx('navigate'); renderHub(); });
    hubAct('rewardMain', () => { hubCollectionView = 'rewards'; renderHub(); });
    hubAct('archiveLocate', ({ id }) => {
      if (hubTab !== 'ach' || hubCollectionView !== 'backs') return;
      achievementReturn = hubCollectionView;
      achievementTarget = id;
      hubCollectionView = 'achievements';
      return renderHub();
    });
    hubAct('archiveMain', () => { hubCollectionView = 'cards'; SDT.Sound.sfx('navigate'); renderHub(); });
    hubAct('hubPersonView', (d) => {
      const character = characterFor(d.character);
      if (!character || character.id === hubPersonView) return;
      hubPersonView = character.id;
      SDT.Sound.sfx('navigate');
      renderHub();
    });
    hubAct('openPreparation', () => openPreparationPanel());
    hubWrite('selectCharacterSkin', (d) => {
      const read = readBase(slotId);
      if (!read.ok) { notice(homeErrorMessage(read), 'warn'); return false; }
      return runHubOperation({
        scope:hubScope, throwCommandErrors:true,
        run: () => selectSkin({ slotId, requestId: homeRequestId('skin'), expectedRevision: read.revision }, { characterId: d.character, skinId: d.skin }),
        isCurrent:currentHub, notice, pending:uiText('正在保存人物外观…', 'Saving character appearance…'),
        success:result => result.ok && result.value.assetFallback ? uiText('外观已保存，当前使用默认立绘。', 'Appearance saved. The default portrait is in use.') : uiText('人物外观已保存。', 'Character appearance saved.'),
        failure:result => (gameLanguage() !== 'en' && result && !result.ok ? result.message : '') || uiText('人物外观未保存，请重试。', 'Could not save character appearance. Try again.'),
        refresh:renderHub,
      });
    });
    hubWrite('selMode', (d) => {
      const previousMode = B.data.selMode;
      return runHubOperation({
        scope:hubScope, throwCommandErrors:true, run:() => B.selectMode(d.mode), isCurrent:currentHub, notice, pending:uiText('正在保存出征玩法…', 'Saving expedition mode…'),
        failure:result => result && result.ok === false && result.code === 'INVALID_MODE'
          ? uiText('请选择现有出征玩法。', 'Choose a supported expedition mode.')
          : uiText('玩法未保存，请重试。', 'Could not save the expedition mode. Try again.'),
        refreshOnFailure:true,
        refresh:() => { renderHub(); if (B.data.selMode !== previousMode) animateBaseModeChangeV12(document.getElementById('hubMain'), previousMode); },
      });
    });
    hubAct('nestDeploy', () => { SDT.Nest.openNestPrep(); });
    hubAct('deploy', () => { openDepartPrep(); });
    hubWrite('upBag', () => {
      const before = B.bagCap(), wood = MAP.rules.bagUpgradeWood;
      return runHubOperation({
        scope:hubScope, throwCommandErrors:true, run:() => B.upgradeBag(), isCurrent:currentHub, notice, pending:uiText('正在保存背包扩建…', 'Saving backpack upgrade…'),
        success:() => uiText(`背包 ${before} → ${B.bagCap()} 格 · 木材 −${wood}`, `Backpack: ${before} → ${B.bagCap()} slots · Wood −${wood}`),
        failure:() => before >= MAP.rules.bagMax ? uiText('出征背包已达容量上限。', 'The expedition backpack is already at maximum capacity.')
          : B.data.wood < wood ? uiText(`还需 ${wood - B.data.wood} 木材，补充后可扩建。`, `Need ${wood - B.data.wood} more Wood to upgrade.`)
          : uiText('背包扩建未保存，请重试。', 'Could not save the backpack upgrade. Try again.'),
        onSuccess:() => {
          void Promise.resolve().then(() => M.checkUnlocks()).catch(() => {});
          Sfx.ding();
          UI.log(uiText(`[[icon:bag]] 背包扩建完成：容量 <b>${B.bagCap()}</b> 格（- [[icon:wood]]×${wood}）`, `[[icon:bag]] Backpack upgraded: <b>${B.bagCap()}</b> slots (Wood −${wood})`), 'ok');
        },
        refresh:renderHub,
      });
    });
    hubWrite('upPet', d => upgradePetFromPersonnel({ base:SDT.Base, id:d.id, notice, sound:Sfx, ui:UI, meta:SDT.Meta, refresh:renderHub, isCurrent:currentHub, scope:hubScope }));
    hubWrite('selPet', (d) => {
      const pet = B.petById(d.id);
      return runHubOperation({
        scope:hubScope, throwCommandErrors:true, run:() => B.setPet(d.id), isCurrent:currentHub, notice, pending:uiText('正在保存携带伙伴…', 'Saving active companion…'),
        success:() => uiText(`已携带「${pet.name}」 · 安全格 ${B.safeCap()} 格`, `Equipped ${translateGameText(pet.name)} · ${B.safeCap()} safe slots`),
        failure:uiText('伙伴选择未保存，请重试。', 'Could not save the active companion. Try again.'),
        onSuccess:() => {
          Sfx.ding();
          UI.log(uiText(`[[icon:paw]] 已携带伙伴<b>「${esc(pet.name)}」</b>：${esc(pet.desc)} · 安全格 <b>${B.safeCap()}</b> 格`, `[[icon:paw]] Equipped <b>${esc(translateGameText(pet.name))}</b>: ${esc(translateGameText(pet.desc))} · <b>${B.safeCap()}</b> safe slots`), 'ok');
        },
        refresh:renderHub,
      });
    });
    hubWrite('upStash', () => {
      const before = B.stashCap(), wood = MAP.rules.stashUpgradeWood;
      const runes = before >= (MAP.rules.stashRuneSlotFrom || 50) ? (MAP.rules.stashRuneSlotCost || 2) : 0;
      const cost = `${uiText('木材', 'Wood')} −${wood}${runes ? ` · ${uiText('符文', 'Runes')} −${runes}` : ''}`;
      return runHubOperation({
        scope:hubScope, throwCommandErrors:true, run:() => B.upgradeStash(), isCurrent:currentHub, notice, pending:uiText('正在保存仓库扩建…', 'Saving warehouse upgrade…'),
        success:() => uiText(`仓库 ${before} → ${B.stashCap()} 格 · ${cost}`, `Warehouse: ${before} → ${B.stashCap()} slots · ${cost}`),
        failure:() => before >= MAP.rules.stashMax ? uiText('基地仓库已达容量上限。', 'The warehouse is already at maximum capacity.')
          : B.data.wood < wood ? uiText(`还需 ${wood - B.data.wood} 木材，补充后可扩建。`, `Need ${wood - B.data.wood} more Wood to upgrade.`)
          : (B.data.runes?.length || 0) < runes ? uiText(`还需 ${runes - (B.data.runes?.length || 0)} 符文，补充后可扩建。`, `Need ${runes - (B.data.runes?.length || 0)} more Runes to upgrade.`)
          : uiText('仓库扩建未保存，请重试。', 'Could not save the warehouse upgrade. Try again.'),
        onSuccess:() => {
          Sfx.ding();
          UI.log(uiText(`[[icon:archive]] 仓库扩建完成：容量 <b>${B.stashCap()}</b> 格（${cost}）`, `[[icon:archive]] Warehouse upgraded: <b>${B.stashCap()}</b> slots (${cost})`), 'ok');
        },
        refresh:renderHub,
      });
    });
    hubWrite('restoreCard', async (d) => {
      const zoom = /** @type {import('../ui/ui.dom.types.js').CardZoomElement} */ (document.getElementById('cardZoom'));
      const currentRestore = () => currentHub() && !!zoom && document.getElementById('cardZoom') === zoom && !zoom.classList.contains('cz-out');
      if (!currentRestore()) return false;
      const warn = message => { notice(message, 'warn'); UI.log(message, 'warn'); return false; };
      const candidates = d.stackKey ? B.data.pocket.filter(stack => stackKeyOf(stack) === d.stackKey)
        : d.name ? B.data.pocket.filter(stack => stack.card.name === d.name) : [B.data.pocket[+d.i]].filter(Boolean);
      if (candidates.length !== 1) return warn(uiText('待复原库存已变化，请重新选择卡牌。', 'Recoverable stock changed. Select a card again.'));
      const index = B.data.pocket.indexOf(candidates[0]);
      const stack = B.data.pocket[index];
      if (!stack) return;
      if (d.count && Number(d.count) !== (stack.count || 1)) return warn(uiText('待复原数量已变化，请重新选择卡牌。', 'The recoverable quantity changed. Select the card again.'));
      const restoreCount = stack.count || 1, restoreCost = B.pocketKeyCost(stack);
      const restoredCards = Array.from({length:restoreCount},()=>({...stack.card}));
      const button = /** @type {HTMLButtonElement} */ (zoom.querySelector('[data-act="restoreCard"]'));
      const label = button?.textContent;
      const markSaved = hubScope.captureCommit();
      restoreSettled = () => { if (currentRestore()) zoom._refreshCardZoomBrowse?.(); };
      if (button) button.textContent = uiText('复原中…', 'Recovering…');
      zoom._refreshCardZoomBrowse?.();
      let r;
      try {
        r = await B.restore(index);
        if (r === true || r === 'sha') markSaved?.();
      }
      finally {
        if (currentRestore() && button?.isConnected) {
          button.textContent = label;
        }
      }
      if (!currentHub()) return r === true || r === 'sha';
      const detailCurrent = currentRestore();
      if (r === 'full') return warn(uiText(`仓库容量不足（${B.stashUsed()}/${B.stashCap()} 张），先卖出或扩建仓库。`, `Warehouse full (${B.stashUsed()}/${B.stashCap()}). Sell cards or upgrade the warehouse first.`));
      if (r && /** @type {typeof r & {why?:string,cost?:number}} */ (r).why === 'nokey') return warn(uiText(`钥匙不足：复原需要 ${/** @type {typeof r & {cost?:number}} */ (r).cost} 把，现有 ${B.keyCount ? B.keyCount() : 0} 把。`, `Not enough keys: recovery needs ${/** @type {typeof r & {cost?:number}} */ (r).cost}; you have ${B.keyCount ? B.keyCount() : 0}.`));
      if (r !== true && r !== 'sha') return warn(uiText('卡牌复原未保存，请重试。', 'Could not save card recovery. Try again.'));
      if (detailCurrent) zoom._closeCardZoom?.(true);
      if (r === true) {
        notice(uiText(`复原${stack.card.name} ×${restoreCount} · 钥匙 −${restoreCost}`, `Recovered ${displayCardName(stack.card)} ×${restoreCount} · Keys −${restoreCost}`));
        Sfx.ding(); UI.log(uiText(`[[icon:key]] 消耗 <b>${restoreCost}</b> 把钥匙，${restoreCount} 张卡牌已复原，回到卡牌仓库`, `[[icon:key]] Used <b>${restoreCost}</b> keys. Recovered ${restoreCount} cards to the warehouse.`), 'ok');
      } else { notice(uiText('初始攻击已处理，每局自动携带', 'Basic Attack is provided automatically on each expedition.')); UI.log(uiText('[[icon:cards]] 初始牌「初始攻击」无需入库——每局自动携带，已直接消耗', '[[icon:cards]] Basic Attack is provided automatically on each expedition. No warehouse slot was used.'), 'dim'); }
      const finishRestore = () => {
        if (!currentHub()) return;
        if (!refreshWarehouse?.(true)) renderHub();
      };
      if (!detailCurrent) {
        finishRestore();
        return true;
      }
      if (r === true) {
        await afterOutcomeFeedback(UI.el?.ovBody,{kind:'restore',destination:uiText('仓库', 'Warehouse'),blocking:true,
          cards:restoredCards,cost:uiText(`钥匙 −${restoreCost}`, `Keys −${restoreCost}`),
          source:uiText('基地复原', 'Base Recovery'),cardHTML:card=>SDT.Cards.cardHTML(card,'sm'),isCurrent:currentHub},finishRestore);
        return true;
      }
      finishRestore();
      return true;
    });
    const claimReward = async (action, id, run, message) => {
      const r = await runRewardClaim({ root, base:B, meta:M, cards:SDT.Cards, action, id, run, isCurrent:currentHub, scope:hubScope });
      if (!currentHub()) return false;
      if (r.ok) {
        notice(message); Sfx.ding(); renderHub();
      }
      return r;
    };
    hubWrite('claimAch', d => claimReward('claimAch', d.id, () => M.claim(d.id), uiText('成就奖励已入账', 'Achievement reward added.')));
    hubWrite('selBack', (d) => {
      const B2 = SDT.Base;
      if (!B2.isBackUnlocked(d.id)) {
        const bd = (SDT.Cards.CARD_BACKS || []).find(b => b.id === d.id);
        notice(uiText(`卡背尚未解锁：${bd ? bd.from : d.id}`, `Card back locked: ${bd ? displayCardBackName(bd) : d.id}`), 'warn');
        return false;
      }
      if (B2.backSel() === d.id) return;
      const bd = (SDT.Cards.CARD_BACKS || []).find(b => b.id === d.id);
      return runHubOperation({
        scope:hubScope, throwCommandErrors:true, run:() => B2.setBack(d.id), isCurrent:currentHub, notice, pending:uiText('正在保存卡背…', 'Saving card back…'),
        success:uiText(`已装备卡背「${bd ? bd.name : d.id}」。`, `Equipped ${bd ? displayCardBackName(bd) : d.id}.`), failure:uiText('卡背未保存，请重试。', 'Could not save the card back. Try again.'),
        onSuccess:() => {
          Sfx.ding();
          UI.log(uiText(`[[icon:card-back]] 已装备卡背【<b>${bd ? esc(bd.name) : esc(d.id)}</b>】——背包翻面与牌库堆即刻生效`, `[[icon:card-back]] Equipped <b>${esc(bd ? displayCardBackName(bd) : d.id)}</b> for the backpack and card piles.`), 'ok');
        },
        refresh:() => { if (!refreshArchiveBacks({ base:B2, meta:M, cards:SDT.Cards })) renderHub(); },
      });
    });
    hubWrite('claimColl', d => claimReward('claimColl', d.id, () => M.claimColl(d.id), uiText('收藏奖励已入账', 'Collection reward added.')));
    hubAct('campFacility', d => { selectFacility(d.id); renderHub(); });
    const refreshWarehouse = /** @type {(options: Parameters<typeof bindWarehouse>[0] & {cards?:unknown,meta?:unknown}) => ReturnType<typeof bindWarehouse>} */ (bindWarehouse)({ ui: hubUI, base: B, cards: SDT.Cards, meta: M, sound: Sfx, refresh: renderHub, notify: notice, openCard:openStashCardView,
      noticeHTML:() => hubNotice.html({ keepEmpty:true }),
      refreshResources:() => { if (currentHub()) root.querySelector('.hub-res').innerHTML = resourceStripHTML(B); },
    });
    const partnerHost = page.querySelector('.partner-display [data-partner-play]');
    const keepPartnerInteraction = !!partnerHost && partnerHost === personnelInteractionHost;
    if (!keepPartnerInteraction) { disposePersonnel(); disposePersonnel = () => {}; }
    const releasePersonnel = bindPersonnel({ ui: hubUI, sound: Sfx, refresh: renderHub, notice, bindPartnerInteraction:!keepPartnerInteraction });
    if (!keepPartnerInteraction) { disposePersonnel = releasePersonnel; personnelInteractionHost = partnerHost; }
    /** @type {(options: Parameters<typeof bindArchiveV3>[0] & {refresh?:unknown}) => ReturnType<typeof bindArchiveV3>} */ (bindArchiveV3)({ ui:hubUI, base:B, meta:M, cards:SDT.Cards, refresh:renderHub });
    bindBaseMotion(document.getElementById('hubMain'));
    if (hubTab === 'shop') disposeTrade = bindTradeShopV5({ root:page.querySelector('.trade-v5'), ui:hubUI, base:B, cards:SDT.Cards, goods:shopGoods, state:tradeState, render:renderHub, notice, sound:Sfx });
    if (hubTab === 'courtyard') disposeCourtyard = mountCourtyardV3(document.querySelector('.courtyard-v3'), {
      base:B, cards:SDT.Cards, isCurrent:currentHub,
    });
    hubAct('closeBase', closeBase);
    return true;
  }

  function openPreparationPanel() {
    return preparationFeature.open();
  }

  function closeBase() {
    hubRenderRevision++;
    cancelPendingPageEntries();
    disposeCourtyard(); disposeCourtyard = () => {};
    disposeTrade(); disposeTrade = () => {}; disposePersonnel(); disposePersonnel = () => {};
    personnelInteractionHost = null;
    zoomFocusObserver?.disconnect();
    zoomFocusObserver = null;
    _set_cardPageOpen(false);
    // The slot picker captures the overlay state before its loading transition.
    UI.hideOverlay({ immediate:true });
    return startNewGame();
  }

export { closeBase, openBaseHub, openDepartureFromBase, renderHub, renderHomeScene };
configureCardNavigation({
  closeBase: () => {
    const back = /** @type {HTMLElement} */ (document.querySelector('#hubMain .hub-back, .achievement-gallery .ag-back'));
    const action = back && UI._acts[back.dataset.act];
    if (action) action({ ...back.dataset }); else closeBase();
  },
  renderHub,
  resetDeployPick: () => setDeployPick(null),
});
