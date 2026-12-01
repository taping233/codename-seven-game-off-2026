import { interfaceReducedMotion } from './interface-motion.js';
import { motionTiming, motionEasing } from './motion-presets.js';
import { completeSurfaceMotion } from './motion-completion.js';
import '../../css/home-ui-tokens.css';
import '../../css/home-menu-motion.css';

// Home-menu choreography accompanies the shared interface transitions.
const title = /** @type {import('./ui.dom.types.js').UIElement} */ (document.getElementById('title'));
const overlay = document.getElementById('overlay');
const credits = /** @type {HTMLDialogElement} */ (document.getElementById('homeCredits'));
const routes = new Set(['mStart', 'mGuide', 'btnCardLib', 'mSettings']);
const homePages = '.slot-page, .beginner-guide, .card-library-page, .settings-page';
// Home entry/return choreography; ordinary destinations follow the short departure.
const homeEntryDuration = 560;
const homeEntryDelays = new Map([
  ['mStart', 80], ['mGuide', 140], ['btnCardLib', 280],
  ['mSettings', 350], ['mCredits', 400], ['btnTitleExit', 450],
]);
const homeRestoreDelays = new Map([
  ['mStart', 100], ['mGuide', 150], ['btnCardLib', 290],
  ['mSettings', 340], ['mCredits', 390], ['btnTitleExit', 440],
]);
let route = null;
let navigationObserver = null;
let navigationTimer;
let navigationCover = null;
let settleTimer;
let returnToken = 0;
let replayNavigation = false;
let pendingNavigation = null;
let cancelNavigation = null;
let homeHasEntered = false;
let revealVersion = false;
const homeAnimatedRegions = '.home-brand, .home-plate, .home-footer';

export function homeReducedMotion() {
  return interfaceReducedMotion();
}

function leavingHome() {
  clearTimeout(settleTimer);
  returnToken += 1;
  if (title) {
    delete title.dataset.homeReveal;
    delete title.dataset.homeReturn;
    title.dataset.homePhase = 'out';
  }
}

export function restoreHomeFromWallpaper() {
  if (!title || title.hidden || title._scrHiding) return;
  clearTimeout(settleTimer);
  const token = ++returnToken;
  homeHasEntered = true;
  revealVersion = !revealVersion;
  delete title.dataset.homeReturn;
  /** @type {import("./ui.dom.types.js").UIElement} */ (title.querySelector('.is-picked'))?.classList.remove('is-picked');
  delete title.dataset.homePick;
  title.style.setProperty('--home-console-duration', '480ms');
  title.style.setProperty('--home-console-delay', '100ms');
  let finishAt = 580;
  /** @type {NodeListOf<HTMLElement>} */ (title.querySelectorAll(homeAnimatedRegions)).forEach(region => {
    const delay = region.classList.contains('home-brand') ? 40
      : region.classList.contains('home-footer') ? 430 : homeRestoreDelays.get(region.id) ?? 340;
    region.style.setProperty('--home-enter-duration', '360ms');
    region.style.setProperty('--home-enter-delay', `${delay}ms`);
    finishAt = Math.max(finishAt, delay + 360);
  });
  title.dataset.homeReveal = revealVersion ? 'a' : 'b';
  title.dataset.homePhase = 'in';
  settleTimer = setTimeout(() => {
    if (token !== returnToken) return;
    title.dataset.homePhase = 'rest';
    delete title.dataset.homeReveal;
  }, homeReducedMotion() ? 0 : finishAt + 40);
}

export function hideHomeForWallpaper() {
  if (!title) return;
  clearTimeout(settleTimer);
  returnToken += 1;
  // 恢复的是操作界面，壁纸不再重播首次打开时的透明度淡入。
  title.dataset.homeSceneReady = '1';
  delete title.dataset.homeReveal;
  delete title.dataset.homeReturn;
  title.dataset.homePhase = 'rest';
}

