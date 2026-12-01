import { waitPageVisual } from './page-visual-ready.js';
import { motionReduced } from './motion-presets.js';
import { linkedAnimate } from './home-linked-interactions.js';
import { pageMotionProfile, pageMotionBlocks } from './page-motion-profiles.js';
import { baseNavigationTiming, baseNavigationEasing } from './navigation-motion.js';
import { transitionFrame } from './transition-handoff.js';
import { createDepartureCinematic } from './departure-cinematic.js';
import { beginLingangMapPrelude } from './lingang-map-entry-prelude.js';
import '../../css/expedition-transitions.css';

let handoff = null;
// 遮层先于 newRun 挂载，地图初始化与整备关层都在遮层下发生。
export function startDepartureHandoff(start, source, kind = 'departure', { useMapPrelude = false } = {}) {
  if (handoff) return handoff.promise;
  if (kind === 'departure' && useMapPrelude) {
    const operation = { promise:null };
    handoff = operation;
    const prelude = beginLingangMapPrelude({ isCurrent:() => handoff === operation });
    operation.promise = (async () => {
      try {
        if (prelude && !await prelude.black) return false;
        if (source && !source.isConnected) return false;
        // The character confirmation owns the destination paper and map reveal.
        return await start() !== false;
      } finally {
        prelude?.dispose();
        if (handoff === operation) handoff = null;
      }
    })();
    return operation.promise;
  }
  const cinematic = createDepartureCinematic(kind);
  const curtain = cinematic.element;
  const previousFocus = /** @type {HTMLElement} */ (document.activeElement);
  document.body.append(curtain);
  curtain.focus({ preventScroll:true });
  const block = event => {
    if (event.key === 'Tab') curtain.focus({ preventScroll:true });
    event.preventDefault(); event.stopImmediatePropagation();
  };
  window.addEventListener('keydown', block, true);
  const operation = { promise: null };
  handoff = operation;
  operation.promise = (async () => {
    try {
      if (!await cinematic.play()) return false;
      if (source && !source.isConnected) return false;
      const result = await start();
      if (result === false) {
        await cinematic.reveal();
        return false;
      }
      if (result !== false) {
        await waitPageVisual(document.getElementById('viewport'), { background: window.SDT?.UI?._pageBgReady });
        const game = window.SDT?.game;
        if (game?.runActive && game.state === 'idle' && !game.battleActive && !game.nestActive) {
          await window.SDT.Renderer?.prepare?.(game, () => handoff === operation);
        }
      }
      // 给已挂载过场/地图两个绘制机会；后台窗口仍有时间上限。
      await transitionFrame();
      await cinematic.reveal();
      return result !== false;
    } finally {
      cinematic.dispose();
      window.removeEventListener('keydown', block, true);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll:true });
      if (handoff === operation) handoff = null;
    }
  })();
  return operation.promise;
}

// The receipt has already committed before this decorative result entrance.
export function playExtractionCinematic(source) {
  return startDepartureHandoff(() => true, source, 'extraction');
}

// 人物与整备是同一流程的相邻步骤，滑动只作用于内容，不重播入口遮幕。
export function enterDepartureStep(page, direction = 1) {
  if (!page?.isConnected || motionReduced()) return;
  const profile = pageMotionProfile(page.parentElement);
  const regions = profile ? pageMotionBlocks(profile, true) : [];
  const targets = regions.length ? regions : [{ el: page, delay: 0 }];
  targets.forEach(({ el }, index) => {
    // Stop this region's generic entrance; descendant idle animations remain active.
    el.getAnimations?.().forEach(animation => animation.cancel());
    linkedAnimate(el, [
      { transform: `translateX(${(Math.sign(direction) || 1) * 96}px)` },
      { transform: 'none' },
    ], { duration: baseNavigationTiming.detail, delay: Math.min(index * baseNavigationTiming.stagger, baseNavigationTiming.staggerMax), easing: baseNavigationEasing, fill: 'backwards' });
  });
}

// showOverlay already staged the new page through stagePageVisual. It owns
// the black cover and readiness; never stack a second entrance over that cover.
export function enterDepartureCut(page) {
  const overlay = page?.closest('#overlay');
  if (!page?.isConnected || !overlay || overlay.dataset.visualPending) return;
  // Direct consumers without the shared UI facade have mounted the destination.
  // Start fully covered rather than briefly exposing it before fading to black.
  const cinematic = createDepartureCinematic('preparation');
  document.body.append(cinematic.element);
  cinematic.covered();
  (async () => {
    try {
      await waitPageVisual(page, { background:window.SDT?.UI?._pageBgReady });
      if (page.isConnected && !overlay.hidden) await cinematic.reveal();
    } catch (error) { console.error('整备画面准备失败：', error); }
    finally { cinematic.dispose(); }
  })();
}
