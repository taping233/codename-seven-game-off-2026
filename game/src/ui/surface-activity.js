import { motionReduced } from './motion-presets.js';

// Visibility ownership is independent of routes. Observe the retained surface's
// ancestors, not every changing card or animated inline style in the document.
/** @param {HTMLElement} root
 * @param {{isActive?: () => boolean, extraRoots?: HTMLElement[], onChange?: (active: boolean) => void, onRefresh?: (active: boolean) => void}} [options] */
export function watchSurfaceActivity(root, { isActive = () => true, extraRoots = [],
  onChange = () => {}, onRefresh = () => {} } = {}) {
  const document = root.ownerDocument, window = document.defaultView;
  let active, disposed = false, suspended = false, queued = false;
  let watchedBlockers = new Set();
  const blockers = '.action-confirmation:not(.confirmation-leaving),.page-loading:not(.leaving),'
    + '[data-dialog-surface]:not([hidden]):not([inert]),#sugLayer:not([hidden]):not([inert]):not(.scr-out)';
  const refresh = () => {
    queued = false;
    if (disposed) return;
    const locallyActive = !!root?.isConnected && !document.hidden && !suspended
      && !root.closest('[hidden],[inert],[aria-hidden="true"],.closing,[data-ui-closing],[data-visual-pending]');
    let blocked = false;
    if (locallyActive) {
      // One discovery pass serves subscriptions and the active blocker check.
      const candidates = document.querySelectorAll('.action-confirmation,.page-loading,[data-dialog-surface],#sugLayer');
      let blockersChanged = candidates.length !== watchedBlockers.size;
      if (!blockersChanged) for (const node of candidates) {
        if (!watchedBlockers.has(node)) { blockersChanged = true; break; }
      }
      if (blockersChanged) {
        blockerObserver.disconnect();
        watchedBlockers = new Set(candidates);
        for (const blocker of watchedBlockers) {
          blockerObserver.observe(blocker, { attributes:true, attributeFilter:['class','hidden','inert','data-dialog-surface'] });
        }
      }
      for (const node of candidates) {
        if (node.matches(blockers) && node !== root && !node.contains(root) && !node.closest('[hidden]')) { blocked = true; break; }
      }
    } else if (watchedBlockers.size) {
      // Existing ancestor/document listeners rediscover blockers when this surface resumes.
      blockerObserver.disconnect();
      watchedBlockers.clear();
    }
    const next = locallyActive && !blocked && isActive();
    if (next !== active) {
      active = next;
      root.dataset.uiActivity = active ? 'active' : 'paused';
      onChange(active);
    }
    onRefresh(active);
  };
  const schedule = () => { if (!queued && !disposed) { queued = true; queueMicrotask(refresh); } };
  const observer = new MutationObserver(schedule);
  const blockerObserver = new MutationObserver(schedule);
  for (let host = root; host; host = host.parentElement) {
    observer.observe(host, { attributes:true, childList:host !== root, attributeFilter:[
      'class','hidden','inert','aria-hidden','open','data-ui-closing','data-visual-pending','data-home-phase','data-dialog-surface',
    ] });
  }
  for (const host of extraRoots) if (host) observer.observe(host, {
    attributes:true, attributeFilter:['class','hidden','inert','open'],
  });
  const hide = () => { suspended = true; refresh(); };
  const show = () => { suspended = false; refresh(); };
  document.addEventListener('visibilitychange', refresh);
  const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  preference?.addEventListener('change', refresh);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    blockerObserver.disconnect();
    watchedBlockers.clear();
    document.removeEventListener('visibilitychange', refresh);
    preference?.removeEventListener('change', refresh);
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', show);
    delete root.dataset.uiActivity;
  };
  refresh();
  return { refresh, active:() => !!active, dispose };
}

