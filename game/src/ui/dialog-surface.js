import { registerScreenOwner, currentScreenOwner } from './screen-owner.js';
import { claimInputIsolation } from './input-isolation.js';
import { isAvailableControl } from './action-dispatch.js';

export const DIALOG_FOCUS_SELECTOR =
  'a[href], area[href], button, input, select, textarea, [contenteditable="true"], details > summary:first-of-type, ' +
  '[tabindex]:not([tabindex="-1"])';

/** @param {Element} node */
export function isDialogFocusTarget(node, styles = new Map()) {
  return !node.closest('[aria-disabled="true"], .closing, [data-ui-closing]') && isAvailableControl(node, styles);
}

/** @param {Element[]} roots */
export function dialogTabStops(roots) {
  const styles = new Map();
  return roots.flatMap(root => [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(DIALOG_FOCUS_SELECTOR))])
    .filter(node => !(node.hasAttribute('tabindex') && node.tabIndex < 0) && isDialogFocusTarget(node, styles));
}

/** @param {KeyboardEvent} event @param {HTMLElement} root @param {HTMLElement[]} [stops] */
export function trapDialogTab(event, root, stops = dialogTabStops([root]), fallback = () => root) {
  if (event.defaultPrevented) return;
  const active = /** @type {HTMLElement} */ (root.ownerDocument.activeElement);
  const index = stops.indexOf(active);
  if (stops.length && (event.shiftKey ? index > 0 : index >= 0 && index < stops.length - 1)) return;
  event.preventDefault();
  const target = (event.shiftKey ? stops.at(-1) : stops[0]) || fallback();
  target?.focus({ preventScroll:true });
}

// Rich forms and confirmations share input ownership without replacing the source page.
/** @param {HTMLElement} root
 * @param {{initialFocus?: HTMLElement, returnFocus?: Element, onBack?: () => void, priority?: number}} [options] */
export function bindDialogSurface(root, { initialFocus, returnFocus = document.activeElement,
  onBack, priority = 90 } = {}) {
  if (!root.hasAttribute('tabindex')) root.tabIndex = -1;
  const isolated = new Set();
  for (let branch = root; branch?.parentElement; branch = branch.parentElement) {
    for (const peer of branch.parentElement.children) {
      if (peer === branch || !(peer instanceof HTMLElement) || peer.matches('script,style,link')) continue;
      isolated.add(claimInputIsolation(peer));
    }
    if (branch.parentElement === document.body) break;
  }
  root.dataset.dialogSurface = '';
  const releaseOwner = registerScreenOwner({ root, priority, onBack,
    isCurrent:() => !root.hidden, onTab:event => trapDialogTab(event, root) });
  if (initialFocus && isDialogFocusTarget(initialFocus)) initialFocus.focus({ preventScroll:true });
  else root.focus({ preventScroll:true });
  let released = false;
  return ({ restoreFocus = true } = {}) => {
    if (released) return;
    released = true;
    releaseOwner();
    delete root.dataset.dialogSurface;
    for (const release of isolated) release();
    isolated.clear();
    const owner = currentScreenOwner();
    if (restoreFocus && returnFocus instanceof HTMLElement && returnFocus.isConnected
      && (!owner || owner.root.contains(returnFocus))
      && isDialogFocusTarget(returnFocus)) {
      returnFocus.focus({ preventScroll:true });
    }
  };
}
