import { FEEDBACK_TIMING, quietFeedback } from './feedback-theme.js';
import { rewardRarity, hasRareReveal } from './rarity-reveal.js';
import { clearRewardAcquisition, showRewardAcquisition } from './reward-acquisition-motion.js';
import { createPageSurfaceLifetime } from './page-surface-lifetime.js';

// Successfully granted rewards only. Presentation never grants or retries a card.
const states = new Map();
const CARD_WIDTH = 240;
const CARD_FEEDBACK_LAYOUT = Object.freeze({
  width: CARD_WIDTH, height: CARD_WIDTH * 1.5, laneGap: 48,
  captionFont: 21, captionGap: 6, centerY: .5,
});
// Read the existing scale service lazily; importing feedback must not initialize the app.
const rect = element => window.SDT?.UiScale?.rect(element) || element.getBoundingClientRect();
const reduced = quietFeedback;
export function clearCardFeedback(host) {
  clearRewardAcquisition(host);
  for (const [key, state] of [...states]) {
    if (host && key !== host) continue;
    disposeState(state);
  }
}
function disposeState(state) {
  if (state.disposed) return;
  state.disposed = true;
  state.lifetime?.dispose();
  clearRewardAcquisition(state.host, state);
  for (const timer of state.timers) clearTimeout(timer);
  state.timers.clear();
  for (const animation of state.animations) animation.cancel();
  state.animations.clear(); state.queue.length = 0;
  state.layer.remove();
  if (states.get(state.host) === state) states.delete(state.host);
}
const currentState = state => !state.disposed && states.get(state.host) === state && !!state.lifetime?.current();
function ensureCurrent(state) {
  if (currentState(state)) return true;
  disposeState(state); return false;
}
function later(state, fn, ms) {
  if (!ensureCurrent(state)) return null;
  const timer = setTimeout(() => { state.timers.delete(timer); if (ensureCurrent(state)) fn(); }, ms);
  state.timers.add(timer);
  return timer;
}
function animate(state, node, frames, options) {
  if (!ensureCurrent(state) || !node.animate) return;
  const animation = node.animate(frames, options);
  state.animations.add(animation);
  animation.onfinish = () => {
    if (!ensureCurrent(state)) return;
    if (options.fill === 'forwards' || options.fill === 'both') node.remove();
    state.animations.delete(animation); animation.cancel();
  };
}
function visibleBagAnchor(element, stage) {
  const box = rect(element), style = getComputedStyle(element);
  if (!(box.width > 0 && box.height > 0) || element.closest('[hidden], [inert], [aria-hidden="true"]')
    || style.display === 'none' || style.visibility === 'hidden') return false;
  const host = stage.closest('#overlay') || stage;
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const clipping = getComputedStyle(parent);
    if (parent === host || /auto|scroll|hidden|clip/.test(`${clipping.overflow} ${clipping.overflowX} ${clipping.overflowY}`)) {
      const bounds = rect(parent);
      if (bounds.width > 0 && bounds.height > 0 && (box.left >= bounds.left + bounds.width || box.left + box.width <= bounds.left
        || box.top >= bounds.top + bounds.height || box.top + box.height <= bounds.top)) return false;
    }
    if (parent === host) break;
  }
  return true;
}
function bagTargetFor(stage) {
  for (const selector of ['[data-card-receive-anchor="bag"]', '.reward-capacity', '[data-act="entrySupplyBag"]']) {
    for (const element of stage.querySelectorAll(selector)) {
      if (visibleBagAnchor(element, stage)) return element;
    }
  }
  return null; // Missing endpoints keep the granted-card reveal in place.
}
function present(state, item, lane) {
  if (!ensureCurrent(state)) return;
  const { reward, count } = item, { stage, host } = state;
  const origin = rect(host), area = rect(stage);
  const layout = CARD_FEEDBACK_LAYOUT;
  const x = area.left - origin.left + area.width * .5 + (lane - .5) * (layout.width + layout.laneGap);
  const y = area.top - origin.top + area.height * layout.centerY;
  const node = document.createElement('div');
  node.className = 'bt-card-reveal'; node.dataset.kind = 'bag';
  node.style.cssText = `left:${x - layout.width / 2}px;top:${y - layout.height / 2}px`;
  const face = document.createElement('div'); face.className = 'bt-card-reveal-face';
  const card = reward.card;
  const rarity = rewardRarity(card);
  const rare = hasRareReveal(rarity);
  if (rare) { node.dataset.rarity = rarity; node.dataset.rareReveal = 'true'; }
  if (card && window.SDT?.Cards?.cardHTML) face.innerHTML = window.SDT.Cards.cardHTML(card, 'sm');
  else { const name = document.createElement('b'); name.textContent = reward.name; face.append(name); }
  if (!ensureCurrent(state)) return;
  const caption = document.createElement('span'); caption.className = 'bt-card-reveal-caption';
  caption.textContent = `${rare ? `${rarity} · ` : ''}已入背包${count > 1 ? ` ×${count}` : ''}`;
  node.append(face, caption); state.layer.append(node);
  for (const element of /** @type {NodeListOf<HTMLButtonElement>} */ (node.querySelectorAll('[tabindex],button,a,input'))) element.setAttribute('tabindex','-1');
  node.inert = true;
  const quiet = reduced();
  node.dataset.reducedMotion = String(quiet);
  if (!quiet) animate(state, node, [{opacity:0,transform:'translateY(16px) scale(.82)'},{opacity:1,transform:'none'}], {duration:FEEDBACK_TIMING.enter,easing:FEEDBACK_TIMING.ease});
  later(state, () => {
    const target = bagTargetFor(state.stage);
    if (target && !quiet) {
      const end = rect(target), current = rect(node);
      const dx = end.left + end.width / 2 - current.left - current.width / 2;
      const dy = end.top + end.height / 2 - current.top - current.height / 2;
      animate(state, node, [{transform:'none',opacity:1},{transform:`translate(${dx * .45}px,${dy * .35 - 25}px) scale(.8)`,opacity:1,offset:.45},{transform:`translate(${dx}px,${dy}px) scale(.16)`,opacity:0}], {duration:FEEDBACK_TIMING.travel,easing:FEEDBACK_TIMING.ease,fill:'forwards'});
      // The arrival ring stays separate from its destination control.
      const ring = document.createElement('i'); ring.className = 'bt-card-arrival';
      ring.style.cssText = `left:${end.left-origin.left+end.width/2-30}px;top:${end.top-origin.top+end.height/2-30}px`;
      state.layer.append(ring);
      animate(state, ring, [{opacity:0,transform:'scale(.5)'},{opacity:.85,offset:.65},{opacity:0,transform:'scale(1.8)'}], {duration:600,fill:'both'});
      later(state, () => ring.remove(), 620);
    } else if (!quiet) animate(state, node, [{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-24px) scale(.9)'}], {duration:260,fill:'forwards'});
    later(state, () => { node.remove(); state.active--; pump(state); }, quiet ? 200 : 380);
  }, quiet ? 700 : rare ? 1150 : FEEDBACK_TIMING.hold);
}
function pump(state) {
  if (!ensureCurrent(state)) return;
  while (state.active < 2 && state.queue.length) {
    if (!ensureCurrent(state)) return;
    const lane = state.nextLane++ % 2;
    state.active++; present(state, state.queue.shift(), lane);
  }
}
/** @param {HTMLElement} stage
 * @param {{name:string, card:any, count?:number}[]} [rewards]
 * @param {{mode?:string, token?:unknown, sceneSelector?:string, isCurrent?:()=>boolean}} [options] */
export function showRewardResultFeedback(stage, rewards = [], { mode = 'chest', token,
  sceneSelector = '.reward-replica,.cqo-overview', isCurrent = () => true } = {}) {
  if (!stage?.isConnected) return;
  const host = /** @type {HTMLElement | null} */ (stage.closest('#overlay') || stage.parentElement);
  if (!host) return;
  const sourceCurrent = () => isCurrent() && (!sceneSelector || !!stage.querySelector(sceneSelector))
    && host.isConnected && host.contains(stage) && !host.hidden && !host.dataset.uiClosing && !host.classList.contains('closing');
  if (!sourceCurrent()) return;
  let state = states.get(host);
  if (state && (state.token !== token || state.stage !== stage || state.mode !== mode
      || state.sceneSelector !== sceneSelector || !currentState(state))) { disposeState(state); state = null; }
  const eligible = rewards.filter(reward => reward.name && reward.card);
  if (!eligible.length) return;
  if (!state) {
    const layer = document.createElement('div'); layer.className = 'bt-card-feedback-layer sdt-feedback-theme'; layer.setAttribute('aria-hidden','true');
    for (const [property, value] of Object.entries(CARD_FEEDBACK_LAYOUT)) {
      if (property !== 'centerY') layer.style.setProperty(`--card-feedback-${property}`, `${value}px`);
    }
    host.append(layer);
    state = { host, stage, token, mode, sceneSelector, layer, queue:[], active:0, nextLane:0,
      timers:new Set(), animations:new Set(), seen:new WeakSet(), disposed:false, lifetime:null };
    states.set(host,state);
    const owner = state;
    state.lifetime = createPageSurfaceLifetime(stage, { overlay:stage.ownerDocument.body, isCurrent:sourceCurrent,
      onInvalidate:() => disposeState(owner) });
  }
  for (const reward of eligible) {
    if (!ensureCurrent(state)) return;
    if (state.seen.has(reward)) continue;
    state.seen.add(reward);
    if (showRewardAcquisition(stage, reward.card, { mode, token, sceneSelector,
      isCurrent:() => currentState(state), owner:state, count:reward.count })) continue;
    const last = state.queue.at(-1);
    if (last && last.reward.name === reward.name) last.count += reward.count || 1;
    else state.queue.push({reward,count:reward.count || 1});
  }
  if (!ensureCurrent(state)) return;
  // Long bursts keep the recent visual queue bounded.
  if (state.queue.length > 8) {
    const overflow = state.queue.splice(0,state.queue.length-8).reduce((sum,item) => sum+item.count,0);
    state.overflow = (state.overflow || 0) + overflow;
    let badge = /** @type {HTMLElement} */ (state.layer.querySelector('.bt-card-feedback-overflow'));
    if (!badge) { badge=document.createElement('span'); badge.className='bt-card-feedback-overflow'; state.layer.append(badge); }
    badge.textContent = `另 ${state.overflow} 次卡牌动态已结算`;
    if (state.overflowTimer) { clearTimeout(state.overflowTimer); state.timers.delete(state.overflowTimer); }
    state.overflowTimer = later(state, () => { badge.remove(); state.overflow=0; state.overflowTimer=null; }, 1800);
  }
  pump(state);
}
const clearAll = () => clearCardFeedback();
const onMode = event => { for (const state of [...states.values()]) if (event.detail !== state.mode) disposeState(state); };
document.addEventListener('sdt-overlay-close',clearAll);
document.addEventListener('sdt-overlay-mode',onMode);
if (import.meta.hot) import.meta.hot.dispose(() => { clearAll(); document.removeEventListener('sdt-overlay-close',clearAll); document.removeEventListener('sdt-overlay-mode',onMode); });
