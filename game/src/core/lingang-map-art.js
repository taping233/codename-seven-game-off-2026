import { MapRenderer, sceneTextureUrl, sceneTextureUrls } from './lingang/renderer.js';
import { runtimeTextureSource } from './lingang/texture-plan.js';
import { getLingangMapLayout, lingangSceneForRender } from './lingang-map-data.js';
import { reduceMotion } from './motion.js';
import { isTurbo } from './turbo.js';
import { createLingangMapHud } from '../ui/lingang-map-hud.js';
import { lingangMapPreludeHolding } from '../ui/lingang-map-entry-prelude.js';
import { getExpeditionPreview } from '../run/expedition.view.js';
import { lingangMapPreview } from './lingang-map-preview.js';
import { createLingangEntrance, LINGANG_ENTRY_DARK, LINGANG_ENTRY_SPEED } from './lingang-map-entrance.js';
import { getQualityPreset } from './performance-settings.js';
import { isLingangMapPerfEnabled, markLingangMapPerf } from './lingang-map-perf.js';
import { transitionPause } from '../ui/transition-handoff.js';
import '../../css/lingang-map.css';

const prefetchBytes = 32 * 1024 ** 2;
const openingBackground = `rgb(${LINGANG_ENTRY_DARK.join(', ')})`;

function applyEntranceLook(canvas, frame, cam = null) {
  if (canvas.id !== 'game') return;
  if (frame?.camera > 0) {
    canvas.dataset.lingangEntrance = '';
    const point = frame.focus && cam?.worldToScreen?.(frame.focus.x, frame.focus.y);
    const originX = point ? Math.max(0, Math.min(100, point.x / cam.viewW * 100)) : 50;
    const originY = point ? Math.max(0, Math.min(100, point.y / cam.viewH * 100)) : 50;
    canvas.style.setProperty('--lg-entry-origin', `${originX}% ${originY}%`);
    canvas.style.setProperty('--lg-entry-camera', `scale(${1 + .085 * frame.camera})`);
  } else if (canvas.hasAttribute('data-lingang-entrance')) {
    delete canvas.dataset.lingangEntrance;
    canvas.style.removeProperty('--lg-entry-camera');
    canvas.style.removeProperty('--lg-entry-origin');
  }
}

async function readTextureBlob(response, limit, signal, onBytes) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (signal.aborted) return null;
      if (done) return new Blob(chunks, { type: response.headers.get('content-type') || '' });
      length += value.byteLength;
      onBytes(value.byteLength);
      if (length > limit) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

