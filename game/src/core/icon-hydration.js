// One frame scans each connected subtree at most once. Attribute changes only
// clean the changed element; changing a label must not rescan an entire page.
export function observeIconHydration(body, { hydrate, scrubAttrs, hasTokens }) {
  let dirtyRoots = new Set();
  let queued = false;
  const flush = () => {
    queued = false;
    const roots = dirtyRoots;
    dirtyRoots = new Set();
    for (const root of roots) {
      if (!root.isConnected) continue;
      let parent = root.parentElement;
      while (parent && !roots.has(parent)) parent = parent.parentElement;
      if (!parent) hydrate(root);
    }
  };
  const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : setTimeout;
  const observer = new MutationObserver(records => {
    const dirtyAttributes = new Set();
    for (const record of records) {
      if (record.type === 'attributes') {
        dirtyAttributes.add(record.target);
        continue;
      }
      for (const node of record.addedNodes) {
        if (node.nodeType === Node.TEXT_NODE && !hasTokens(node.nodeValue)) continue;
        if (node.nodeType !== Node.TEXT_NODE && node.nodeType !== Node.ELEMENT_NODE) continue;
        // Generated bitmap icons have no text or token-bearing attributes.
        if (node.nodeType === Node.ELEMENT_NODE && (/** @type {Element} */ (node)).matches('img.ic')) {
          dirtyAttributes.add(node);
          continue;
        }
        const root = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
        if (root) dirtyRoots.add(root);
      }
    }
    for (const node of dirtyAttributes) scrubAttrs(node);
    if (queued || !dirtyRoots.size) return;
    queued = true;
    schedule(flush);
  });
  observer.observe(body, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['title', 'placeholder', 'aria-label'] });
  return observer;
}
