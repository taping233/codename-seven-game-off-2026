/* 人物待机已取消；保留旧页面标记清理。 */
const IDLE_SPECS = Object.freeze({});
/** @param {string} [_characterId] */
function idleSpecFor(_characterId) { void _characterId; return null; }
/** @param {ParentNode | null} root */
function clearLegacyMarkers(root) {
  if (!root) return;
  const hosts = /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('.cls2-fullart.idle-stage'));
  for (const host of hosts) {
    host.classList.remove('idle-stage');
    delete host.dataset.idleMotion;
  }
}
function unmountCharacterIdle() {
  if (typeof document !== 'undefined') clearLegacyMarkers(document);
}
/** @param {HTMLElement | null} [_host] */
function mountCharacterIdle(_host) { void _host; unmountCharacterIdle(); return false; }
function idleMountState() { return null; }
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  const clearOverlayMarkers = () => clearLegacyMarkers(document.getElementById('ovBody'));
  const onMode = (/** @type {CustomEvent} */ event) => {
    if (event.detail === 'page') clearOverlayMarkers();
  };
  document.addEventListener('sdt-overlay-mode', onMode);
  document.addEventListener('sdt-overlay-close', clearOverlayMarkers);
  import.meta.hot?.dispose(() => {
    document.removeEventListener('sdt-overlay-mode', onMode);
    document.removeEventListener('sdt-overlay-close', clearOverlayMarkers);
  });
}
export { IDLE_SPECS, idleSpecFor, mountCharacterIdle, unmountCharacterIdle, idleMountState };