// The game owns coordinates, input, exploration and route transactions. The
// supplied renderer draws its original ordered sprites into the same game frame.
export function createLingangMapArt(invalidate, invalidateEnvironment = invalidate) {
  let record = null;
  let prefetch = null;
  let disposed = false;
  let hud = null;
  let panelMap = null, panelLayer = null;
  let hudEvents = null;
  const opening = createLingangEntrance();
  let entrance = null;
  let ring = 1, ringReplay = null;

  function replayRing(game) {
    if (!getLingangMapLayout(game)) return;
    ringReplay = { run: game.discoveredPairs || game.layerData, floor: game.layerIdx, started: null };
    invalidate();
  }

  function sampleRing(game, present, ready) {
    if (!ringReplay || ringReplay.run !== (game.discoveredPairs || game.layerData)
        || ringReplay.floor !== game.layerIdx || reduceMotion() || isTurbo()) {
      ringReplay = null;
      return 1;
    }
    const now = game.time || 0;
    if (ringReplay.started === null && present && ready && !document.hidden && !game.battleActive
        && document.getElementById('overlay')?.hidden && !document.querySelector('.lingang-map-passage')) {
      ringReplay.started = now;
    }
    if (ringReplay.started === null) return 0;
    const progress = Math.min(1, Math.max(0, (now - ringReplay.started) * LINGANG_ENTRY_SPEED / .72));
    if (progress === 1) ringReplay = null;
    return progress;
  }

  function presentEntrance(game, present, ready) {
    if (!game.runActive || game.battleActive) return null;
    // The explicit gate handoff owns transit frames, even on shortened returns.
    if (document.querySelector('.lingang-map-passage')) return null;
    const visible = present && ready && game.state === 'idle' && !document.hidden
      && document.getElementById('overlay')?.hidden
      && document.getElementById('title')?.hidden !== false
      && !lingangMapPreludeHolding()
      && !document.querySelector('.departure-handoff');
    return opening.sample(game.discoveredPairs || game.layerData, game.time || 0, {
      visible,
      skip: reduceMotion() || isTurbo(),
    });
  }

  const prefetchVisibility = () => { if (document.hidden) stopPrefetch('hidden'); };
  const prefetchPageHide = () => stopPrefetch('pagehide');
  const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const refreshMapMotion = () => { if (record && !disposed) invalidate(); };
  document.addEventListener('visibilitychange', prefetchVisibility);
  window.addEventListener('pagehide', prefetchPageHide);
  reducedMotionQuery?.addEventListener?.('change', refreshMapMotion);

  function updateHud(game, routeTo) {
    const viewport = document.getElementById('viewport');
    if (!viewport) return;
    if (!hud) {
      hud = createLingangMapHud(viewport, {
        onAction: (action, target) => viewport.dispatchEvent(new viewport.ownerDocument.defaultView.CustomEvent('sdt:map-action', {
          detail: target ? { action, target } : action,
        })),
      });
      hudEvents = new viewport.ownerDocument.defaultView.AbortController();
      viewport.addEventListener('sdt:map-dismiss', () => hud?.dismiss(), { signal: hudEvents.signal });
    }
    if (!document.body.classList.contains('lingang-map-active')) document.body.classList.add('lingang-map-active');
    if (game.cam.frameMode !== 'travel') game.cam.setDetailInset?.(0, { deferFrame: true });
    if (panelMap !== game.layerData || panelLayer !== game.layerIdx) {
      panelMap = game.layerData; panelLayer = game.layerIdx;
      hud.dismiss(true);
    }
    const selected = getExpeditionPreview(game) || (game.moveTarget?.moving ? null : game.moveTarget);
    const target = selected;
    const node = game.state === 'idle' && target?.li === game.layerIdx &&
      (target.idx === game.trackPos || !Object.keys(game.seen || {}).length || game.seen[`${target.li},${target.idx}`])
      ? game.nodes.find(item => item.li === target.li && item.idx === target.idx) : null;
    hud.update(game, node ? lingangMapPreview(game, node, routeTo) : undefined);
  }

  function releasePrefetch(operation, reason) {
    if (!operation || operation.released) return;
    operation.released = true;
    operation.sources.clear();
    const { game, layer, hits, usedBytes, downloadedBytes, requests, cancelled } = operation;
    markLingangMapPerf(game, 'prefetch-result', { reason, targetFloor: layer + 1, hits, usedBytes, downloadedBytes,
      requests, cancelled, unusedBytes: downloadedBytes - usedBytes });
  }

  function stopPrefetch(reason, keep = false) {
    if (!prefetch) return null;
    const operation = prefetch;
    const { timer, controller } = operation;
    clearTimeout(timer);
    operation.cancelled = !operation.finished;
    controller.abort();
    prefetch = null;
    if (keep) return operation;
    releasePrefetch(operation, reason);
    return null;
  }

  function prefetchNearbyGate(game) {
    const layer = game.layerData?.[game.layerIdx];
    const nearby = layer?.logical?.[game.trackPos]?.next || [];
    const candidate = game.runActive && !game.battleActive && !document.hidden && !isTurbo()
      && ['idle', 'moving', 'modal'].includes(game.state)
      && layer?.doors?.find(door => Math.abs(door.toLayer - game.layerIdx) === 1
        && (game.seen?.[`${game.layerIdx},${door.at}`] || game.discoveredPairs?.has(door.pair))
        && (door.at === game.trackPos || nearby.some(([li, idx]) => li === game.layerIdx && idx === door.at)));
    const connection = /** @type {Navigator & {connection?: {saveData?: boolean}}} */ (navigator).connection;
    if (!candidate || connection?.saveData || typeof URL.createObjectURL !== 'function') {
      stopPrefetch(connection?.saveData ? 'save-data' : 'ineligible');
      return;
    }
    if (prefetch?.layer === candidate.toLayer) return;
    stopPrefetch('retargeted');
    const layerIdx = candidate.toLayer, scene = lingangSceneForRender(layerIdx);
    const controller = new AbortController(), { signal } = controller;
    const sources = new Map();
    const operation = { game, layer: layerIdx, controller, sources, timer: null, requests: 0,
      hits: 0, downloadedBytes: 0, usedBytes: 0, released: false, finished: false, cancelled: false };
    // Cache compressed responses only. There is one GPU renderer and uploads still decode one image at a time.
    const timer = setTimeout(async () => {
      let remaining = prefetchBytes;
      for (const relative of sceneTextureUrls(scene)) {
        if (signal.aborted || remaining <= 0) break;
        const source = runtimeTextureSource(scene, relative, getQualityPreset().backdropScale);
        const url = sceneTextureUrl(scene, source.url);
        try {
          operation.requests++;
          const response = await fetch(url, { signal, cache: 'force-cache', priority: 'low' });
          if (!response.ok || Number(response.headers.get('content-length')) > remaining) {
            await response.body?.cancel();
            continue;
          }
          const blob = await readTextureBlob(response, remaining, signal, bytes => { operation.downloadedBytes += bytes; });
          if (signal.aborted || !blob?.size) continue;
          sources.set(url, blob);
          remaining -= blob.size;
        } catch { /* The active renderer can load the original URL. */ }
      }
      operation.finished = !signal.aborted;
    }, 120);
    operation.timer = timer;
    prefetch = operation;
  }

  function syncCamera(renderer, cam) {
    renderer.qualityScale = getQualityPreset().backdropScale;
    if (!cam) return;
    renderer.viewport = { width: cam.viewW, height: cam.viewH };
    renderer.camera.x = cam.cx;
    renderer.camera.y = cam.cy;
    renderer.camera.halfHeight = cam.viewH / (2 * cam.zoom);
  }

  function releaseRecord(reason, keepContext = false) {
    if (!record) return;
    releasePrefetch(record.prefetched, reason);
    record.renderer.destroy({ keepContext });
    record = null;
  }

  function ensure(game) {
    if (disposed || !getLingangMapLayout(game)) {
      stopPrefetch('map-exit');
      releaseRecord('map-exit');
      hud?.dispose(); hud = null;
      hudEvents?.abort(); hudEvents = null;
      panelMap = null; panelLayer = null;
      if (document.body.classList.contains('lingang-map-active')) document.body.classList.remove('lingang-map-active');
      return null;
    }
    if (record?.layer === game.layerIdx && record.map === game.layerData
        && record.run === game.discoveredPairs) return record;
    const sameRun = !!record && record.map === game.layerData && record.run === game.discoveredPairs;
    const prefetched = stopPrefetch(sameRun ? 'floor-changed' : 'run-changed', sameRun && prefetch?.layer === game.layerIdx);
    const sources = prefetched?.sources || new Map();
    // Floor resources belong to the old renderer. Its healthy context can
    // serve the next floor without opening another GPU connection.
    const reusableCanvas = sameRun && record.renderer.ready && !record.renderer.lost ? record.canvas : null;
    releaseRecord(sameRun ? 'floor-changed' : 'run-changed', !!reusableCanvas);
    const canvas = reusableCanvas || document.createElement('canvas');
    const renderer = new MapRenderer(canvas, lingangSceneForRender(game.layerIdx), sources);
    renderer.viewport = { width: 1280, height: 720 };
    syncCamera(renderer, game.cam);
    if (game.layerIdx === 1) renderer.nodeUnlocks = new Set();
    const next = { layer: game.layerIdx, map: game.layerData, run: game.discoveredPairs, renderer, canvas,
      prefetched, error: null, promise: null };
    record = next;
    // Keep offscreen layers out of the reveal and other pages. A new camera's
    // visible demand can still promote a queued layer to required work.
    const settled = () => game.state === 'idle' && !game.battleActive && !document.hidden && !entrance
      && document.getElementById('title')?.hidden !== false && document.getElementById('overlay')?.hidden
      && !lingangMapPreludeHolding() && !document.querySelector('.page-loading,.page-map-return,.lingang-map-passage,.departure-handoff');
    renderer.waitForTextureUpload = signal => {
      if (!game.battleActive) return null;
      // A decode already in flight may finish behind the battlefield. Keep its
      // bitmap for map return instead of competing with battle canvas startup.
      return (async () => {
        while (game.battleActive && !signal.aborted) await transitionPause(48, signal);
      })();
    };
    renderer.waitForBackgroundTexture = async (signal, visible) => {
      while (!signal.aborted && !visible()) {
        const ready = settled();
        await transitionPause(ready ? 32 : 200, signal);
        if (ready && settled()) return;
      }
    };
    renderer.onTextureStage = (stage, detail) => {
      if (disposed || record !== next) return;
      markLingangMapPerf(game, stage, detail);
      if (stage === 'deferred-visible' || stage === 'all-ready') invalidate();
    };
    renderer.onPrefetchHit = bytes => {
      if (!prefetched || prefetched.released) return;
      prefetched.hits++;
      prefetched.usedBytes += bytes;
    };
    canvas.addEventListener('map-render-restored', () => {
      if (!disposed && record === next) { next.error = null; invalidate(); }
    });
    canvas.addEventListener('map-render-error', event => {
      if (!disposed && record === next) {
        next.error = /** @type {CustomEvent} */ (event).detail.message;
        invalidate();
      }
    });
    next.promise = renderer.init().then(() => {
      if (!disposed && record === next) { next.error = null; invalidate(); }
    }).catch(error => {
      if (disposed || record !== next || error.name === 'AbortError') return;
      next.error = error.message;
      console.error('临港地图载入失败', error);
      invalidate();
    }).finally(() => {
      const release = () => releasePrefetch(prefetched, next.error ? 'failed' : 'loaded');
      if (renderer.allTexturesReady) void renderer.allTexturesReady.then(release, release);
      else release();
    });
    return next;
  }

  function scheduleAnimation(game) {
    if (disposed || reduceMotion() || isTurbo() || !game.runActive
        || document.hidden || game.battleActive || !document.getElementById('overlay')?.hidden) return;
    // The game loop owns the next frame and its FPS budget.
    invalidateEnvironment();
  }

  function draw(ctx, game, { present = true, entryFrame = null, paintRoads = null, routeTo = undefined, environmentTime = game.time || 0 } = {}) {
    entrance = null;
    const current = ensure(game);
    if (!current) {
      applyEntranceLook(ctx.canvas, null);
      if (ctx.canvas?.dataset) delete ctx.canvas.dataset.lingangLayer;
      return false;
    }
    const { renderer, canvas, error } = current;
    const cam = game.cam;
    syncCamera(renderer, cam);
    const ready = renderer.isFrameReady?.() ?? renderer.ready;
    entrance = entryFrame || presentEntrance(game, present, ready);
    const anchor = game.nodePos?.[game.layerIdx]?.[game.trackPos] || game.pos;
    if (entrance && anchor && cam.zoom > 0) {
      entrance = { ...entrance, focus: {
        x: anchor.x, y: anchor.y,
        radius: Math.max(1, Math.min(cam.viewW, cam.viewH) * .56 / cam.zoom),
      } };
    }
    applyEntranceLook(ctx.canvas, entryFrame ? null : entrance, cam);
    ring = sampleRing(game, present, ready);
    updateHud(game, routeTo);
    hud?.setEntranceFrame?.(entrance, !entryFrame);
    if (ctx.canvas?.dataset && ctx.canvas.dataset.mapArt !== 'lingang') ctx.canvas.dataset.mapArt = 'lingang';
    if (!ready) {
      if (ctx.canvas?.dataset) delete ctx.canvas.dataset.lingangLayer;
      ctx.fillStyle = entrance ? openingBackground : '#f5f5f0';
      ctx.fillRect(0, 0, cam.viewW, cam.viewH);
      ctx.save();
      ctx.fillStyle = '#37325a';
      ctx.font = '16px "HarmonyOS Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(error || '临港地图载入中…', cam.viewW / 2, cam.viewH / 2);
      ctx.restore();
      return true;
    }
    const reduced = reduceMotion();
    const sceneTime = entrance ? game.time || 0 : environmentTime;
    const layout = getLingangMapLayout(game);
    renderer.currentRegionId = layout.regionIds[game.layerIdx][game.trackPos];
    if (renderer.nodeUnlocks) {
      renderer.nodeUnlocks.clear();
      layout.regionIds[game.layerIdx].forEach((id, idx) => {
        const key = `${game.layerIdx},${idx}`;
        if (id != null && (idx === game.trackPos || game.explored?.[key] || game.visited?.[key])) renderer.nodeUnlocks.add(String(id));
      });
    }
    const roads = paintRoads?.(entrance);
    const startedAt = isLingangMapPerfEnabled ? performance.now() : 0;
    const drawResult = renderer.render(reduced ? 0 : sceneTime, entrance, roads);
    ctx.drawImage(canvas, 0, 0, cam.viewW, cam.viewH);
    if (isLingangMapPerfEnabled) markLingangMapPerf(game, 'map-draw', { durationMs: performance.now() - startedAt, ...drawResult });
    if (ctx.canvas?.dataset) ctx.canvas.dataset.lingangLayer = String(game.layerIdx);
    prefetchNearbyGate(game);
    if (!entryFrame) scheduleAnimation(game);
    return true;
  }

  async function warm(game) {
    const current = ensure(game);
    if (!current) return false;
    await current.promise;
    return !disposed && record === current && current.renderer.ready;
  }

  function dispose() {
    disposed = true;
    document.removeEventListener('visibilitychange', prefetchVisibility);
    window.removeEventListener('pagehide', prefetchPageHide);
    reducedMotionQuery?.removeEventListener?.('change', refreshMapMotion);
    stopPrefetch('disposed');
    releaseRecord('disposed');
    hud?.dispose(); hud = null;
    hudEvents?.abort(); hudEvents = null;
    document.body.classList.remove('lingang-map-active');
    const canvas = document.getElementById('game');
    if (canvas) applyEntranceLook(canvas, null);
    if (canvas?.dataset.mapArt === 'lingang') {
      delete canvas.dataset.mapArt;
      delete canvas.dataset.lingangLayer;
    }
  }

  function settleEntrance(game) {
    if (getLingangMapLayout(game)) {
      opening.settle(game.discoveredPairs || game.layerData);
      ringReplay = null;
    }
  }

  function startHudEntrance(game) {
    opening.startHud(game.discoveredPairs || game.layerData, game.time || 0);
    invalidate();
  }

  function primeResumeEntrance(game, replay = false) {
    opening.primeResume(game.discoveredPairs || game.layerData, replay);
  }

  return { draw, warm, dispose, settleEntrance, startHudEntrance, primeResumeEntrance, replayRing,
    get entrance() { return entrance; }, get ring() { return ring; } };
}
