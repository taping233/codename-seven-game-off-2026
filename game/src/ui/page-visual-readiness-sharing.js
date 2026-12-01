import { offerCriticalImageRecovery, watchCriticalImageRecovery } from './visual-resource-recovery.js';

// Share resource work only while callers still own the same mounted destination.
// Each caller keeps its own background, deadline, abort signal and presentation frame.
const pending = new WeakMap();

function imageReady(image, signal) {
  const src = image.currentSrc || image.src;
  watchCriticalImageRecovery(image);
  return new Promise(resolve => {
    let settled = false;
    const finish = ready => {
      if (settled) return;
      settled = true;
      image.removeEventListener?.('load', loaded);
      image.removeEventListener?.('error', failed);
      signal.removeEventListener('abort', failed);
      // Cancellation is not an image failure and cannot repaint a later page.
      if (!signal.aborted && image.isConnected && (image.currentSrc || image.src) === src) {
        image.dataset.visualState = ready ? 'ready' : 'unavailable';
        if (!ready) offerCriticalImageRecovery(image);
      }
      resolve(ready);
    };
    const loaded = () => finish(image.naturalWidth > 0);
    const failed = () => finish(false);
    signal.addEventListener('abort', failed, { once: true });
    if (signal.aborted) { failed(); return; }
    // Deadlines belong to subscribers. A short wait must not settle a longer
    // subscriber's image promise, and an abandoned decode must not be reused.
    if (typeof image.decode === 'function') image.decode().then(loaded, failed);
    else if (image.complete) loaded();
    else {
      image.addEventListener?.('load', loaded, { once: true });
      image.addEventListener?.('error', failed, { once: true });
    }
  });
}

function representativeImages(root) {
  const images = [];
  const seen = new Set();
  function* candidates() {
    // Critical art keeps priority even inside a lazy collection. Stop collecting
    // once the representative limit is met instead of copying every gallery image.
    if (!root) return;
    if (root.matches('img')) yield root;
    yield* root.querySelectorAll('img[data-visual-critical]');
    yield* root.querySelectorAll('img:not([loading="lazy"]):not(.lib-grid img):not(.pool-grid img)');
  }
  for (const image of candidates()) {
    if (images.length >= 12) break;
    if (seen.has(image)) continue;
    seen.add(image);
    if (!image.src || image.closest('[hidden]')) continue;
    if (image.hasAttribute('data-visual-critical')) {
      // Opt-in critical artwork participates even when a shared template defaults to lazy.
      image.loading = 'eager';
      images.push(image);
      continue;
    }
    if (image.loading === 'lazy' || image.closest('.lib-grid,.pool-grid')) continue;
    const rect = image.getBoundingClientRect();
    if (rect.width && rect.height && rect.bottom > 0 && rect.right > 0
      && rect.top < window.innerHeight && rect.left < window.innerWidth) images.push(image);
  }
  return images;
}

export function acquirePageVisualReadiness(root, { page, revisionOwner, revision }) {
  let entries = pending.get(root);
  if (!entries) { entries = new Set(); pending.set(root, entries); }
  let entry = [...entries].find(candidate => candidate.page === page
    && candidate.revisionOwner === revisionOwner && candidate.revision === revision);
  if (!entry) {
    const controller = new AbortController();
    entry = { page, revisionOwner, revision, controller, users: 0,
      ready: Promise.all(representativeImages(root).map(image => imageReady(image, controller.signal))) };
    entries.add(entry);
  }
  entry.users += 1;
  let released = false;
  return {
    ready: entry.ready,
    release() {
      if (released) return;
      released = true;
      if (--entry.users) return;
      entries.delete(entry);
      if (!entries.size) pending.delete(root);
      entry.controller.abort();
    },
  };
}
