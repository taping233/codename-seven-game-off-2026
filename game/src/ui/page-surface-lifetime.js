// Presentation ownership only. Business entry arbitration remains in page-entry-cancellation.
// A detached/replaced/closing destination must never receive an old reveal callback.
/** @type {WeakMap<Element, {observer: MutationObserver, checks: Map<() => void, string[]>, attributeKey: string}>} */
const surfaces = new WeakMap();
const baseAttributes = ['hidden', 'data-ui-closing', 'class'];

/** @param {Element} overlay @param {() => void} check @param {string[]} observeAttributes */
function watchSurface(overlay, check, observeAttributes) {
  let surface = surfaces.get(overlay);
  if (!surface) {
    const checks = new Map();
    const observer = new MutationObserver(() => {
      // Snapshot registrations: callbacks can dispose peers or open another page.
      for (const notify of [...checks.keys()]) {
        try { notify(); }
        catch (error) { queueMicrotask(() => { throw error; }); }
      }
    });
    surface = { observer, checks, attributeKey:'' };
    surfaces.set(overlay, surface);
  }
  const { observer, checks } = surface;
  const updateObservation = () => {
    const attributes = [...new Set([...baseAttributes, ...[...checks.values()].flat()])].sort();
    const key = attributes.join('\0');
    if (surface.attributeKey === key) return;
    observer.observe(overlay, { childList:true, subtree:true, attributes:true, attributeFilter:attributes });
    surface.attributeKey = key;
  };
  checks.set(check, [...observeAttributes]);
  updateObservation();
  // A retained overlay may acquire a new parent between registrations.
  if (overlay.parentElement) observer.observe(overlay.parentElement, { childList: true });
  return () => {
    if (!checks.delete(check)) return;
    if (checks.size) { updateObservation(); return; }
    observer.disconnect();
    surfaces.delete(overlay);
  };
}

/** @param {HTMLElement} page
 * @param {{overlay?: HTMLElement, getRevision?: () => unknown, isCurrent?:()=>boolean, onInvalidate?: () => void,
 * observeAttributes?:string[], onRefresh?:()=>void}} [options] */
export function createPageSurfaceLifetime(page, { overlay = page?.closest('#overlay'), getRevision, onInvalidate,
  isCurrent = () => true, observeAttributes = [], onRefresh } = {}) {
  const controller = new AbortController();
  const revision = getRevision?.();
  const current = () => !controller.signal.aborted && !!page?.isConnected && !!overlay?.isConnected
    && overlay.contains(page) && !overlay.hidden && !overlay.dataset.uiClosing
    && !overlay.classList.contains('closing') && (!getRevision || getRevision() === revision) && isCurrent();
  const dispose = () => { releaseSurface(); controller.abort(); };
  const check = () => {
    if (controller.signal.aborted) return;
    if (!current()) { dispose(); onInvalidate?.(); return; }
    onRefresh?.();
  };
  const releaseSurface = overlay ? watchSurface(overlay, check, observeAttributes) : () => {};
  // Let callers finish wiring their cleanup before rejecting an already invalid host.
  queueMicrotask(check);
  return { current, signal: controller.signal, dispose };
}
