import { visualFrame } from './page-visual-ready.js';
import { coverToBlack, markBlackCovered, revealTransition } from './transition-handoff.js';
import '../../css/startup-transition.css';

let activeCleanup;

// Desktop and the preview drive the same DOM handshake; ordinary web entry stays unchanged.
export function installStartupTransition() {
  activeCleanup?.();
  const root = document.documentElement;
  let cover;
  let preparing = false;
  let playing = false;
  const controller = new AbortController();
  const blockKeys = event => {
    if (!cover) return;
    event.preventDefault(); event.stopImmediatePropagation();
  };
  const finish = () => {
    controller.abort();
    cover?.remove();
    observer.disconnect();
    window.removeEventListener('pagehide', finish);
    window.removeEventListener('keydown', blockKeys, true);
    if (activeCleanup === finish) activeCleanup = null;
  };
  const prepare = async () => {
    if (preparing) return;
    preparing = true;
    cover = document.createElement('div');
    cover.className = 'desktop-startup-cut black-transition';
    cover.dataset.handoffProfile = 'brief';
    cover.setAttribute('role', 'status');
    cover.setAttribute('aria-label', '进入城市');
    document.body.append(cover);
    window.addEventListener('keydown', blockKeys, true);
    await coverToBlack(cover, { signal:controller.signal });
    if (controller.signal.aborted) return;
    await visualFrame(controller.signal);
    await visualFrame(controller.signal);
    if (!controller.signal.aborted && root.dataset.desktopStartup === 'preparing') root.dataset.desktopStartup = 'covered';
  };
  const update = () => {
    const state = root.dataset.desktopStartup;
    if (state === 'preparing') prepare().catch(() => {
      if (controller.signal.aborted) return;
      if (cover?.isConnected) markBlackCovered(cover);
      root.dataset.desktopStartup = 'covered';
    });
    else if (state === 'playing' && !playing) {
      playing = true;
      const complete = () => { root.dataset.desktopStartup = 'complete'; finish(); };
      if (cover?.isConnected) revealTransition(cover, { signal:controller.signal, painted:true,
        isCurrent:() => root.dataset.desktopStartup === 'playing' }).then(ok => { if (ok) complete(); }, finish);
      else complete();
    } else if (state === 'cancelled') finish();
  };
  const observer = new MutationObserver(update);
  observer.observe(root, { attributes: true, attributeFilter: ['data-desktop-startup'] });
  window.addEventListener('pagehide', finish, { once: true });
  activeCleanup = finish;
  update();
  return finish;
}

const cleanup = installStartupTransition();
if (import.meta.hot) import.meta.hot.dispose(cleanup);
