import { translateGameText, uiText } from './game-language.js';
import { captureBattleContext } from '../battle/battle-loader.js';
import { collectRescueCards } from '../hub/run-rescue-cards.js';
import { runTerminalSettlement } from './terminal-settlement.js';
import { bindSettlementActions } from './settlement-report.js';
import { claimBagReturnHook, returnToBagSource } from '../hub/bag-return-hook.js';
import { captureOverlayReturnState, createOverlayReturn, restoreOverlayReturnState } from './overlay-return-state.js';
import { captureOverlayPage } from './overlay-page.js';

/** Leaving a run owns save retry and terminal settlement, with source-view guards. */
export function createMenuLeaveFlow({ UI, game, runtime, esc, saveSession, getActiveSlot, terminalCommands, showTitle, openSettings, openGuide, document, readCards, readSound, readAgent, readBattle = () => null, readChests = () => null }) {
  // ---------- 离开对局 / 放弃对局（v0.21 设计者规则） ----------
  // 放弃对局：带入本局的卡牌【全部】丢失；对局中获得的卡牌只有安全格里的
  // 会被宠物运回基地；物资/金币/消耗区全部散失。
  let leaveView = null;
  let activeSource = null;
  function leavePanel(title, step, content, initialFocus) {
    const view = { step, busy:false, panel:null, page:null, current:captureBattleContext(game, getActiveSlot) };
    leaveView = view;
    UI.showOverlay(title, `<section class="leave-run-panel glass-panel" data-leave-step="${step}">${content}</section>`, 'glass', { initialFocus, motionKey: `leave/${step}` });
    view.page = captureOverlayPage(UI);
    view.panel = document.querySelector(`[data-leave-step="${step}"]`);
    return view;
  }
  function leaveViewMounted(view) {
    const overlay = view.panel?.closest('#overlay');
    return leaveView === view && view.current() && !!view.page?.matches({ includeRevision:false })
      && view.panel?.isConnected && overlay && !overlay.hidden && !overlay.classList.contains('closing');
  }
  function leaveViewCurrent(view) {
    return leaveViewMounted(view) && !view.busy;
  }
  function setLeaveBusy(view, busy) {
    view.busy = busy;
    const panel = view.panel;
    panel?.setAttribute('aria-busy', String(busy));
    /** @type {NodeListOf<HTMLButtonElement>} */ (panel?.querySelectorAll('button') || []).forEach(button => { button.disabled = busy; });
  }
  function openLeaveMenu() {
    if (game.terminalPending) return false;
    const visible = UI.el?.overlay && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing');
    if (visible && (UI.el.ovBody?.querySelector('[aria-busy="true"]') ||
        typeof UI._overlayInteractionRoot === 'function' && UI._overlayInteractionRoot() !== UI.el.ovBody)) return false;
    if (activeSource?.current() && activeSource.pageCurrent()) {
      if (activeSource.resumeReturn?.()) return true;
      return renderLeaveMenu(activeSource);
    }
    const base = window.SDT?.Base, generation = base?._selectionGeneration;
    const sameRun = captureBattleContext(game, getActiveSlot);
    const source = { current:() => sameRun() && window.SDT?.Base === base && base?._selectionGeneration === generation,
      owner:null, pageCurrent:() => false, resumeReturn:null };
    if (visible && !game.battleActive) {
      source.owner = claimBagReturnHook();
      const chests = readChests();
      if (!source.owner && UI.el.ovBody?.querySelector('.cqo-overview, .reward-v14') && chests?.isOpen?.()) {
        source.owner = claimBagReturnHook(commit => chests.isOpen?.()
          && typeof chests.resume === 'function' ? commit(() => chests.resume()) : false);
        if (source.owner) chests.suspend();
      }
    }
    return renderLeaveMenu(source);
  }
  function renderLeaveMenu(source) {
    if (!source.current()) return false;
    game.state = 'modal';
    const slot = getActiveSlot();
    const place = game.nestActive ? uiText('经典生命研究所', 'Classical Life Institute') : translateGameText(game.layerData?.[game.layerIdx]?.name) || uiText('本次远征', 'Current Expedition');
    const view = leavePanel(uiText('系统菜单', 'System Menu'), 'choice', `
      <div class="leave-run-context"><span>${slot ? uiText(`档位 ${String(slot).padStart(2, '0')}`, `Slot ${String(slot).padStart(2, '0')}`) : uiText('临时对局', 'Temporary Run')}</span><span>${esc(place)}</span></div>
      ${slot ? '' : `<p class="leave-run-description">${uiText('未选择档位，无法保存。', 'Select a save slot to save your progress.')}</p>`}
      <p class="leave-run-status" role="status" aria-live="polite" hidden></p>
      <div class="leave-run-actions">
        <button type="button" class="leave-run-continue" data-act="leaveCancel" data-cancel="default" aria-label="${uiText('继续对局', 'Resume Run')}">${uiText('继续对局', 'Resume Run')}</button>
        <button type="button" data-act="leaveSettings">${uiText('设置', 'Settings')}</button>
        <button type="button" data-act="leaveGuide">${uiText('生存指南', 'Survival Guide')}</button>
        <button type="button" class="leave-run-save" data-act="leaveSave"${slot ? '' : ' disabled'}>${uiText('[[icon:save]] 保存并退出', '[[icon:save]] Save and Exit')}</button>
      </div>
      ${game.nestActive ? '' : `<div class="leave-run-secondary"><button type="button" data-act="leaveAbandon">${uiText('放弃本次对局', 'Abandon Run')} <span aria-hidden="true">→</span></button></div>`}`, '[data-act="leaveCancel"]');
    activeSource = source;
    source.pageCurrent = () => leaveViewMounted(view);
    source.resumeReturn = null;
    const openChild = open => {
      if (!leaveViewCurrent(view) || typeof open !== 'function') return false;
      const presentation = captureOverlayReturnState(UI.el.overlay);
      return open({ isCurrent:source.current, returnTo:commit => commit(() => renderLeaveMenu(source)),
        onPage:(isCurrent, resume = null) => {
          if (activeSource === source) { source.pageCurrent = isCurrent; source.resumeReturn = resume; }
        },
        restoreReturn:isCurrent => restoreOverlayReturnState(UI.el.overlay, presentation, { isCurrent }) });
    };
    UI.act('leaveSettings', () => openChild(openSettings));
    UI.act('leaveGuide', () => openChild(openGuide));
    UI.act('leaveSave', async () => {
      if (!leaveViewCurrent(view) || !getActiveSlot()) return false;
      setLeaveBusy(view, true);
      const button = /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('[data-act="leaveSave"]'));
      if (button) button.textContent = uiText('正在保存…', 'Saving…');
      game.state = 'idle';
      let saved;
      try { saved = await saveSession(); }
      catch (error) { console.error('[leave-run] 保存退出失败', error); }
      // Saving may finish after another overlay replaces or closes this panel.
      if (!leaveViewMounted(view)) { setLeaveBusy(view, false); return false; }
      if (!saved?.ok) {
        game.state = 'modal';
        setLeaveBusy(view, false);
        if (button) button.textContent = uiText('重试保存并退出', 'Retry Save and Exit');
        const status = /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('.leave-run-status'));
        if (status) { status.hidden = false; status.textContent = uiText('进度未保存。可重试保存或继续对局。', 'Progress was not saved. Retry saving or resume your run.'); }
        return false;
      }
      leaveView = null;
      activeSource = null;
      UI.hideOverlay();
      showTitle();
      return true;
    });
    const finishReturn = () => {
      if (leaveView === view) leaveView = null;
      if (activeSource === source) activeSource = null;
    };
    const onReturnPage = (isCurrent, resume = null) => {
      if (activeSource === source) { source.pageCurrent = isCurrent; source.resumeReturn = resume; }
    };
    const returnToRun = createOverlayReturn({ UI, isCurrent:source.current, onPage:onReturnPage,
      back:commit => {
        if (!leaveViewCurrent(view)) return false;
        const battle = game.battleActive ? readBattle() : null;
        if (game.battleActive && typeof battle?.commands?.refreshView !== 'function') {
          UI.log(uiText('战斗界面暂不可恢复，请重试；当前战斗已保留。', 'Could not return to the battle. Your battle was kept. Try again.'), 'warn'); return false;
        }
        return commit(() => {
          if (battle) { game.state = 'modal'; battle.commands.refreshView(); }
          else { UI.hideOverlay(); game.state = 'idle'; UI.refresh(game); }
          return true;
        });
      },
      onSuccess:finishReturn,
    });
    UI.act('leaveCancel', () => {
      if (!leaveViewCurrent(view)) return;
      if (source.owner) {
        setLeaveBusy(view, true);
        return returnToBagSource(source.owner, { isCurrent:() => leaveViewMounted(view),
          onPage:onReturnPage, onSuccess:finishReturn }).then(returned => {
          if (returned !== false) return true;
          if (leaveViewMounted(view)) {
            setLeaveBusy(view, false);
            const status = view.panel.querySelector('.leave-run-status');
            if (status) { status.hidden = false; status.textContent = uiText('原页面暂未恢复，请再次选择「继续对局」。', 'Could not restore the previous screen. Choose Resume Run again.'); }
          }
          return false;
        });
      }
      return returnToRun();
    });
    UI.act('leaveAbandon', () => {
      if (!game.nestActive && leaveViewCurrent(view)) return openAbandonConfirmation(source);
    });
    return true;
  }

  function readAbandonCards() {
    if (!game.battleActive) return game.ownedCards;
    try {
      const snapshot = readBattle()?.getSnapshot?.();
      if (!snapshot || !['played', 'consumed', 'discard'].every(key => Array.isArray(snapshot[key]))) return null;
      const spent = new Set([...snapshot.played, ...snapshot.consumed, ...snapshot.discard]);
      return game.ownedCards.filter(owned => !spent.has(owned.uid));
    } catch { return null; }
  }

  function openAbandonConfirmation(source) {
    const remaining = readAbandonCards();
    const safeCount = remaining ? collectRescueCards(remaining, { includeBrought:false }).length : undefined;
    const view = leavePanel(uiText('确认放弃本次对局？', 'Abandon this run?'), 'abandon', `
      <p class="leave-run-warning">${uiText('放弃后，本次对局立即结束。', 'Abandoning ends this run immediately.')}</p>
      <dl class="leave-run-consequences">
        <div><dt>${uiText('可带回', 'Keep')}</dt><dd>${uiText(`本局获得并受安全格保护的物资卡，包括安全格珍珠盒内的资源卡${safeCount === undefined ? '（暂未读到清单，确认时会重试）' : `（${safeCount} 张）`}。`, `Supplies from this run protected by safe slots, including resources in any Pearl Boxes kept there.${safeCount === undefined ? ' The list will be checked again when you confirm.' : ` Cards protected: ${safeCount}.`}`)}</dd></div>
        <div><dt>${uiText('将失去', 'Lose')}</dt><dd>${uiText('其余卡牌（含带入的全部卡牌和消耗区卡牌）、本局金币与散装物资。', 'All other cards, including your starting and spent cards, and all coins and loose supplies from this run.')}</dd></div>
      </dl>
      <p class="leave-run-status" role="status" aria-live="polite" hidden></p>
      <div class="leave-run-actions">
        <button type="button" class="leave-run-continue" data-act="leaveReviewBack" data-cancel="default">${uiText('返回', 'Back')}</button>
        <button type="button" class="leave-run-danger" data-act="leaveAbandonConfirm">${uiText('确认放弃', 'Abandon Run')}</button>
      </div>`, '[data-act="leaveReviewBack"]');
    source.pageCurrent = () => leaveViewMounted(view);
    UI.act('leaveReviewBack', () => { if (leaveViewCurrent(view)) return renderLeaveMenu(source); });
    UI.act('leaveAbandonConfirm', () => {
      if (!leaveViewCurrent(view) || !game.runActive || game.terminalPending) return false;
      setLeaveBusy(view, true);
      const button = /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('[data-act="leaveAbandonConfirm"]'));
      if (button) button.textContent = uiText('正在结算…', 'Settling Run…');
      const result = abandonRun();
      if (result === false && leaveViewMounted(view)) {
        setLeaveBusy(view, false);
        if (button) button.textContent = uiText('重试确认放弃', 'Retry Abandoning Run');
        const status = view.panel.querySelector('.leave-run-status');
        if (status) { status.hidden = false; status.textContent = uiText('战斗卡牌清单暂不可用，本次尚未结算，请重试确认放弃。', 'The battle card list is unavailable. The run was not settled. Try abandoning it again.'); }
      }
      return result;
    });
  }

  function abandonRun() {
    if (!game.runActive || game.terminalPending) return false;
    const slotId = getActiveSlot();
    const remaining = readAbandonCards();
    if (!remaining) return false;
    const token = {
      kind: 'abandon', slotId, cards: collectRescueCards(remaining, { includeBrought:false }),
      broughtN: remaining.filter(o => o.brought).length, attempt: null, busy: false, promise: null, ephemeral: !slotId,
    };
    leaveView = null;
    activeSource = null;
    game.terminalPending = token;
    game.state = 'terminalPending';
    const current = () => game.terminalPending === token && getActiveSlot() === token.slotId;
    let finalized = false, completedContext = null;
    const finishCurrent = () => finalized && !game.terminalPending && completedContext?.();
    const finish = () => {
      if (!current() && !finishCurrent()) return false;
      if (!finalized) {
        if (game.battleActive && readBattle()?.commands?.endRun?.(game) !== true) return false;
        finalized = true;
        game.terminalPending = null;
        game.state = 'done';
        game.runActive = false;
        completedContext = captureBattleContext(game, getActiveSlot);
        readAgent()?.recorder?.recordRun('abandon', { savedCards: token.cards });   // 跑局统计（数据分析系统）
        readSound().sfx('defeat');
        readSound().music('title');
        if (token.ephemeral) UI.log(uiText('[[icon:info]] 测试结算仅更新内存，没有写入基地存档', '[[icon:info]] Test results are stored in memory only.'), 'sys');
        UI.log(uiText('<b>[[icon:flag]] 已放弃对局</b>：带入的卡牌全部遗失，物资与金币散失', '<b>[[icon:flag]] Run Abandoned</b> · All starting cards, supplies and coins were lost.'), 'warn');
      }
      const kept = token.cards;
      const keptMap = new Map();
      kept.forEach(o => {
        const k = o.card.name;
        if (!keptMap.has(k)) keptMap.set(k, { card: o.card, count: 0 });
        keptMap.get(k).count++;
      });
      const keptList = [...keptMap.values()];
      // 抢运回的卡用卡面网格（A5-ABANDON-01，与死亡页 doom-loot 同构；样式复用 overlays.css 无作用域
      // 的 .doom-loot/.doom-cards 家族；禁止套死亡页的外层 doom 玻璃容器——会改变放弃页标准弹层外观）；
      // 散失损失仍走 ov-stats/ov-note 文本行（散失=文本是既定口径）
      const keptHTML = keptList.length
        ? `<div class="doom-loot"><p class="doom-loot-h">${uiText(`[[icon:lock]] 安全格带回 <b>${kept.length}</b> 张本局获得的卡牌`, `[[icon:lock]] Cards recovered from safe slots: <b>${kept.length}</b>`)}</p><div class="doom-cards">${keptList.slice(0, 6).map((s, i) =>
            `<span class="doom-card" style="--i:${i}">${readCards().cardHTML(s.card, 'sm')}<b>×${s.count}</b></span>`).join('')}${keptList.length > 6 ? `<span class="doom-more">${uiText(`还有 ${keptList.slice(6).reduce((n, s) => n + s.count, 0)} 张`, `${keptList.slice(6).reduce((n, s) => n + s.count, 0)} more`)}</span>` : ''}</div></div>`
        : `<p class="ov-note">${uiText('本次没有带回卡牌。', 'No cards were recovered.')}</p>`;
      UI.showOverlay(uiText('已放弃对局', 'Run Abandoned'), `<section class="leave-run-panel glass-panel" data-leave-step="complete">
        <p class="ov-stats">${uiText(`失去随身携带的 <b>${token.broughtN} 张</b>带入卡。未带回的本局收获、消耗区卡牌、散装物资和 <b class="gold">${game.coins} 金币</b>永久丢失。`, `You lost <b>${token.broughtN}</b> cards that you brought into the run. Unrecovered loot, spent cards, loose supplies and <b class="gold">${game.coins} coins</b> were permanently lost.`)}</p>
        ${token.ephemeral ? `<p class="ov-note">${uiText('开发测试档未选择存档槽；基地奖励仅暂存于内存。', 'This test run has no save slot. Base rewards are stored in memory only.')}</p>` : ''}
        ${keptHTML}
        <div class="leave-run-actions">
          <button type="button" class="leave-run-continue" data-act="goBase" data-cancel="default">${uiText('返回基地', 'Back to Base')}</button>
          <button type="button" class="leave-run-save" data-act="toTitle">${uiText('返回主菜单', 'Back to Main Menu')}</button>
        </div></section>`, 'glass', { initialFocus:'[data-act="goBase"]' });
      bindSettlementActions({ UI, isCurrent:finishCurrent, actions:{
        goBase: () => runtime.openBaseHub('deploy'),
        toTitle: async () => {
          const result = await showTitle();
          if (result !== false) UI.hideOverlay();
          return result;
        },
      } });
      UI.refresh(game);
      return true;
    };
    return runTerminalSettlement({
      token, current, finishCurrent, game, UI, finish: () => finish(),
      command: 'run.abandon', retryAct: 'retryAbandon',
      slotId, terminalCommands,
    });
  }

  return { openLeaveMenu };
}