// Only media that this controller paused may resume; finite navigation motion
// remains with its existing completion owner. Replaced media sources stay stopped.
export function manageSurfaceActivity(root) {
  const document = root.ownerDocument, window = document.defaultView;
  const media = new Set(root.querySelectorAll('video,audio'));
  const pausedMedia = new Map();
  const loops = new Set();
  const pausedLoops = new Set();
  const regions = new Set();
  const animationTargets = new Set();
  let active = false, disposed = false, queued = false, reduced = false;
  let animationFrame = null;
  const sourceOf = node => node.srcObject || node.src || [...node.querySelectorAll('source')]
    .map(source => `${source.src}|${source.type}|${source.media}`).join('\n') || node.currentSrc || '';
  const visible = node => node?.isConnected && root.contains(node)
    && !node.closest('[hidden],[inert],[aria-hidden="true"]')
    && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
  const trackLoop = animation => {
    if (loops.has(animation) || animation.effect?.getTiming().iterations !== Infinity) return false;
    loops.add(animation);
    return true;
  };
  const syncLoops = animations => {
    const availability = new Map(), pause = [], resume = [];
    for (const animation of animations) {
      const node = animation.effect?.target;
      if (!node?.isConnected || !root.contains(node) || ['idle','finished'].includes(animation.playState)) {
        loops.delete(animation); pausedLoops.delete(animation); continue;
      }
      if (!availability.has(node)) availability.set(node, active && !reduced && visible(node));
      if (!availability.get(node) && animation.playState === 'running') pause.push(animation);
      else if (availability.get(node) && pausedLoops.has(animation)) resume.push(animation);
    }
    for (const animation of pause) {
      pausedLoops.add(animation); animation.pause();
    }
    for (const animation of resume) {
      pausedLoops.delete(animation);
      if (animation.playState === 'paused') animation.play();
    }
  };
  const syncMembers = () => {
    queued = false;
    if (disposed) return;
    for (const region of regions) region.getAnimations?.({ subtree:true }).forEach(trackLoop);
    regions.clear();
    for (const node of media) {
      if (!node.isConnected || !root.contains(node)) { media.delete(node); pausedMedia.delete(node); continue; }
      const available = active && visible(node);
      if (!available && !node.paused && !node.ended) {
        pausedMedia.set(node, sourceOf(node)); node.pause();
      } else if (available && pausedMedia.has(node)) {
        const source = pausedMedia.get(node);
        pausedMedia.delete(node);
        if (sourceOf(node) === source && node.paused && !node.ended) {
          try { node.play()?.catch(() => {}); } catch { /* Autoplay refusal keeps the poster. */ }
        }
      }
    }
    syncLoops(loops);
  };
  const schedule = () => { if (!queued && !disposed) { queued = true; queueMicrotask(syncMembers); } };
  const activity = watchSurfaceActivity(root, {
    onChange:value => {
      active = value;
      if (!active) regions.add(root);
      schedule();
    },
    onRefresh:() => {
      const next = motionReduced(document);
      if (next === reduced) return;
      if (active && next) regions.add(root);
      reduced = next;
      schedule();
    },
  });
  const addMedia = node => {
    if (!(node instanceof window.Element)) return false;
    const previous = media.size;
    if (node.matches('video,audio')) media.add(node);
    node.querySelectorAll('video,audio').forEach(item => media.add(item));
    return media.size !== previous;
  };
  const affectsMembers = target => {
    for (const node of media) if (target === node || target.contains(node)) return true;
    for (const animation of loops) {
      const node = animation.effect?.target;
      if (node && target.contains(node)) return true;
    }
    return false;
  };
  // Local tab/disclosure changes affect their media, not the whole page. Ignore
  // inline animation styles and unrelated selection classes in large card grids.
  const contentObserver = new MutationObserver(records => {
    let changed = false;
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) if (addMedia(node)) changed = true;
        for (const node of record.removedNodes) if (affectsMembers(node)) changed = true;
      } else {
        // Discover an existing native loop only when its region is actually hidden;
        // normal card selection classes never require a full animation enumeration.
        if (record.attributeName !== 'class' && record.target instanceof window.Element
          && (record.target.matches('[hidden],[inert],[aria-hidden="true"]')
            || record.target.matches('details:not([open])'))) {
          regions.add(record.target);
          changed = true;
        }
        if (affectsMembers(record.target)) changed = true;
      }
    }
    if (changed) schedule();
  });
  contentObserver.observe(root, { subtree:true, childList:true, attributes:true,
    attributeFilter:['hidden','inert','aria-hidden','open','class'] });
  const onPlay = event => {
    if (!(event.target instanceof window.HTMLMediaElement)) return;
    media.add(event.target);
    // Stop even a newly started video in a hidden child panel before it can play on.
    if ((!active || !visible(event.target)) && !event.target.paused) {
      pausedMedia.set(event.target, sourceOf(event.target)); event.target.pause();
    }
  };
  const syncNewAnimations = () => {
    animationFrame = null;
    if (disposed) return;
    const first = animationTargets.values().next().value;
    const animations = animationTargets.size === 1 ? first.getAnimations?.() : root.getAnimations?.({ subtree:true });
    const added = (animations || []).filter(animation => animationTargets.has(animation.effect?.target) && trackLoop(animation));
    animationTargets.clear();
    syncLoops(added);
  };
  const onAnimation = event => {
    if (!(event.target instanceof window.Element)) return;
    animationTargets.add(event.target);
    if (animationFrame === null) animationFrame = window.requestAnimationFrame(syncNewAnimations);
  };
  root.addEventListener('play', onPlay, true);
  root.addEventListener('animationstart', onAnimation, true);
  // CSS loops enroll through animationstart; native loops enroll at real pause boundaries.
  schedule();
  return () => {
    disposed = true;
    activity.dispose(); contentObserver.disconnect();
    root.removeEventListener('play', onPlay, true);
    root.removeEventListener('animationstart', onAnimation, true);
    if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
    animationTargets.clear(); regions.clear();
    media.clear(); pausedMedia.clear(); loops.clear(); pausedLoops.clear();
  };
}