export function returnHome({ overlap = false } = {}) {
  if (!title || title.hidden || title._scrHiding
    || title.dataset.homePhase === 'in' || title.dataset.homePhase === 'rest') return;
  clearTimeout(settleTimer);
  const token = ++returnToken;
  const firstEntry = !homeHasEntered;
  homeHasEntered = true;
  const motionLead = overlap && !firstEntry ? motionTiming.homeReturnLead : 0;
  const entryDuration = firstEntry ? homeEntryDuration : motionTiming.homeReturnEnter;
  title.toggleAttribute('data-home-return', !firstEntry);
  title.style.setProperty('--surface-in', `${entryDuration}ms`);
  title.style.setProperty('--home-console-duration', `${entryDuration}ms`);
  title.style.setProperty('--home-console-delay', `${firstEntry ? 140 : motionLead + 80}ms`);
  let finishAt = entryDuration;
  /** @type {NodeListOf<HTMLElement>} */ (title.querySelectorAll(homeAnimatedRegions)).forEach(region => {
    const plate = region.classList.contains('home-plate');
    const duration = region.classList.contains('home-brand') ? (firstEntry ? 700 : entryDuration) : plate ? entryDuration : (firstEntry ? 420 : 380);
    const entryDelay = region.classList.contains('home-brand') ? 0
      : plate ? (region.classList.contains('is-picked') ? 0 : homeEntryDelays.get(region.id) ?? 350)
        : 440;
    const delay = firstEntry ? entryDelay : motionLead + Math.round(entryDelay * .55);
    region.style.setProperty('--home-enter-duration', `${duration}ms`);
    region.style.setProperty('--home-enter-delay', `${delay}ms`);
    if (plate) region.style.setProperty('--hd', `${delay}ms`);
    finishAt = Math.max(finishAt, delay + duration);
  });
  if (!firstEntry) title.style.setProperty('--home-wordmark-delay', `${motionLead}ms`);
  title.dataset.homePhase = 'in';
  settleTimer = setTimeout(() => {
    if (token !== returnToken || title.dataset.homePhase !== 'in') return;
    title.dataset.homePhase = 'rest';
    delete title.dataset.homeReturn;
  }, homeReducedMotion() ? 0 : finishAt + 20);
}

function stopWatchingNavigation() {
  clearTimeout(navigationTimer);
  navigationObserver?.disconnect();
  navigationObserver = null;
  navigationCover = null;
}

function clearRoute() {
  cancelNavigation?.();
  cancelNavigation = null;
  pendingNavigation = null;
  stopWatchingNavigation();
  route = null;
  if (overlay) {
    delete overlay.dataset.homeRoute;
    delete overlay.dataset.homeMotion;
  }
  document.body.classList.remove('home-menu-flow');
}

function enterPage() {
  if (!route || !overlay) return;
  document.body.classList.add('home-menu-flow');
  overlay.dataset.homeRoute = route;
}

function tapFeedback(button) {
  if (homeReducedMotion()) return;
  button.querySelector('svg')?.animate?.(
    [{ opacity: 1, transform: 'scale(1)' }, { opacity: .75, transform: 'scale(1.1)' }, { opacity: 1, transform: 'scale(1)' }],
    { duration: motionTiming.feedback, easing: motionEasing.enter },
  );
}

function watchNavigation() {
  stopWatchingNavigation();
  const restoreIfUnopened = () => {
    if (!overlay.hidden || credits?.open || document.querySelector('.page-loading')) return;
    clearRoute();
    returnHome();
  };
  navigationObserver = new MutationObserver(records => {
    // A cancelled cold entry removes its cover without ever opening #overlay.
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element && node.matches('.page-loading')) navigationCover = node;
      }
    }
    const coverRemoved = records.some(record => Array.from(record.removedNodes)
      .some(node => node instanceof Element && node.matches('.page-loading')));
    if (coverRemoved) restoreIfUnopened();
  });
  navigationCover = document.querySelector('.page-loading');
  navigationObserver.observe(document.body, { childList: true });
  navigationTimer = setTimeout(restoreIfUnopened, 1800);
}

export function enterHomeDialog(dialog) {
  leavingHome();
  dialog.dataset.homeMotion = 'in';
}

export function leaveHomeDialog(dialog, finish) {
  if (dialog.dataset.homeMotion === 'out') return;
  dialog.dataset.homeMotion = 'out';
  completeSurfaceMotion(dialog, () => {
    finish();
    returnHome();
  }, { duration: motionTiming.exit, name: 'creditsFrameOut' });
}

