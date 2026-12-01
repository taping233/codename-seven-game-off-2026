import { createPageSurfaceLifetime } from './page-surface-lifetime.js';
import { completeSurfaceMotion } from './motion-completion.js';
import { motionTiming } from './motion-presets.js';
import { syncViewChildren } from './view-children-sync.js';

export function createShopInspection({ getOverlay, getSelectedIndex, setSelectedIndex, renderDetailHTML, reduceMotion, isSaving }) {
  let inspectionClose = null;
  let inspectionMotion = null;
  let pendingTradeFocus = null;
  // The detail shade covers only these siblings, not the visible header/footer.
  const inspectionBackground = new WeakMap();
  let inspectionSurface = null;
  function setInspectionBackground(root, blocked) {
    if (blocked && root && inspectionSurface?.root !== root) {
      if (inspectionSurface) setInspectionBackground(inspectionSurface.root, false);
      const surface = { root, lifetime:null };
      inspectionSurface = surface;
      surface.lifetime = createPageSurfaceLifetime(root, {
        overlay:getOverlay() || root.closest("#overlay") || root.parentElement,
        onInvalidate: () => { if (inspectionSurface === surface) cancelInspectionMotion(); },
      });
    } else if (!blocked && inspectionSurface?.root === root) {
      inspectionSurface.lifetime?.dispose();
      inspectionSurface = null;
    }
    root?.querySelectorAll('.shop-layout > .shop-board, .shop-layout > .shop-merchant').forEach(node => {
      if (blocked) {
        const inert = node.hasAttribute('inert');
        if (!inspectionBackground.has(node)) inspectionBackground.set(node, inert);
        if (!inert) node.setAttribute('inert', '');
      } else if (inspectionBackground.has(node)) {
        if (!inspectionBackground.get(node)) node.removeAttribute('inert');
        inspectionBackground.delete(node);
      }
    });
  }
  function cancelInspectionMotion() {
    inspectionClose?.cancel?.();
    inspectionClose = null;
    watchInspectionMotion(null);
    if (inspectionSurface) setInspectionBackground(inspectionSurface.root, false);
  }
  function watchInspectionMotion(detail, handler = null) {
    inspectionMotion?.cancel();
    inspectionMotion = handler ? {
      cancel:completeSurfaceMotion(detail, handler, { name:'shop-detail-in', duration:motionTiming.regionEnter }),
    } : null;
  }

  function refresh() {
    const detail = document.querySelector('.shop-market .shop-detail');
    if (detail) {
      /** @type {HTMLElement} */ (detail).hidden = getSelectedIndex() == null;
      const activeElement = /** @type {HTMLElement} */ (document.activeElement);
      const detailHadFocus = detail.contains(activeElement);
      const focusedAction = activeElement?.dataset?.act;
      const focusedSummary = detailHadFocus && activeElement.tagName === 'SUMMARY';
      const rulesOpen = !!/** @type {HTMLDetailsElement} */ (detail.querySelector('.shop-detail-rules'))?.open;
      const scrollTop = detail.querySelector('.shop-detail-scroll')?.scrollTop || 0;
      const template = detail.ownerDocument.createElement('template');
      template.innerHTML = renderDetailHTML();
      syncViewChildren(detail, template.content);
      // Retained controls must keep their new availability after the save lock ends.
      if (isSaving()) detail.querySelectorAll('button').forEach(button => {
        if (!button.hasAttribute('data-room-disabled-after-save')) button.dataset.roomDisabledAfterSave = String(button.disabled);
        button.disabled = true;
      });
      const rules = /** @type {HTMLDetailsElement} */ (detail.querySelector('.shop-detail-rules'));
      if (rules) rules.open = rulesOpen;
      const scroller = detail.querySelector('.shop-detail-scroll');
      if (scroller) scroller.scrollTop = scrollTop;
      if (detailHadFocus) {
        const previousFocus = document.activeElement;
        const restoreFocus = () => {
          if (!detail.isConnected || (document.activeElement !== previousFocus && document.activeElement !== document.body)) return;
          const sameAction = [...detail.querySelectorAll('button:not(:disabled)')].find(button => /** @type {HTMLElement} */ (button).dataset.act === focusedAction);
          const nextAction = (focusedSummary ? rules?.querySelector('summary') : sameAction) || detail.querySelector('.shop-detail-buy:not(:disabled), .shop-detail-done, .shop-detail-bag')
            || detail.querySelector('.shop-detail-close:not(:disabled)')
            || detail.querySelector('.shop-detail-dismiss:not(:disabled)');
          (/** @type {HTMLElement} */ (nextAction || document.querySelector(`.shop-board-grid .shop-preview[data-i="${getSelectedIndex()}"]`)))?.focus({ preventScroll:true });
        };
        if (isSaving()) pendingTradeFocus = restoreFocus;
        else restoreFocus();
      }
    }
  }
  function syncSlotSelection(selectedIndex) {
    document.querySelectorAll('.shop-board-grid .shop-slot').forEach((slot, index) => {
      const selected = index === selectedIndex;
      if (slot.classList.contains('selected') !== selected) slot.classList.toggle('selected', selected);
      const preview = slot.querySelector('.shop-preview');
      const pressed = String(selected);
      if (preview && preview.getAttribute('aria-pressed') !== pressed) preview.setAttribute('aria-pressed', pressed);
    });
  }

  function closeShopInspection() {
    if (getSelectedIndex() == null) return;
    const previousIndex = getSelectedIndex();
    setSelectedIndex(null);
    const detail = document.querySelector('.shop-market .shop-detail');
    const close = { detail, cancel:null };
    inspectionClose = close;
    const finish = () => {
      if (inspectionClose !== close) return;
      inspectionClose = null;
      if (detail) {
        /** @type {HTMLElement} */ (detail).hidden = true; detail.innerHTML = ''; /** @type {HTMLElement} */ (detail).inert = false;
        setInspectionBackground(detail.closest('.shop-market'), false);
        watchInspectionMotion(detail);
        delete /** @type {HTMLElement} */ (detail).dataset.shopMotion;
      }
      if (detail?.isConnected) /** @type {HTMLElement} */ (document.querySelector(`.shop-board-grid .shop-preview[data-i="${previousIndex}"]`))?.focus({ preventScroll:true });
    };
    if (detail && !reduceMotion()) {
      /** @type {HTMLElement} */ (detail).inert = true;
      /** @type {HTMLElement} */ (detail).dataset.shopMotion = 'out';
      watchInspectionMotion(detail);
      close.cancel = completeSurfaceMotion(detail, finish, { name:'shop-detail-out', duration:motionTiming.exit });
    } else finish();
    syncSlotSelection(null);
  }
  function open(i, root) {
    const detail = /** @type {HTMLElement} */ (document.querySelector('.shop-market .shop-detail'));
    if (getSelectedIndex() === i && detail && !detail.hidden && !detail.inert && !inspectionClose) return;
    if (inspectionClose) { inspectionClose.cancel?.(); inspectionClose = null; }
    setSelectedIndex(i);
    syncSlotSelection(i);
    if (detail) {
      watchInspectionMotion(detail);
      detail.inert = false;
      detail.hidden = false;
      setInspectionBackground(root, true);
      detail.innerHTML = renderDetailHTML();
      if (reduceMotion()) delete detail.dataset.shopMotion;
      else {
        detail.dataset.shopMotion = 'in';
        watchInspectionMotion(detail, () => {
          delete detail.dataset.shopMotion;
          watchInspectionMotion(detail);
        });
      }
      /** @type {HTMLElement} */ (detail.querySelector('.shop-detail-close'))?.focus({ preventScroll:true });
    }
  }

  function takePendingFocus() {
    const focus = pendingTradeFocus;
    pendingTradeFocus = null;
    return focus;
  }

  return { setBackground:setInspectionBackground, cancel:cancelInspectionMotion,
    isClosing:() => !!inspectionClose, open, close:closeShopInspection, refresh, takePendingFocus };
}
