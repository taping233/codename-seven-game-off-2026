import { captureOverlayReturnState, restoreOverlayReturnState } from '../ui/overlay-return-state.js';
import { readCardInstanceUid } from '../ui/card-instance-dom-identity.js';

// Only the current shop round trip owns this presentation snapshot.
const SCROLLERS = ['.shop-board', '.shop-detail-scroll'];
const ACTION_KEYS = ['act', 'i', 'uid', 'uidKind'];

export function captureShopBrowseState(root, host, detailOpen = false) {
  if (!root) return null;
  const action = root.ownerDocument.activeElement?.closest('[data-act]');
  const active = action instanceof HTMLElement && root.contains(action) ? action : null;
  const focus = active ? {
    detail:detailOpen && !!active.closest('.shop-detail'),
    keys:Object.fromEntries(ACTION_KEYS.filter(key => key in active.dataset).map(key => [key, active.dataset[key]])),
  } : null;
  return captureOverlayReturnState(host || root, active, {
    readContext:() => ({ focus }),
    scrollTargets:[...new Set([host, root, ...SCROLLERS
      .filter(selector => detailOpen || selector !== '.shop-detail-scroll')
      .map(selector => root.querySelector(selector))])],
  });
}

function canFocus(element) {
  return element instanceof HTMLElement && !element.matches(':disabled') && !element.closest('[hidden], [inert], [aria-hidden="true"]')
    && element.getClientRects().length > 0;
}

export function restoreShopBrowseState(root, host, snapshot) {
  if (!root?.isConnected || !snapshot) return;
  restoreOverlayReturnState(host || root, snapshot, {
    resolveFocus:(_host, _key, context) => {
      // Action identities are scoped to the covered shelf or the open detail.
      const focus = context?.focus;
      let target = focus && [...root.querySelectorAll('[data-act]')].find(element => {
        const data = /** @type {HTMLElement} */ (element).dataset;
        return !!element.closest('.shop-detail') === focus.detail
          && (!Object.hasOwn(focus.keys, 'uid') || readCardInstanceUid(data) === readCardInstanceUid(focus.keys))
          && Object.entries(focus.keys).every(([key, value]) => key === 'uid' || key === 'uidKind' || data[key] === value)
          && canFocus(element);
      });
      if (!target) {
        const detail = root.querySelector('.shop-detail:not([hidden]):not([inert])');
        target = detail && [...detail.querySelectorAll('.shop-detail-buy, .shop-detail-bag, .shop-detail-done, .shop-detail-close')].find(canFocus);
      }
      return target || [...root.querySelectorAll('.shop-bag-btn, [data-act="backShop"]')].find(canFocus);
    },
  });
}
