import { resolveRunGuideStep } from './beginner-practice.js';
import { guidePreferenceEvent, runGuideEnabled, setRunGuideEnabled } from './beginner-practice-entry.js';
import { uiText } from './game-language.js';
import { rect } from './ui-scale.js';
import '../../css/beginner-practice.css';

const focusPadding = 8;
const arrowSpace = 64;
const intersects = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;

// Hints follow the live screen. They never dispatch a game action or replace its controls.
export function installRunGuide({ game, getActiveSlot, getReachableNodes = () => [], document:doc }) {
  const view = doc.defaultView;
  const viewport = doc.getElementById('viewport');
  const overlay = doc.getElementById('overlay');
  if (!view || !viewport || !overlay) return;
  const panel = doc.createElement('aside');
  panel.className = 'run-guide';
  panel.innerHTML = `<div class="run-guide-art" aria-hidden="true"></div>
    <div class="run-guide-text" role="status"><small></small><strong></strong><p></p></div>
    <button type="button" class="run-guide-hide"></button>`;
  const label = panel.querySelector('small');
  const title = panel.querySelector('strong'), hint = panel.querySelector('p');
  const hide = panel.querySelector('button');
  const focus = doc.createElement('div');
  focus.className = 'run-guide-focus';
  focus.setAttribute('aria-hidden', 'true');
  let slot, enabled, current, host, mapNodes = [], lastFocus = '', frame = 0, tracking = 0;
  function clear() {
    view.clearTimeout(tracking);
    tracking = 0;
    current?.target?.removeAttribute('data-run-guide-target');
    current = null;
    lastFocus = '';
    focus.remove();
    panel.remove();
  }

  function targetRect(target, bounds) {
    if (!target?.isConnected) return null;
    if (!target.matches('canvas')) return rect(target);
    if (game.state !== 'idle' || !game.cam) return null;
    const canvas = rect(target);
    for (const node of mapNodes) {
      const point = game.cam.worldToScreen(node.x, node.y);
      const x = canvas.left + point.x, y = canvas.top + point.y;
      if (x < canvas.left + 24 || x > canvas.right - 24 || y < canvas.top + 24 || y > canvas.bottom - 24) continue;
      const box = {left:x - 30, top:y - 30, right:x + 30, bottom:y + 30};
      if (intersects(box, bounds)) return box;
    }
    return null;
  }

  function updateFocus() {
    const target = current?.target;
    if (!host || !target) { focus.hidden = true; return; }
    const bounds = rect(host);
    const box = targetRect(target, bounds);
    if (!box || box.right - box.left <= 0 || box.bottom - box.top <= 0 || !intersects(box, bounds)) {
      focus.hidden = true;
      lastFocus = '';
      return;
    }
    const left = Math.max(0, box.left - bounds.left - focusPadding);
    const top = Math.max(0, box.top - bounds.top - focusPadding);
    const right = Math.min(bounds.width, box.right - bounds.left + focusPadding);
    const bottom = Math.min(bounds.height, box.bottom - bounds.top + focusPadding);
    const key = [left, top, right, bottom, bounds.width, bounds.height].map(Math.round).join(',');
    if (key === lastFocus) return;
    lastFocus = key;
    const arrow = top >= arrowSpace ? 'above' : bounds.height - bottom >= arrowSpace ? 'below'
      : left >= arrowSpace ? 'left' : 'right';
    focus.style.left = `${left}px`;
    focus.style.top = `${top}px`;
    focus.style.width = `${right - left}px`;
    focus.style.height = `${bottom - top}px`;
    focus.dataset.arrow = arrow;
    focus.dataset.shape = target.matches('canvas') ? 'node' : 'control';
    focus.hidden = false;

    // Keep the copy clear of the lit target and the arrow.
    const protectedArea = {
      left:bounds.left + left - (arrow === 'left' ? arrowSpace : 0),
      top:bounds.top + top - (arrow === 'above' ? arrowSpace : 0),
      right:bounds.left + right + (arrow === 'right' ? arrowSpace : 0),
      bottom:bounds.top + bottom + (arrow === 'below' ? arrowSpace : 0),
    };
    panel.dataset.placement = current.placement;
    delete panel.dataset.dock;
    if (intersects(protectedArea, rect(panel))) {
      panel.dataset.placement = current.placement === 'right' ? 'left' : 'right';
      if (intersects(protectedArea, rect(panel))) panel.dataset.dock = 'bottom';
    }
  }

  function trackFocus() {
    updateFocus();
    // Camera motion, scrolling and fanned hand layouts can move the target with no DOM mutation.
    tracking = current?.target ? view.setTimeout(trackFocus, 64) : 0;
  }
  function refresh() {
    frame = 0;
    const active = getActiveSlot();
    if (active !== slot) { clear(); slot = active; enabled = runGuideEnabled(slot); }
    if (!enabled || game.nestActive) {
      if (current) clear();
      return;
    }
    if (overlay.classList.contains('closing') || overlay.hasAttribute('data-visual-pending')
      || doc.querySelector('.page-loading, .lingang-map-entry-prelude, .page-visual-handoff')) {
      clear();
      return;
    }
    const step = resolveRunGuideStep({game, document:doc});
    if (!step) { clear(); return; }
    host = overlay.hidden ? viewport : overlay;
    // Opening the game overlay marks former map siblings inert before this panel is reparented.
    panel.removeAttribute('inert');
    if (step.target?.matches('canvas')) {
      mapNodes = step.id === 'entry-open' ? [game.nodePos?.[game.layerIdx]?.[game.trackPos]].filter(Boolean) : getReachableNodes();
    }
    if (current?.id === step.id && current.target === step.target && panel.parentElement === host
      && current.title === step.title && current.hint === step.hint) { updateFocus(); return; }
    if (current?.target !== step.target) current?.target?.removeAttribute('data-run-guide-target');
    current = step;
    if (step.target && !step.target.matches('canvas')) step.target.setAttribute('data-run-guide-target', '');
    panel.setAttribute('aria-label', uiText('局内新手引导', 'Expedition tutorial'));
    label.textContent = uiText('行动指引', 'Action Guide');
    const hideLabel = uiText('关闭局内引导', 'Hide the expedition tutorial');
    hide.setAttribute('aria-label', hideLabel);
    hide.title = hideLabel;
    hide.textContent = uiText('关闭引导', 'Hide Guide');
    title.textContent = step.title;
    hint.textContent = step.hint;
    panel.dataset.topic = step.id.split('-')[0];
    panel.dataset.placement = step.placement;
    if (panel.parentElement !== host) host.append(focus, panel);
    lastFocus = '';
    view.clearTimeout(tracking);
    trackFocus();
  }
  function schedule() {
    if (!frame) frame = view.requestAnimationFrame(refresh);
  }
  function preferenceChanged() { enabled = runGuideEnabled(slot); schedule(); }
  function handleInput(event) {
    if (current?.id === 'extract-done' && event.type === 'click' && current.target?.contains(event.target)) {
      setRunGuideEnabled(slot, false, doc);
    }
    schedule();
  }
  hide.addEventListener('click', () => {
    if (slot !== getActiveSlot()) return;
    setRunGuideEnabled(slot, false, doc);
    if (current?.target?.isConnected) current.target.focus?.({preventScroll:true});
    clear();
  });
  // Observe only semantic changes. Combat animations, FPS text and canvas frames do not drive the guide.
  const relevant = '#ovBody, .battle-stage, .sts-hand, .bt-foe, #btSelf, .bt-card, .shop-detail, .lg-node-preview, .lg-node-go, .map-route-nav, [data-map-next], .lingang-game-ui, .expedition-map-preview, .page-visual-handoff, .page-loading, .lingang-map-entry-prelude, #cardZoom';
  const observer = new view.MutationObserver(records => {
    if (records.some(record => {
      if (record.target === doc.documentElement || record.target === doc.body || record.target === overlay) return true;
      if (enabled === false && slot === getActiveSlot()) return false;
      if (record.type === 'attributes') return record.target.matches?.(relevant) || record.target.hasAttribute?.('data-act');
      return [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 &&
        (node.matches(relevant) || record.target.id === 'ovBody' || node.hasAttribute('data-act')));
    })) schedule();
  });
  observer.observe(viewport, {subtree:true, childList:true, attributes:true,
    attributeFilter:['hidden','inert','disabled','aria-pressed','data-phase','data-state','data-hand-state','data-battle-entry','data-map-recommended','data-visual-pending','class']});
  // The map-entry and page-reveal covers are direct children of body, outside the viewport.
  observer.observe(doc.body, {childList:true, attributes:true, attributeFilter:['data-state','class']});
  observer.observe(doc.documentElement, {attributes:true, attributeFilter:['lang']});
  doc.addEventListener('sdt-overlay-mode', schedule);
  doc.addEventListener('sdt-overlay-close', schedule);
  doc.addEventListener('sdt-overlay-hidden', schedule);
  doc.addEventListener(guidePreferenceEvent, preferenceChanged);
  doc.addEventListener('click', handleInput, true);
  doc.addEventListener('keyup', schedule);
  view.addEventListener('storage', preferenceChanged);
  schedule();
  return () => {
    observer.disconnect();
    view.cancelAnimationFrame(frame);
    doc.removeEventListener('sdt-overlay-mode', schedule);
    doc.removeEventListener('sdt-overlay-close', schedule);
    doc.removeEventListener('sdt-overlay-hidden', schedule);
    doc.removeEventListener(guidePreferenceEvent, preferenceChanged);
    doc.removeEventListener('click', handleInput, true);
    doc.removeEventListener('keyup', schedule);
    view.removeEventListener('storage', preferenceChanged);
    clear();
  };
}
