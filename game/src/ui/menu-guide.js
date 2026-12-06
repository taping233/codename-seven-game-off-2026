import { uiText } from './game-language.js';
import { beginnerGuideHTML, beginnerGuidePageCount, updateBeginnerGuide, setBeginnerGuideImageReading, runGuideSwitchLabel } from './beginner-guide.js';
import { createOverlayReturn } from './overlay-return-state.js';
import { captureOverlayPage } from './overlay-page.js';
import { captureBattleContext } from '../battle/battle-loader.js';
import { runGuideEnabled, setRunGuideEnabled } from './beginner-practice-entry.js';
import '../../css/beginner-practice-entry.css';

export function createMenuGuidePages({ UI, game, document, readBattle, getActiveSlot = () => null }) {
  // One guide serves title and system-menu entries; the caller owns its return.
  function openTitleGuide(options = {}) {
    if (typeof options.isCurrent === 'function' && !options.isCurrent()) return false;
    const prevState = game.state;
    game.state = 'modal';
    const pageCount = beginnerGuidePageCount();
    let currentPage = 0;
    let renderVersion = 0;
    let guideRoot = null;
    let guidePage = null;
    const overlayOpen = () => !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing');
    const base = window.SDT?.Base, generation = base?._selectionGeneration;
    const sameRun = captureBattleContext(game);
    const contextCurrent = () => sameRun() && window.SDT?.Base === base && base?._selectionGeneration === generation
      && (typeof options.isCurrent !== 'function' || options.isCurrent());
    const guideCurrent = () => contextCurrent() && overlayOpen() && !!guidePage?.matches()
      && !!guideRoot?.isConnected && guideRoot === UI.el.ovBody.querySelector('.beginner-guide');
    const renderPage = async () => {
      if (!guideCurrent() || guideRoot.classList.contains('is-reading-image')) return false;
      const version = ++renderVersion;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const activeAction = active?.dataset?.act;
      const activePageIndex = active?.dataset?.pageIndex;
      let focusMoved = false;
      const noteFocusMove = event => {
        if (event.type === 'focusin' && event.target === document.body) return;
        if (event.target instanceof Node && event.target !== active && !active?.contains(event.target)) focusMoved = true;
      };
      document.addEventListener('focusin', noteFocusMove, true);
      document.addEventListener('pointerdown', noteFocusMove, true);
      const root = guideRoot;
      try {
        if (!await updateBeginnerGuide(root, currentPage)) return;
      } finally {
        document.removeEventListener('focusin', noteFocusMove, true);
        document.removeEventListener('pointerdown', noteFocusMove, true);
      }
      if (!guideCurrent() || version !== renderVersion || root.closest('[hidden],[inert],[aria-hidden="true"]')) return;
      const disabledPager = (activeAction === 'guidePrev' || activeAction === 'guideNext') && active?.matches(':disabled')
        && (document.activeElement === document.body || document.activeElement === active);
      if (focusMoved || active?.isConnected && document.activeElement !== active && !disabledPager) return;
      if (activeAction && activeAction !== 'guideBack') {
        const selector = activeAction === 'guidePage' && /^\d+$/.test(activePageIndex || '')
          ? `[data-act="guidePage"][data-page-index="${activePageIndex}"]`
          : `[data-act="${activeAction}"]`;
        const nextFocus = root.querySelector(selector);
        (nextFocus?.disabled ? root.querySelector('.bg-nav-item[aria-current="step"]') : nextFocus)?.focus({ preventScroll: true });
      }
    };
    const guideSlot = game.runActive && !game.nestActive ? getActiveSlot() : null;
    UI.showOverlay(uiText('生存指南', 'Survival Guide'), beginnerGuideHTML(currentPage, guideSlot ? runGuideEnabled(guideSlot) : null), 'page');
    guideRoot = UI.el.ovBody.querySelector('.beginner-guide');
    guidePage = captureOverlayPage(UI);
    if (guideCurrent() && typeof options.onPage === 'function') options.onPage(guideCurrent);
    UI.act('guidePrev', () => { if (!guideCurrent()) return false; currentPage = Math.max(0, currentPage - 1); return renderPage(); });
    UI.act('guideNext', () => { if (!guideCurrent()) return false; currentPage = Math.min(pageCount - 1, currentPage + 1); return renderPage(); });
    UI.act('guidePage', data => {
      if (!guideCurrent()) return false;
      const requested = Number.parseInt(data.pageIndex, 10);
      if (!Number.isFinite(requested)) return;
      currentPage = Math.max(0, Math.min(pageCount - 1, requested));
      return renderPage();
    });
    UI.act('guideImageOpen', () => guideCurrent() && setBeginnerGuideImageReading(guideRoot, true));
    UI.act('toggleRunGuide', () => {
      if (!guideCurrent() || !guideSlot || getActiveSlot() !== guideSlot) return false;
      const button = guideRoot.querySelector('[data-act="toggleRunGuide"]');
      const enabled = !runGuideEnabled(guideSlot);
      setRunGuideEnabled(guideSlot, enabled, document);
      button.setAttribute('aria-pressed', String(enabled));
      button.textContent = runGuideSwitchLabel(enabled);
      return true;
    });
    UI.act('guideImageClose', () => guideCurrent() && setBeginnerGuideImageReading(guideRoot, false));
    UI.act('guideBack', createOverlayReturn({
      UI, isCurrent:contextCurrent, onPage:options.onPage,
      back:commit => {
        if (!guideCurrent()) return false;
        if (typeof options.returnTo === 'function') return options.returnTo(render => {
          if (!guideCurrent()) return false;
          return commit(render);
        });
        const battle = game.battleActive ? readBattle() : null;
        if (game.battleActive && typeof battle?.commands?.refreshView !== 'function') return false;
        return commit(() => {
          UI.hideOverlay();
          game.state = (prevState === 'modal' && !game.battleActive) ? 'idle' : prevState;
          if (battle) battle.commands.refreshView();
          return true;
        });
      },
      restore:targetCurrent => {
        if (typeof options.restoreReturn === 'function') options.restoreReturn(targetCurrent);
      },
      onFailure:() => { if (guideCurrent()) UI.log(uiText('返回未完成，请重试。', 'Could not go back. Try again.'), 'warn'); },
    }));
    return guideRoot;
  }

  return { openTitleGuide };
}
