import { lingangScenes, lingangAssetUrl } from '../core/lingang-map-data.js';
import { createPageSurfaceLifetime } from './page-surface-lifetime.js';
import { holdLingangMapFrame } from '../core/lingang-frame-hold.js';
import { createLingangPassageReveal } from './lingang-passage-reveal.js';
import { transitionFrame, transitionPause } from './transition-handoff.js';
import { lingangEntryFrame, LINGANG_ENTRY_SPEED, LINGANG_PASSAGE_MAP_SECONDS } from '../core/lingang-map-entrance.js';
import { ease } from '../core/motion-primitives.js';
import { getPerformanceSettings } from '../core/performance-settings.js';
import { uiText } from './game-language.js';

const boundaryEffects = ['sand', 'flame', 'ink'];
const departureFadeMs = 560;
const departureWarmStartMs = 180;
const preparationLimitMs = 6000;
const maskEdges = { low: 512, balanced: 720, high: 960 };
const clampUnit = value => Math.max(0, Math.min(1, value));

let active = null;

function gateOrigin(game, floor, index) {
  const camera = game.cam;
  const anchor = game.nodePos?.[floor]?.[index ?? game.trackPos] || game.pos;
  if (!anchor || !camera?.viewW || !camera.viewH || !camera.worldToScreen) return { x: .5, y: .5 };
  const point = camera.worldToScreen(anchor.x, anchor.y);
  return { x: clampUnit(point.x / camera.viewW), y: clampUnit(point.y / camera.viewH) };
}

