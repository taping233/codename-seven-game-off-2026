import { retargetVisual, clearVisual } from './target-motion.js';
import { motionTiming, motionEasing, motionReduced } from './motion-presets.js';
import { quietFeedback } from './feedback-theme.js';
import { createPageSurfaceLifetime } from './page-surface-lifetime.js';
import '../../css/card-state-motion.css';

const flights = new Set();
const receipts = new Map();
let geometryObserver = null, geometryFrame = null, geometryPreference = null;
function refreshFlights() {
  for (const flight of [...flights]) flight.refreshGeometry();
}
function scheduleGeometry() {
  if (!flights.size || geometryFrame !== null) return;
  geometryFrame = requestAnimationFrame(() => { geometryFrame = null; refreshFlights(); });
}
function watchGeometry() {
  if (geometryObserver) return;
  // Ancestor and sibling layout changes outside the overlay also move endpoints.
  geometryObserver = new MutationObserver(scheduleGeometry);
  geometryObserver.observe(document.body, { childList:true, subtree:true, attributes:true, attributeFilter:['hidden', 'class'] });
  geometryPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  geometryPreference?.addEventListener?.('change', refreshFlights);
  window.addEventListener('scroll', scheduleGeometry, { capture:true, passive:true });
  window.addEventListener('resize', scheduleGeometry, { passive:true });
}
function releaseGeometry() {
  if (flights.size) return;
  geometryObserver?.disconnect(); geometryObserver = null;
  if (geometryFrame !== null) cancelAnimationFrame(geometryFrame);
  geometryFrame = null;
  geometryPreference?.removeEventListener?.('change', refreshFlights); geometryPreference = null;
  window.removeEventListener('scroll', scheduleGeometry, true);
  window.removeEventListener('resize', scheduleGeometry);
}
// Fixed-position CSS still lives inside the html zoom; write unscaled layout values.
const layoutRect = element => window.SDT?.UiScale?.rect(element) || element.getBoundingClientRect();
function visible(element) {
  if (!element?.isConnected || element.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  const box = element.getBoundingClientRect();
  if (!(box.width > 0 && box.height > 0)) return false;
  for (let parent = element; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (parent !== element && /auto|scroll|hidden|clip/.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) {
      const clip = parent.getBoundingClientRect();
      if (clip.width && clip.height && (box.right <= clip.left || box.left >= clip.right || box.bottom <= clip.top || box.top >= clip.bottom)) return false;
    }
  }
  return box.bottom > 0 && box.right > 0 && box.left < window.innerWidth && box.top < window.innerHeight;
}
export function clearRewardAcquisition(host, owner) {
  for (const flight of [...flights]) if ((!host || host === flight.host) && (owner === undefined || owner === flight.owner)) flight.dispose();
}

// Called only after the shared successful-grant hook. Missing endpoints use its existing reveal queue.
/** @param {HTMLElement} stage @param {{id?: string, name?: string}} card @param {{mode?: string, token?: unknown, count?: number, sceneSelector?: string, owner?:unknown, isCurrent?:()=>boolean}} [options] */
export function showRewardAcquisition(stage, card, { mode = 'chest', token, count = 1, sceneSelector = '.reward-replica,.cqo-overview', owner, isCurrent = () => true } = {}) {
  if (!stage?.isConnected || !isCurrent() || quietFeedback() || motionReduced()) return false;
  if (sceneSelector && !stage.querySelector(sceneSelector)) return false;
  const source = /** @type {HTMLElement} */ ([.../** @type {NodeListOf<HTMLElement>} */ (stage.querySelectorAll('[data-reward-card]'))]
    .find(element => element.dataset.rewardCard === String(card.id || card.name))?.querySelector('.reward-card'));
  const findTarget = () => [.../** @type {NodeListOf<HTMLElement>} */ (stage.querySelectorAll('[data-card-receive-anchor="bag"],.reward-capacity,[data-act="entrySupplyBag"]'))].find(visible);
  let target = findTarget();
  const face = /** @type {HTMLElement} */ (source?.querySelector('.hs-card'));
  if (!face || !visible(source) || !target) return false;
  const host = /** @type {HTMLElement} */ (stage.closest('#overlay')) || stage.parentElement;
  if (!host || host.hidden || host.dataset.uiClosing || host.classList.contains('closing')) return false;
  // The owner distinguishes reward queues that reuse the same run token.
  for (const flight of [...flights]) if (flight.host === host && (flight.owner !== owner || flight.token !== token || flight.mode !== mode)) flight.dispose();
  const start = layoutRect(source);
  const node = document.createElement('div');
  node.className = 'reward-acquisition-card'; node.inert = true; node.setAttribute('aria-hidden','true');
  node.style.cssText = `left:${start.left}px;top:${start.top}px;width:${start.width}px;height:${start.height}px`;
  const clone = /** @type {HTMLElement} */ (face.cloneNode(true));
  for (const element of [clone, .../** @type {NodeListOf<HTMLElement>} */ (clone.querySelectorAll('*'))]) {
    element.removeAttribute('id'); element.removeAttribute('tabindex');
  }
  // The holder keeps its live endpoint; the face plays one short lift/shrink.
  // Retargeting the holder never restarts the face or extends the grant receipt.
  const body = document.createElement('div'); body.className = 'reward-acquisition-body';
  body.style.setProperty('--reward-flight-duration', `${motionTiming.acquire}ms`);
  body.append(clone); node.append(body); document.body.append(node);
  if (count > 1) {
    const badge = document.createElement('span'); badge.className = 'reward-acquisition-count';
    badge.textContent = `×${count}`; body.append(badge);
  }
  const nodes = new Set([node]);
  const deadline = performance.now() + motionTiming.acquire;
  let revision = 0, arrival = null, endKey = '', arrivalKey = '', disposed = false, lifetime;
  const keyFor = box => [box.left, box.top, box.width, box.height].join(',');
  const flight = { host, stage, token, mode, owner, refreshGeometry, dispose() {
    if (disposed) return;
    disposed = true;
    revision++;
    lifetime?.dispose();
    if (receipts.get(host)?.owner === flight) receipts.delete(host);
    for (const item of nodes) { clearVisual(item); item.remove(); }
    nodes.clear(); flights.delete(flight);
    releaseGeometry();
  } };
  lifetime = createPageSurfaceLifetime(stage, { overlay:document.body,
    isCurrent:() => isCurrent() && host.isConnected && host.contains(stage) && !host.hidden
      && !host.dataset.uiClosing && !host.classList.contains('closing')
      && (!sceneSelector || !!stage.querySelector(sceneSelector)),
    onInvalidate:() => flight.dispose(),
  });
  function current() {
    if (disposed) return false;
    if (lifetime.current()) return true;
    flight.dispose(); return false;
  }
  function placeArrival(box) {
    if (!current()) return;
    box ??= layoutRect(target);
    const key = keyFor(box);
    if (key === arrivalKey) return;
    arrivalKey = key;
    Object.assign(arrival.style, { left: `${box.left - 4}px`, top: `${box.top - 4}px`, width: `${box.width + 8}px`, height: `${box.height + 8}px` });
  }
  function travel(end) {
    if (!current()) return;
    end ??= layoutRect(target);
    const currentRevision = ++revision;
    endKey = keyFor(end);
    const run = retargetVisual(node, {
      x: end.left + end.width / 2 - start.left - start.width / 2,
      y: end.top + end.height / 2 - start.top - start.height / 2,
      scale: 1, rotate: 0, opacity: 1,
    }, { duration: Math.max(0, deadline - performance.now()), easing: motionEasing.travel });
    run.finished.then(completed => {
      if (!current() || revision !== currentRevision) return;
      if (!completed) { flight.dispose(); return; }
      const currentTarget = findTarget();
      if (!currentTarget) { flight.dispose(); return; }
      const currentEnd = layoutRect(currentTarget);
      if (currentTarget !== target || keyFor(currentEnd) !== endKey) { target = currentTarget; travel(currentEnd); return; }
      clearVisual(node); node.remove(); nodes.delete(node);
      const shared = receipts.get(host);
      if (shared) { shared.detach(); arrival = shared.node; }
      else {
        arrival = document.createElement('i');
        arrival.className = 'reward-acquisition-arrival'; arrival.setAttribute('aria-hidden','true');
      }
      placeArrival(); document.body.append(arrival); nodes.add(arrival);
      receipts.set(host, { node: arrival, owner: flight, detach() { nodes.delete(arrival); flight.dispose(); } });
      retargetVisual(arrival, { opacity: 0, scale: 1.035 }, { from: { opacity: .65, scale: 1 }, duration: motionTiming.change }).finished.then(() => {
        if (current()) flight.dispose();
      });
    });
  }
  function refreshGeometry() {
    if (!current()) return;
    if (motionReduced()) { flight.dispose(); return; }
    const replacement = findTarget();
    if (!replacement) return;
    const box = layoutRect(replacement);
    const moved = replacement !== target || keyFor(box) !== endKey;
    target = replacement;
    if (arrival) placeArrival(box); else if (moved) travel(box);
  }
  flights.add(flight);
  watchGeometry();
  if (flights.size > 8) [...flights][0].dispose();
  travel();
  return true;
}