if (title && overlay) {
  title.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest?.('button');
    if (!button || !title.contains(button) || button.closest('dialog') || button.disabled) return;
    if (replayNavigation) return;
    const awaitingRoute = route && title.dataset.homePhase === 'out';
    const loadingCover = awaitingRoute && document.querySelector('.page-loading');
    const loadingCancelled = navigationCover && !navigationCover.isConnected && !loadingCover;
    if (pendingNavigation || (route && !overlay.hidden) || (awaitingRoute && !loadingCancelled)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    // The next click can precede the cover-removal observer after Escape.
    if (awaitingRoute) clearRoute();
    const opensPage = routes.has(button.id);
    if (opensPage) {
      // Accessibility activation can arrive without native focus. Record the
      // selected control before the destination captures its return focus.
      button.focus({ preventScroll: true });
      route = button.id;
      leavingHome();
      enterPage();
    }
    // The city already owns its archive reveal. Other entries need one visible
    // departure before an opaque destination or native dialog covers the home.
    if ((opensPage || button.id === 'mCredits') && button.id !== 'mStart' && !homeReducedMotion()) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (button.id === 'mCredits') leavingHome();
      pendingNavigation = button;
      tapFeedback(button);
      // The shared completion owner advances on the selected control's exit,
      // with a timeout fallback and cancellation when Escape changes the route.
      const departure = button.classList.contains('home-plate') ? button : title.querySelector('.home-footer');
      cancelNavigation = completeSurfaceMotion(departure, () => {
        cancelNavigation = null;
        if (pendingNavigation !== button) return;
        pendingNavigation = null;
        if (!button.isConnected || title.hidden || title._scrHiding || title.classList.contains('wallpaper-only') || !overlay.hidden || credits?.open) {
          clearRoute(); returnHome(); return;
        }
        button.focus({ preventScroll: true });
        if (opensPage) watchNavigation();
        replayNavigation = true;
        try { button.click(); } finally { replayNavigation = false; }
      }, { duration: motionTiming.exit, name: button.classList.contains('home-plate') ? 'hmPickedOut' : 'hmQuietOut' });
      return;
    }
    if (opensPage) watchNavigation();
    tapFeedback(button);
  }, true);

  window.addEventListener('keydown', event => {
    if (!pendingNavigation || event.key !== 'Escape') return;
    event.preventDefault(); event.stopImmediatePropagation();
    clearRoute(); returnHome();
  }, true);

  document.addEventListener('sdt-overlay-mode', (/** @type {CustomEvent} */ event) => {
    if (!route) return;
    stopWatchingNavigation();
    const body = document.getElementById('ovBody');
    if (body?.querySelector(homePages)) { leavingHome(); enterPage(); return; }
    if (event.detail === 'battle' || /** @type {import("./ui.dom.types.js").UIElement} */ (body?.querySelector('#hubMain, #depMain, .flow-transition, .cls2-page'))) {
      clearRoute();
    }
  });

  new MutationObserver(() => {
    if (overlay.classList.contains('closing') && (route || overlay.hasAttribute('data-home-return'))) {
      returnHome({ overlap: overlay.hasAttribute('data-home-return') });
    }
    // Base/character pages clear the original route while the title stays visible.
    // Restore that title on close even when no menu route remains to clear.
    if (overlay.hidden) {
      const source = route ? document.getElementById(route) : null;
      clearRoute();
      if (!credits?.open) {
        returnHome();
        if (source && !title.hidden && !title._scrHiding) source.focus({ preventScroll: true });
      }
    }
  }).observe(overlay, { attributes: true, attributeFilter: ['hidden', 'class'] });

  new MutationObserver(() => {
    if (!title.hidden && overlay.hidden && !credits?.open) returnHome();
  }).observe(title, { attributes: true, attributeFilter: ['hidden'] });

  credits?.addEventListener('close', () => {
    delete credits.dataset.homeMotion;
    returnHome();
  });
  returnHome();
}

if (import.meta.hot) import.meta.hot.dispose(() => {
  cancelNavigation?.();
  clearTimeout(settleTimer);
  stopWatchingNavigation();
  pendingNavigation = null;
});
