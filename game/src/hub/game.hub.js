/* 基地轻门面：选档页空闲预载逻辑，进入时才挂载页面；共享态仍由 session / depart 单独持有。 */
import { game, getActiveSlot, startNewGame } from '../run/game.session.js';
import { captureBattleContext } from '../battle/battle-loader.js';
import { cardPageOpen, setCardPageOpen } from './game.cardslib.common.js';
import { runPageLoading } from '../ui/page-loading.js';
import { beginPageEntryCancellation, releasePageEntryCancellation } from '../ui/page-entry-cancellation.js';
// 独立页面共用样式保持静态，基地专属样式随加载入口就绪。
import '../../css/preparation.css';
import '../../css/base-camp-rework.css';
import '../../css/card-browser.css';
import '../../css/inventory-zoom.css';
import '../../css/base-panel-layout.css';
import '../../css/departure-selected.css';
import '../../css/roster-reference.css';
import { deployPick } from './departure.selection-state.js';

let modulePromise = null;
let pageModule = null;
let pageRequest = 0;
let activeEntry = null;
export let baseHubLoading = false;

export function preloadBaseHub() {
  if (!modulePromise) {
    const loading = Promise.all([
      import('./game.hub.styles.js'),
      import('./game.hub.runtime.js'),
    ]).then(([, page]) => page);
    const retryable = loading.then(page => { pageModule = page; return page; }).catch(error => {
      if (modulePromise === retryable) modulePromise = null;
      throw error;
    });
    modulePromise = retryable;
  }
  return modulePromise;
}

function cancelPendingBaseHubOpen() {
  const entry = activeEntry;
  if (!entry) return false;
  activeEntry = null;
  pageRequest += 1;
  baseHubLoading = false;
  releasePageEntryCancellation('hub', cancelPendingBaseHubOpen);
  entry.controller.abort();
  if (!entry.ready) setCardPageOpen(entry.wasCardPageOpen);
  // 已显示的目标页只收去淡出尾幕，Escape 仍交给真实页面的关闭路由。
  return !entry.ready;
}

function enterHub(method, args) {
  const slot = getActiveSlot();
  if (!slot) {
    startNewGame();
    return Promise.resolve(false);
  }
  if (!['idle', 'modal', 'title', 'done'].includes(game.state) || game.battleActive || game.nestActive || game.runActive) {
    return Promise.resolve(false);
  }
  const key = `${method}/${args[0] || 'deploy'}/${slot}`;
  if (activeEntry && activeEntry.key === key) return activeEntry.promise;
  cancelPendingBaseHubOpen();
  beginPageEntryCancellation('hub', cancelPendingBaseHubOpen);
  const overlay = document.getElementById('overlay');
  const body = document.getElementById('ovBody');
  const entry = {
    key, request: ++pageRequest, slot, baseSlot: window.SDT?.Base?.slot,
    originState: game.state, originOverlayHidden: overlay?.hidden,
    originBody: body, originRoot: body?.firstElementChild,
    currentContext: captureBattleContext(game, getActiveSlot),
    wasCardPageOpen: cardPageOpen, controller: new AbortController(), ready: false, promise: null,
  };
  activeEntry = entry;
  baseHubLoading = true;
  setCardPageOpen(true);
  const isCurrent = () => activeEntry === entry && entry.request === pageRequest &&
    !entry.controller.signal.aborted && entry.currentContext() && getActiveSlot() === entry.slot &&
    window.SDT?.Base?.slot === entry.baseSlot && game.state === entry.originState &&
    document.getElementById('overlay')?.hidden === entry.originOverlayHidden &&
    document.getElementById('ovBody') === entry.originBody && entry.originBody?.firstElementChild === entry.originRoot;
  const open = async () => {
    const page = await preloadBaseHub();
    if (!isCurrent()) {
      if (activeEntry === entry) cancelPendingBaseHubOpen();
      return false;
    }
    const result = page[method](...args);
    entry.ready = result !== false;
    baseHubLoading = false;
    if (!entry.ready) setCardPageOpen(entry.wasCardPageOpen);
    return result;
  };
  const loading = runPageLoading({ title: '基地', detail: '正在准备基地档案',
    presentation: 'camp-entry', signal: entry.controller.signal, open });
  const operation = loading.catch(error => {
    if (activeEntry === entry) {
      cancelPendingBaseHubOpen();
      window.SDT?.UI?.log?.('基地载入失败，请重试；档案已保留。', 'warn');
      console.warn('[基地] 页面载入失败，可再次重试。', error);
    }
    return false;
  }).finally(() => {
    if (activeEntry === entry) {
      activeEntry = null;
      baseHubLoading = false;
      releasePageEntryCancellation('hub', cancelPendingBaseHubOpen);
    }
  });
  entry.promise = operation;
  return operation;
}

function openBaseHub(tab) {
  if (tab !== 'departure') return enterHub('openBaseHub', [tab]);
  const currentContext = captureBattleContext(game, getActiveSlot);
  // Complete the existing base entry before the character page takes loading ownership.
  return enterHub('openBaseHub', ['deploy']).then(opened => {
    if (opened === false || !currentContext()) return false;
    return pageModule?.openDepartureFromBase() ?? false;
  });
}
// Retired furniture entry: do not load a page, navigate, or touch saved data.
function renderHomeScene() { return Promise.resolve(false); }
function renderHub() { return pageModule?.renderHub() ?? false; }
function closeBase() {
  if (cancelPendingBaseHubOpen()) return;
  return pageModule?.closeBase();
}

export { closeBase, deployPick, openBaseHub, renderHub, renderHomeScene, cancelPendingBaseHubOpen };
