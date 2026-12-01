import { trackLinkedAnimation } from '../ui/home-linked-interactions.js';
import { motionEasing } from '../ui/motion-presets.js';
import { prepareVisualImages } from '../ui/visual-image-preparation.js';
// Browsing history belongs to a filter context, never to an array index.
export function createPhotoStudioBrowseHistory() {
  const contexts = new Map();
  const key = filters => JSON.stringify([
    filters.tab, filters.rar, filters.cls, filters.q.trim().toLowerCase(), filters.sort,
  ]);
  return {
    remember(filters, position) {
      const id = key(filters);
      contexts.delete(id);
      contexts.set(id, { ...position });
      if (contexts.size > 64) contexts.delete(contexts.keys().next().value);
    },
    restore(filters, cards) {
      const position = contexts.get(key(filters));
      if (!position) return null;
      const ids = new Set(cards.map(card => card.id));
      const selectedId = ids.has(position.selectedId) ? position.selectedId : cards[0]?.id || null;
      const anchorExists = ids.has(position.anchorId);
      return {
        ...position, selectedId,
        anchorId: anchorExists ? position.anchorId : selectedId,
        offset: anchorExists ? position.offset : 0,
      };
    },
  };
}

// WAAPI keeps rapid changes interruptible; only the affected visible surface moves.
export function createPhotoStudioMotion() {
  const active = new Map();
  const reduced = node => node.ownerDocument.body.classList.contains('reduce-motion') ||
    node.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function cancel(node) {
    const animation = active.get(node);
    active.delete(node);
    animation?.cancel();
  }
  function animate(node, frames, duration) {
    if (!node?.animate || reduced(node)) return;
    cancel(node);
    const animation = node.animate(frames, { duration, easing: motionEasing.enter });
    active.set(node, trackLinkedAnimation(animation));
    const release = () => { if (active.get(node) === animation) active.delete(node); };
    animation.finished.then(release, release);
  }
  return {
    /** @param {Element} preview @param {Element | null} image @param {() => void} commit */
    prepareSwap(preview, image, commit) {
      cancel(preview);
      if (!image || (!image.getAttribute('src') && !image.getAttribute('srcset'))) { commit(); return; }
      const request = new AbortController();
      const clearBusy = () => preview.removeAttribute('aria-busy');
      const pending = { cancel: () => { request.abort(); clearBusy(); } };
      preview.setAttribute('aria-busy', 'true');
      active.set(preview, pending);
      prepareVisualImages(image, { signal: request.signal, timeout: 450 }).then(status => {
        if (active.get(preview) !== pending) return;
        active.delete(preview);
        clearBusy();
        if (status !== 'cancelled' && preview.isConnected) commit();
      });
    },
    /** @param {Element | null} node */
    playPanel(node, direction = 0) {
      animate(node, [
        { opacity: .82, translate: `${Math.sign(direction) * 7}px 3px` },
        { opacity: 1, translate: 'none' },
      ], 180);
    },
    /** @param {Element | null} node */
    playPrint(node, direction = 0) {
      if (!node) return;
      cancel(node);
      if (!node.animate || reduced(node)) return;
      const start = () => {
        if (reduced(node)) return;
        animate(node, [
          { opacity: .88, translate: `${Math.sign(direction) * 8}px 2px`,
            clipPath: direction < 0 ? 'polygon(0 0, 98% 0, 93% 100%, 0 100%)' : 'polygon(7% 0, 100% 0, 100% 100%, 2% 100%)' },
          { opacity: 1, translate: 'none', clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)' },
        ], 220);
      };
      if (node.getAttribute('data-visual-state') === 'unavailable') return;
      if (node.getAttribute('data-visual-state') === 'ready' ||
          (!node.getAttribute('src') && !node.getAttribute('srcset'))) { start(); return; }
      // The original may finish decoding after a later selection or after closing the gallery.
      const request = new AbortController();
      const pending = { cancel: () => request.abort() };
      active.set(node, pending);
      prepareVisualImages(node, { signal: request.signal }).then(status => {
        if (active.get(node) !== pending) return;
        active.delete(node);
        if (status === 'ready' && node.isConnected) start();
      });
    },
    cancelTree(root) {
      for (const node of active.keys()) {
        if (node === root || root?.contains(node)) cancel(node);
      }
    },
    cancelAll() { for (const node of active.keys()) cancel(node); },
  };
}