/** Present a committed ordinary-map layer change without owning run state. */
export function showLingangLayerPassage(game, from, to, { reduced = false, turbo = false, sourceGate = undefined } = {}) {
  if (game.nestActive || Math.abs(from - to) !== 1 || !Number.isInteger(from) || !Number.isInteger(to)
    || from < 0 || from > 3 || to < 0 || to > 3
    || !game.layerData?.[from]?.nodes?.length || !game.layerData?.[to]?.nodes?.length) return null;
  const canvas = /** @type {HTMLCanvasElement|null} */ (document.querySelector('canvas#game'));
  const viewport = document.querySelector('#viewport');
  if (!canvas || !viewport || document.hidden) return null;
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;
  active?.dispose();
  const boundary = Math.max(from, to);
  const kind = boundaryEffects[boundary - 1];
  const origin = gateOrigin(game, from, sourceGate);
  const simple = reduced || turbo;
  const fadeMs = 220;
  // The caller presents before it writes destination arrival and visibility.
  const returning = from > to || game.layerData[to].nodes.some((_node, index) => {
    const key = `${to},${index}`;
    return game.explored?.[key] || game.visited?.[key] || game.seen?.[key];
  });
  const renderer = window.SDT?.Renderer;
  const stagedEntrance = !simple && !returning && !!renderer?.showLingangEntry;
  const releaseFrame = simple ? null : holdLingangMapFrame(game);
  let fadeAnimation = null;
  let reveal = null;
  const dock = /** @type {HTMLElement|null} */ (viewport.querySelector('.lg-floor-marker'));
  const dockVisibility = dock?.style.visibility;
  if (simple && dock) dock.style.visibility = 'hidden';
  const restoreVisibility = (element, previous) => {
    if (element?.style.visibility === 'hidden') element.style.visibility = previous || '';
  };
  const token = game.discoveredPairs, map = game.layerData;
  const layer = document.createElement('div');
  layer.className = 'lingang-map-passage';
  layer.dataset.phase = 'departing';
  layer.setAttribute('role', 'status');
  layer.setAttribute('aria-label', uiText(`第 ${from + 1} 层 → 第 ${to + 1} 层`, `Floor ${from + 1} → Floor ${to + 1}`));
  Object.assign(layer.style, {
    position: 'absolute', inset: '0', width: '100%', height: '100%', zIndex: '20',
    pointerEvents: 'none', overflow: 'hidden',
  });
  const effect = document.createElement('canvas');
  effect.className = 'lingang-passage-mask';
  const shade = simple ? null : document.createElement('div');
  if (shade) {
    shade.className = 'lingang-passage-shade';
    shade.setAttribute('aria-hidden', 'true');
    Object.assign(shade.style, {
      position: 'absolute', inset: '0', background: '#000', opacity: '0', willChange: 'opacity',
    });
    layer.append(shade);
  }
  viewport.append(layer);
  let settled = false, frame = 0, animationEnd = null;
  let complete;
  const done = new Promise(resolve => { complete = resolve; });
  const current = () => !settled && active === operation && lifetime.current() && !document.hidden
    && game.runActive && game.discoveredPairs === token && game.layerData === map
    && !game.battleActive && !game.nestActive && ['idle', 'moving'].includes(game.state)
    && (game.layerIdx === from || game.layerIdx === to);
  const block = event => {
    if (!current()) { dispose(); return; }
    event.preventDefault(); event.stopImmediatePropagation();
  };
  const events = ['keydown', 'keyup', 'pointerdown', 'pointerup', 'pointermove', 'click', 'dblclick', 'wheel'];
  const onVisibility = () => { if (document.hidden) dispose(); };
  const dispose = () => {
    if (settled) return;
    settled = true;
    clearTimeout(deadline); clearInterval(watchdog); cancelAnimationFrame(frame);
    fadeAnimation?.cancel();
    reveal?.dispose();
    releaseFrame?.();
    lifetime.dispose();
    for (const name of events) window.removeEventListener(name, block, true);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('resize', dispose);
    window.removeEventListener('pagehide', dispose);
    restoreVisibility(dock, dockVisibility);
    if (stagedEntrance) renderer.showLingangEntry(game, null);
    layer.remove();
    animationEnd?.(); animationEnd = null;
    if (active === operation) active = null;
    complete();
  };
  const operation = { game, current, dispose, done };
  const lifetime = createPageSurfaceLifetime(layer, { overlay: layer, onInvalidate: dispose });
  active = operation;
  for (const name of events) window.addEventListener(name, block, { capture: true, passive: false });
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', dispose);
  window.addEventListener('pagehide', dispose);
  // Release to the ordinary map loader if a cold floor misses the handoff.
  let deadline = setTimeout(() => {
    console.warn('临港跨层画面准备超时，保留已提交楼层。');
    dispose();
  }, preparationLimitMs);
  const watchdog = setInterval(() => { if (!current()) dispose(); }, 100);
  /** @returns {Promise<void | false>} */
  function animate(duration, paint) {
    return new Promise(resolve => {
      animationEnd = resolve;
      const started = performance.now();
      const draw = now => {
        if (!current()) { dispose(); return; }
        try {
          const progress = Math.min(1, (now - started) / duration);
          paint(progress);
          if (progress < 1) frame = requestAnimationFrame(draw);
          else { animationEnd = null; resolve(); }
        } catch (error) {
          animationEnd = null;
          console.warn('临港跨层效果绘制失败，切换为淡出。', error);
          resolve(false);
        }
      };
      frame = requestAnimationFrame(draw);
    });
  }
  async function showArrival() {
    if (!current()) return;
    layer.dataset.phase = 'arrival';
    const layout = { x: 50, y: 24, width: 40, ...lingangScenes[to]?.arrivalNotice };
    const notice = document.createElement('div');
    notice.className = 'lingang-floor-arrival-notice';
    notice.setAttribute('role', 'status');
    Object.assign(notice.style, {
      position: 'absolute', left: `${layout.x}%`, top: `${layout.y}%`,
      width: `${layout.width}%`, height: Number.isFinite(layout.height) ? `${layout.height}%` : 'auto',
      transform: 'translate(-50%,-50%)', containerType: Number.isFinite(layout.height) ? 'size' : 'inline-size',
      pointerEvents: 'none', userSelect: 'none',
    });
    const image = document.createElement('img');
    const planarDock = Boolean(dock?.closest('.lingang-game-ui[data-artwork="planar"]'));
    if (planarDock) {
      notice.dataset.artwork = 'planar';
      notice.dataset.floor = String(to + 1);
    }
    image.src = planarDock
      ? lingangAssetUrl(to, 'assets/rt-planar-floor-plaque.webp')
      : lingangAssetUrl(0, 'assets/floor-arrival-panel.png');
    image.alt = ''; image.draggable = false;
    Object.assign(image.style, {
      display: 'block', width: '100%', height: Number.isFinite(layout.height) ? '100%' : 'auto', aspectRatio: planarDock ? '920 / 300' : '1815 / 805',
    });
    const text = document.createElement('span');
    text.className = 'lg-map-plaque-label';
    text.textContent = uiText(`您已到达第${to + 1}层`, `Arrived on Floor ${to + 1}`);
    if (Number.isFinite(layout.height)) text.style.fontSize = 'min(6.8cqw, 28cqh)';
    if (stagedEntrance) text.style.opacity = '0';
    notice.append(image, text); layer.append(notice);
    const layerBounds = layer.getBoundingClientRect();
    const displayWidth = layerBounds.width || bounds.width;
    const displayHeight = layerBounds.height || bounds.height;
    const cssWidth = layer.offsetWidth || viewport.clientWidth || canvas.clientWidth || displayWidth;
    const cssHeight = layer.offsetHeight || viewport.clientHeight || canvas.clientHeight || displayHeight;
    const plaqueHeightRatio = planarDock ? 300 / 920 : 805 / 1815;
    const height = Number.isFinite(layout.height)
      ? cssHeight * layout.height / 100 : cssWidth * layout.width / 100 * plaqueHeightRatio;
    const above = -(cssHeight * layout.y / 100 + height / 2 + 12);
    notice.style.transform = simple ? 'translate(-50%,-50%)' : `translate(-50%,calc(-50% + ${above}px))`;
    if (simple || stagedEntrance) notice.style.opacity = '0';
    // Commit the offscreen start before enabling the source's easing curve.
    void notice.offsetHeight;
    const enter = (stagedEntrance ? 420 : turbo ? 0 : reduced ? 90 : returning ? 280 : 360) / LINGANG_ENTRY_SPEED;
    const settle = 520 / LINGANG_ENTRY_SPEED;
    notice.style.transition = simple ? 'none' : `transform ${enter}ms cubic-bezier(.22,.75,.32,1)`;
    if (turbo) notice.style.opacity = '1';
    else await animate(enter, progress => {
      notice.style.transform = 'translate(-50%,-50%)';
      if (simple || stagedEntrance) notice.style.opacity = String(ease.smooth(progress));
    });
    if (!current()) return;
    if (stagedEntrance) {
      text.style.opacity = '1';
      text.animate?.([
        { clipPath: 'inset(0 100% 0 0)', opacity: .16 },
        { clipPath: 'inset(0)', opacity: 1 },
      ], { duration: 240 / LINGANG_ENTRY_SPEED, easing: 'cubic-bezier(.25,.7,.35,1)' });
    }
    await transitionPause((stagedEntrance ? 380 : turbo ? 150 : reduced ? 240 : returning ? 220 : 460) / LINGANG_ENTRY_SPEED, lifetime.signal);
    if (!current()) return;
    const dockBounds = dock?.getBoundingClientRect();
    if (simple) return;
    if (dockBounds?.width && dockBounds.height) {
      const noticeBounds = notice.getBoundingClientRect();
      const scaleX = cssWidth / displayWidth, scaleY = cssHeight / displayHeight;
      const originX = layerBounds.width ? layerBounds.left : bounds.left;
      const originY = layerBounds.height ? layerBounds.top : bounds.top;
      // DOM rectangles use display pixels. The curtain inherits UiScale's CSS space.
      Object.assign(notice.style, {
        transition: 'none', transform: 'none', containerType: 'size',
        left: `${(noticeBounds.left - originX) * scaleX}px`,
        top: `${(noticeBounds.top - originY) * scaleY}px`,
        width: `${noticeBounds.width * scaleX}px`, height: `${noticeBounds.height * scaleY}px`,
      });
      image.style.height = '100%';
      text.style.fontSize = 'max(10px, min(6.8cqw, 28cqh))';
      void notice.offsetHeight;
      notice.style.transition = ['left', 'top', 'width', 'height'].map(property => `${property} ${settle}ms cubic-bezier(.3,.72,.25,1)`).join(', ');
      await animate(settle, () => {
        Object.assign(notice.style, {
          left: `${(dockBounds.left - originX) * scaleX}px`, top: `${(dockBounds.top - originY) * scaleY}px`,
          width: `${dockBounds.width * scaleX}px`, height: `${dockBounds.height * scaleY}px`,
        });
      });
    } else {
      // A closing HUD can lose its box while the committed map remains valid.
      await animate(settle, progress => { notice.style.opacity = String(1 - progress); });
    }
  }
  (async () => {
    try {
      await Promise.resolve();
      if (!current() || game.layerIdx !== to) return;
      let destinationFramed = false;
      const frameDestination = () => {
        if (destinationFramed) return;
        game.cam?.frameExploration?.(game, false, { centerArrival: true });
        destinationFramed = true;
      };
      if (shade) {
        if (typeof shade.animate === 'function') {
          fadeAnimation = shade.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: departureFadeMs, easing: 'ease-in-out', fill: 'forwards',
          });
          if (renderer?.warmLingangDestination) {
            void transitionPause(departureWarmStartMs, lifetime.signal).then(() => {
              if (!current() || game.layerIdx !== to || layer.dataset.phase !== 'departing') return;
              frameDestination();
              return renderer.warmLingangDestination(game);
            }).catch(error => {
              if (current()) console.warn('临港目标层预热失败。', error);
            });
          }
          await fadeAnimation.finished.catch(() => {});
        } else {
          await animate(departureFadeMs, progress => { shade.style.opacity = String(ease.smooth(progress)); });
        }
        if (!current()) return;
        shade.style.opacity = '1';
        fadeAnimation?.cancel();
        fadeAnimation = null;
        layer.dataset.phase = 'black';
        if (dock) dock.style.visibility = 'hidden';
        // Keep the old canvas visible until the compositor has presented the opaque curtain.
        await transitionFrame(lifetime.signal);
        await transitionFrame(lifetime.signal);
        if (!current()) return;
      }
      releaseFrame?.();
      frameDestination();
      const prepared = Promise.resolve(renderer?.prepare?.(game, current, {
        resetBackdrop: false,
        ...(stagedEntrance && { entryFrame: lingangEntryFrame(LINGANG_PASSAGE_MAP_SECONDS) }),
      })).then(async result => {
        if (result === false) return false;
        while (current() && game.layerIdx === to && canvas.dataset.mapArt === 'lingang' &&
          canvas.dataset.lingangLayer !== String(to)) await transitionFrame(lifetime.signal);
        return current() && game.layerIdx === to;
      }).catch(error => {
        if (current()) console.warn('临港跨层画面准备失败，保留已提交楼层。', error);
        return false;
      });
      if (!await Promise.race([prepared, done]) || !current()) return;
      clearTimeout(deadline);
      deadline = setTimeout(dispose, 3500);

      if (shade) {
        const { fps, quality } = getPerformanceSettings();
        const scale = Math.min(1, maskEdges[quality] / Math.max(1, canvas.width, canvas.height));
        effect.width = Math.max(1, Math.round(canvas.width * scale));
        effect.height = Math.max(1, Math.round(canvas.height * scale));
        Object.assign(effect.style, {
          position: 'absolute', inset: '0', width: '100%', height: '100%',
          transformOrigin: `${origin.x * 100}% ${origin.y * 100}%`,
        });
        reveal = await createLingangPassageReveal(effect, {
          kind, origin, options: lingangScenes[boundary]?.[`${kind}Transition`], signal: lifetime.signal,
        });
        if (!current()) return;
        if (reveal) {
          layer.append(effect);
          // The worker has painted, but the transferred canvas still needs to reach the compositor.
          await transitionFrame(lifetime.signal);
          await transitionFrame(lifetime.signal);
          if (!current()) return;
          const cue = document.createElement('div');
          cue.className = 'lingang-passage-gate';
          cue.dataset.effect = kind;
          cue.style.left = `${origin.x * 100}%`;
          cue.style.top = `${origin.y * 100}%`;
          layer.append(cue);
          layer.dataset.phase = 'reveal';
          shade.remove();
          const { duration } = reveal;
          clearTimeout(deadline);
          deadline = setTimeout(dispose, duration + 2500);
          const interval = 1 / Math.min(60, fps) * 1000 / duration;
          let painted = 0;
          const result = await animate(duration, progress => {
            const push = ease.smoother(clampUnit(progress / .72));
            effect.style.transform = `scale(${1 + push * (returning ? .035 : .06)})`;
            if (progress < 1 && progress - painted < interval - .0005) return;
            if (!reveal.draw(progress)) throw new Error('换层遮罩渲染已中断');
            painted = progress;
          });
          if (result === false && current()) {
            await animate(fadeMs, progress => { effect.style.opacity = String(1 - progress); });
          }
          if (result !== false) await reveal.finalFrame;
          effect.remove();
          cue.remove();
        } else {
          layer.dataset.phase = 'reveal';
          await animate(fadeMs, progress => { shade.style.opacity = String(1 - ease.smooth(progress)); });
          shade.remove();
        }
      }
      if (!current()) return;
      clearTimeout(deadline);
      deadline = setTimeout(dispose, 2500);
      layer.dataset.phase = 'entrance';
      await transitionFrame(lifetime.signal);
      if (!stagedEntrance) await transitionPause(turbo ? 50 : simple || returning ? 100 : 180, lifetime.signal);
      await showArrival();
      if (current()) {
        if (stagedEntrance) renderer.startLingangHudEntrance?.(game);
        else renderer?.replayLingangRing?.(game);
      }
    } catch (error) {
      console.warn('临港跨层画面准备失败，保留已提交楼层。', error);
      if (current()) await animate(240, progress => { layer.style.opacity = String(1 - progress); });
    } finally { dispose(); }
  })();
  return operation;
}

if (import.meta.hot) import.meta.hot.dispose(() => active?.dispose());
