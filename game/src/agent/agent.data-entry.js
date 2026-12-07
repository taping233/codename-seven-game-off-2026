import { captureBattleContext } from '../battle/battle-loader.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { beginPageEntryCancellation, releasePageEntryCancellation } from '../ui/page-entry-cancellation.js';
import { uiText } from '../ui/game-language.js';

/** @type {typeof import('./agent.data.js') | null} */
let pageModule = null;
/** @type {Promise<typeof import('./agent.data.js')> | null} */
let modulePromise = null;
/** @type {(() => boolean) | null} */
let cancelPending = null;

// Shared by the menu loading cover and the direct data-page entry. Warming
// the module never reads records or changes the mounted page.
export function preloadDataPage() {
  if (!modulePromise) {
    modulePromise = import('./agent.data.js').then(module => {
      pageModule = module;
      return module;
    }, error => {
      modulePromise = null;
      throw error;
    });
  }
  return modulePromise;
}

/** @param {Parameters<typeof import('./agent.data.js').openDataPage>[0]} [options] */
export function openDataPage(options) {
  cancelPending?.();
  if (pageModule) return pageModule.openDataPage(options);

  const SDT = window.SDT, UI = SDT?.UI;
  if (!UI) return false;
  const source = captureOverlayPage(UI);
  const game = SDT.game, state = game?.state;
  const base = SDT.Base, generation = base?._selectionGeneration;
  const sameRun = game ? captureBattleContext(game) : () => true;
  const isCurrent = () => cancelPending === cancel && window.SDT === SDT && SDT.UI === UI
    && SDT.game === game && game?.state === state && sameRun()
    && SDT.Base === base && base?._selectionGeneration === generation
    && source.matches() && source.overlay?.hidden === source.hidden
    && !source.overlay?.dataset?.uiClosing && !source.overlay?.classList.contains('closing')
    && (options?.isCurrent?.() ?? true);
  let settleCancellation;
  const cancelled = new Promise(resolve => { settleCancellation = resolve; });
  const cancel = () => {
    if (cancelPending !== cancel) return false;
    cancelPending = null;
    releasePageEntryCancellation('run-data', cancel);
    settleCancellation(false);
    return true;
  };
  cancelPending = cancel;
  beginPageEntryCancellation('run-data', cancel);

  return Promise.race([preloadDataPage().then(module => {
    if (!isCurrent()) return false;
    // The renderer owns the destination after mounting. Its subsequent draws
    // keep the caller's domain guard, without comparing against the old root.
    return module.openDataPage(options);
  }).catch(error => {
    if (isCurrent()) UI.log(uiText(`[[icon:cross]] 对局数据加载失败，请重试：${String(error?.message || error)}`, '[[icon:cross]] Could not open Run Data. Try again.'), 'warn');
    return false;
  }), cancelled]).finally(() => {
    if (cancelPending === cancel) cancelPending = null;
    releasePageEntryCancellation('run-data', cancel);
  });
}
