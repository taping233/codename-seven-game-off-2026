import { coverToBlack, revealTransition, transitionPause } from './transition-handoff.js';
import '../../css/page-loading.css';
import { waitPageVisual, visualFrame } from './page-visual-ready.js';
import { createPageSurfaceLifetime } from './page-surface-lifetime.js';
import { mountCityCloudField } from './city-cloud-field.js';

let pending = null;
const cityCloudTiming = Object.freeze({ cover: 560, reveal: 640 });

// Nonessential destination work can wait until this cover has left.
export function whenPageLoadingEnds() { return pending?.promise ?? Promise.resolve(true); }

/** Cover the source in black before mounting; release only the ready destination. */
/** @param {{title: string, detail: string, open: () => unknown, prepare?: (signal: AbortSignal) => unknown, signal?: AbortSignal, presentation?: string, onRevealStart?: () => void}} options */
export function runPageLoading({ title, detail, open, prepare, signal, presentation, onRevealStart }) {
  if (signal?.aborted) return Promise.resolve(false);
  if (pending) return pending.promise;
  const cover = document.createElement('section');
  cover.className = 'page-loading black-transition';
  cover.setAttribute('role', 'status');
  cover.setAttribute('aria-live', 'polite');
  cover.dataset.handoffProfile = 'brief';
  if (presentation) cover.dataset.presentation = presentation;
  const cityCloud = presentation === 'city-entry' ? cityCloudTiming : null;
  if (cityCloud) cover.style.setProperty('--motion-black-fade-in', `${cityCloud.cover}ms`);
  cover.dataset.loadingDetail = detail;
  cover.setAttribute('aria-label', `${title}：${detail}`);
  document.body.appendChild(cover);
  const busyHost = document.getElementById('viewport');
  const previousBusy = busyHost?.getAttribute('aria-busy');
  busyHost?.setAttribute('aria-busy', 'true');
  // Keep keyboard input from acting on the covered source page during mounting.
  const blockKeys = e => {
    // Escape and quick navigation retain the facade's existing cancellation contract.
    if (e.key === 'Escape' || e.altKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', blockKeys, true);
  const started = performance.now();
  const operation = { promise: null };
  pending = operation;
  const cutController = new AbortController();
  let released = false;
  let surface = null;
  const releaseInput = () => {
    if (released) return;
    released = true;
    window.removeEventListener('keydown', blockKeys, true);
    if (previousBusy === null) busyHost?.removeAttribute('aria-busy');
    else if (previousBusy !== undefined) busyHost?.setAttribute('aria-busy', previousBusy);
  };
  const cleanup = () => {
    cutController.abort();
    surface?.dispose();
    cover.remove();
    releaseInput();
    if (pending === operation) pending = null;
  };
  let cancel;
  const cancelled = new Promise(resolve => { cancel = resolve; });
  const onAbort = () => { cleanup(); cancel(false); };
  signal?.addEventListener('abort', onAbort, { once: true });
  operation.promise = (async () => {
    try {
      if (cityCloud) {
        await Promise.race([
          mountCityCloudField(cover, cityCloud.cover + cityCloud.reveal, cutController.signal),
          transitionPause(160, cutController.signal),
        ]);
      }
      if (!await coverToBlack(cover, { signal:cutController.signal, duration:cityCloud?.cover }) || signal?.aborted) return false;
      const prepared = performance.now();
      const result = await Promise.race([Promise.resolve().then(open), cancelled]);
      if (signal?.aborted) return false;
      if (result === false) return false;
      const mounted = performance.now();
      const body = document.getElementById('ovBody');
      // Non-overlay clients keep the existing loading-only contract.
      // Overlay clients bind readiness and reveal to the exact mounted page.
      if (body) surface = createPageSurfaceLifetime(/** @type {HTMLElement} */ (body.firstElementChild || body), { onInvalidate: onAbort });
      const current = () => !cutController.signal.aborted && (!surface || surface.current());
      const ready = await Promise.race([
        Promise.all([body
          ? waitPageVisual(body, { signal: cutController.signal, background: window.SDT?.UI?._pageBgReady })
          : true, prepare ? Promise.resolve().then(() => prepare(cutController.signal)).then(result => result !== false) : true]), cancelled,
      ]);
      if (!ready || !ready.every(Boolean) || !current()) return false;
      await visualFrame(cutController.signal);
      if (!current()) return false;
      if (import.meta.env.DEV && new URLSearchParams(location.search).has('photoFps')) {
        console.info('[page-loading]', JSON.stringify({
          prepareMs: +(prepared - started).toFixed(1), mountMs: +(mounted - prepared).toFixed(1),
          visible: document.visibilityState,
        }));
      }
      await revealTransition(cover, { signal:cutController.signal, isCurrent:current, painted:true, blackDuration:cityCloud?.reveal,
        onReveal:() => {
          onRevealStart?.();
          releaseInput();
        } });
      return result;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      cleanup();
    }
  })();
  return operation.promise;
}
