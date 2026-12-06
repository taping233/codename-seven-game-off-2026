// Compatibility entry points share the common black cover; no archive clones or films.
import '../../css/page-loading.css';
import { waitPageVisual } from './page-visual-ready.js';
import { createPageSurfaceLifetime } from './page-surface-lifetime.js';
import { coverToBlack, revealTransition } from './transition-handoff.js';
import { pageMotionProfile } from './page-motion-profiles.js';
import { translateGameText } from './game-language.js';

let cleanup = null;
export function clearCampEntry() { cleanup?.(); cleanup = null; }

export function captureArchiveLabel(body) {
  const picker = body?.querySelector('.slot-page');
  const picked = picker?.querySelector('[data-archive-picked]')
    || document.activeElement?.closest?.('.slot-card');
  return picked?.querySelector('.slot-card-name')?.textContent;
}
// The source page stays in place until its black cover is opaque.
export function captureArchiveExit(_body) { void _body; return null; }

/** @param {{archive?:string,title?:string,subtitle?:string,edition?:string,destination?:string,watermark?:string,scene?:string}} [options] */
export function createCityCut({ title = '正在切换界面' } = {}) {
  const cut = document.createElement('div');
  cut.className = 'camp-black-cover black-transition';
  cut.dataset.handoffProfile = 'brief';
  cut.setAttribute('role', 'status');
  cut.setAttribute('aria-label', translateGameText(title));
  return cut;
}
export const cityCutDuration = 220;
/** @param {HTMLElement} cut @param {{signal?:AbortSignal,deferPlayback?:boolean}} [options] */
export async function prepareCityCut(cut, { signal } = {}) { return coverToBlack(cut, { signal }); }

export function playPreparedCut(page, cut, _duration = cityCutDuration, onFinish) {
  void _duration; // Kept for callers; the shared black handoff owns timing.
  const profile = pageMotionProfile(page?.closest('#ovBody'));
  if (profile?.navigation && profile.key !== 'achievements') {
    cut.remove(); onFinish?.(); return () => {};
  }
  if (document.querySelector('.page-loading')) { cut.remove(); onFinish?.(); return () => {}; }
  const overlay = page?.closest('#overlay');
  if (!overlay) { cut.remove(); return () => {}; }
  const controller = new AbortController();
  let finished = false, lifetime;
  const finish = () => {
    if (finished) return;
    finished = true; controller.abort(); lifetime?.dispose(); cut.remove(); onFinish?.();
  };
  document.body.append(cut);
  lifetime = createPageSurfaceLifetime(page, { overlay, onInvalidate:finish });
  const current = () => !finished && lifetime.current();
  void (async () => {
    if (!await coverToBlack(cut, { signal:controller.signal }) || !current()) return;
    await revealTransition(cut, { signal:controller.signal, isCurrent:current, painted:true,
      ready:() => waitPageVisual(page.closest('#ovBody') || page,
        { signal:controller.signal, background:window.SDT?.UI?._pageBgReady }) });
  })().then(finish, finish);
  return finish;
}

export function enterAchievementCut(page, _reduced) {
  void _reduced; // The shared cover handles both reduced-motion settings.
  return playPreparedCut(page, createCityCut({ title:'正在准备成就' }));
}

async function waitCampVisual(overlay, artwork, { signal, isCurrent }) {
  const active = () => !signal.aborted && isCurrent() && overlay.isConnected
    && !overlay.hidden && !overlay.dataset.uiClosing && !overlay.classList.contains('closing')
    && !!overlay.querySelector('#hubMain');
  while (active()) {
    const body = overlay.querySelector('#ovBody') || overlay;
    const page = body.firstElementChild || body;
    const ui = window.SDT?.UI;
    const controller = new AbortController();
    let invalidate;
    const invalidated = new Promise(resolve => { invalidate = resolve; });
    const stop = () => { controller.abort(); invalidate(); };
    signal.addEventListener('abort', stop, { once: true });
    const lifetime = createPageSurfaceLifetime(page, { overlay,
      getRevision: () => ui?._overlayRevision, onInvalidate: stop });
    try {
      const ready = await Promise.race([invalidated, Promise.all([artwork,
        waitPageVisual(body, { signal: controller.signal, background: ui?._pageBgReady, revisionOwner: ui }),
      ])]);
      if (ready?.every(Boolean) && lifetime.current()) return true;
      if (ready && !ready[0]) return false;
    } finally {
      signal.removeEventListener('abort', stop);
      lifetime.dispose(); controller.abort();
    }
  }
  return false;
}

export function enterCamp(overlay, ghost, _reduced, _archiveLabel) {
  void _reduced; void _archiveLabel;
  clearCampEntry();
  ghost?.remove();
  overlay.querySelector('#hubMain .hub-page')?.classList.remove('page-in');
  // The outer loading gate already owns darkness, readiness and reveal.
  if (document.querySelector('.page-loading')) return;
  if (!overlay.isConnected || overlay.hidden || !overlay.querySelector('#hubMain')) return;
  const cut = createCityCut({ title:'正在准备基地' });
  const controller = new AbortController();
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true; controller.abort(); routeObserver.disconnect(); cut.remove();
    if (cleanup === finish) cleanup = null;
  };
  const current = () => cleanup === finish && !!overlay.querySelector('#hubMain');
  const routeObserver = new MutationObserver(() => {
    if (!overlay.isConnected || overlay.hidden || !overlay.querySelector('#hubMain')) finish();
  });
  cleanup = finish;
  document.body.append(cut);
  routeObserver.observe(overlay, {childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
  void (async () => {
    if (!await coverToBlack(cut, { signal:controller.signal }) || !current()) return;
    await revealTransition(cut, {signal:controller.signal, isCurrent:current, painted:true,
      ready:() => waitCampVisual(overlay, Promise.resolve(true), {signal:controller.signal,isCurrent:current})});
  })().then(finish, finish);
}
