// Page identity comes from the mounted overlay, never from a parallel owner stack.
export function captureOverlayPage(UI) {
  const body = UI?.el?.ovBody, overlay = UI?.el?.overlay;
  const root = body?.firstElementChild, revision = UI?._overlayRevision;
  const hidden = overlay?.hidden;
  const closing = !!overlay?.dataset?.uiClosing || !!overlay?.classList?.contains('closing');
  const matches = ({ includeRoot = true, includeRevision = true, allowCleared = false } = {}) => {
    if (UI?.el?.ovBody !== body || UI?.el?.overlay !== overlay) return false;
    const cleared = allowCleared && !body?.firstElementChild;
    if (includeRoot && body?.firstElementChild !== root && !cleared) return false;
    if (!includeRevision || UI?._overlayRevision === revision) return true;
    return !!cleared && !!overlay?.hidden && UI?._overlayRevision === revision + 1;
  };
  const current = () => matches() && !!root?.isConnected && !!body?.isConnected && !!overlay?.isConnected
    && overlay.contains(body) && body.contains(root) && !overlay.hidden
    && !overlay.dataset.uiClosing && !overlay.classList.contains('closing');
  return { body, overlay, root, revision, hidden, closing, matches, current };
}

// Only a synchronous, explicitly invoked render can hand its final page to its caller.
// The finally boundary also retains a partially mounted page when that render throws.
/**
 * @param {any} UI
 * @param {() => any} render
 * @param {{ isCurrent?: () => boolean,
 *   onTarget?: (page: ReturnType<typeof captureOverlayPage>) => void }} [options]
 */
export function presentOverlayPage(UI, render, { isCurrent = () => true,
  onTarget = (_page) => { void _page; } } = {}) {
  const source = captureOverlayPage(UI);
  let asynchronous = false;
  try {
    const result = render();
    if (result && typeof result.then === 'function') {
      asynchronous = true;
      Promise.resolve(result).catch(error => console.warn('[overlay] 同步呈现端口返回了异步结果', error));
      throw new TypeError('Overlay presentation requires a synchronous render');
    }
    return result;
  } finally {
    if (!asynchronous && isCurrent() && UI?.el?.ovBody === source.body && UI?.el?.overlay === source.overlay) {
      onTarget(captureOverlayPage(UI));
    }
  }
}
