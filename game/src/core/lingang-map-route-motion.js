export const LINGANG_ROUTE_TIMING = Object.freeze({ draw: .62, hold: .8, fade: .85, hidden: .3, reveal: .35, pulse: 1.9 });
export const LINGANG_ROUTE_DISPLAY_MS = Math.round((LINGANG_ROUTE_TIMING.draw + LINGANG_ROUTE_TIMING.hold +
  LINGANG_ROUTE_TIMING.fade + LINGANG_ROUTE_TIMING.hidden + LINGANG_ROUTE_TIMING.reveal) * 1000);
const PREVIEW_SIGNAL_SECONDS = .60;

/**
 * Sample the supplied panorama route reveal using game-clock seconds.
 * Route membership and the event start time remain owned by the game renderer.
 * @param {{time:number, startedAt:number, arrivedAt?:number|null, mode?:'preview'|'travel'|'arrived', progress?:number,
 * layerIdx?:number, reducedMotion?:boolean}} input
 */
export function sampleLingangRouteMotion({
  time, startedAt, arrivedAt = null, mode = 'arrived', progress = 1, layerIdx = 0, reducedMotion = false,
}) {
  const elapsed = Math.max(0, time - startedAt);
  const clamp = value => Math.max(0, Math.min(1, value));
  const { fade: fadeSeconds, hidden: hiddenSeconds, reveal: revealSeconds,
    draw: drawSeconds, hold: holdSeconds, pulse: pulseSeconds } = LINGANG_ROUTE_TIMING;
  const revealEnd = arrivedAt === null ? drawSeconds : Math.max(0, arrivedAt - startedAt);
  const preview = mode === 'preview';
  let phase = 'glow', alpha = 1, reveal = 1;
  if (!reducedMotion) {
    if (preview) phase = 'preview';
    else if (mode === 'travel') { phase = 'drawing'; reveal = clamp(progress); }
    else if (elapsed < revealEnd) { phase = 'drawing'; reveal = elapsed / revealEnd; }
    else if (elapsed >= revealEnd + holdSeconds) {
      const arrivedElapsed = elapsed - revealEnd - holdSeconds;
      if (arrivedElapsed < fadeSeconds) {
        phase = 'fade'; alpha = 1 - clamp(arrivedElapsed / fadeSeconds);
      } else if (arrivedElapsed < fadeSeconds + hiddenSeconds) {
        phase = 'hidden'; alpha = 0;
      } else if (arrivedElapsed < fadeSeconds + hiddenSeconds + revealSeconds) {
        phase = 'reveal'; reveal = clamp((arrivedElapsed - fadeSeconds - hiddenSeconds) / revealSeconds);
      } else {
        alpha = .7 + .3 * (.5 + .5 * Math.cos(arrivedElapsed * Math.PI * 2 / pulseSeconds));
      }
    }
  }
  return {
    phase, alpha, reveal,
    dashOffset: reducedMotion || preview ? 0 : -((elapsed * 24) % 9),
    previewSignal: !reducedMotion && preview && elapsed < PREVIEW_SIGNAL_SECONDS
      ? elapsed / PREVIEW_SIGNAL_SECONDS : null,
    color: layerIdx === 3 ? '#FFFFFF' : '#002FA7',
    glowColor: layerIdx === 3 ? '#edf5ff' : '#355fff',
    glow: phase === 'glow', glowRadius: phase === 'glow' ? 2 : 0,
    lineWidth: 2.1, dash: [4, 5],
    // The original SVG reveal uses eight overlapping tail segments.
    maskTip: reveal * 1130, maskTailStep: 17, maskTailSegments: 8,
  };
}

const routePresentations = new WeakMap();

// Keep the last travelled route long enough to run the source arrival cycle.
// This cache tracks the displayed route and its arrival clock.
export function lingangRoutePresentation(game, highlight, travel, preview, reducedMotion = false) {
  const time = game.time || 0;
  let previous = routePresentations.get(game);
  if (previous?.map !== game.layerData || previous?.layer !== game.layerIdx || previous?.geometry !== game.geometryVersion) previous = null;
  const target = travel?.path?.at(-1) || preview;
  if (highlight?.segments.length && target) {
    const mode = travel ? travel.phase === 'moving' ? 'travel' : 'arrived' : 'preview';
    const targetKey = `${target.li},${target.idx}`;
    const signature = highlight.segments.map(segment => `${segment.edgeKey}:${segment.fromKey}`).join('|');
    if (!previous || previous.signature !== signature || previous.targetKey !== targetKey ||
        (travel ? previous.journey !== travel : previous.mode !== mode)) {
      previous = { map: game.layerData, layer: game.layerIdx, targetKey, signature,
        mode, startedAt: travel?.startedAt ?? time, segments: highlight.segments, journey: travel,
        geometry: game.geometryVersion };
    }
    previous.mode = mode;
    routePresentations.set(game, previous);
  } else {
    const arrived = previous && previous.targetKey === `${game.layerIdx},${game.trackPos}`
      && previous.mode !== 'preview';
    if (!arrived) { routePresentations.delete(game); return null; }
    if (previous.mode === 'travel') previous.mode = 'arrived';
  }
  if (!previous) return null;
  const progress = travel?.routeProgress ?? Math.max(0, Math.min(1, (time - previous.startedAt) / LINGANG_ROUTE_TIMING.draw));
  return { segments: previous.segments, motion: sampleLingangRouteMotion({
    time, startedAt: previous.startedAt, arrivedAt: previous.journey?.arrivedAt ?? null, mode: previous.mode, progress,
    layerIdx: game.layerIdx, reducedMotion,
  }) };
}

/** @typedef {{x:number,y:number}} RoadPoint */
/** @typedef {'stone'|'dirt'|'steps'} LingangRoadSurface */
/** @typedef {Record<string, (RoadPoint|{c1:RoadPoint,c2:RoadPoint}) & {surface?:LingangRoadSurface}>} LingangEdgeControls */

// Authored handles follow ascending logical indices. Reversing a journey swaps
// its handles, so preview, print and travel trace the same curve in both directions.
/** @param {LingangEdgeControls} [edgeControls] */
export function lingangTravelCurve(from, to, edgeControls) {
  const edgeKey = `${Math.min(from.idx, to.idx)},${Math.max(from.idx, to.idx)}`;
  const authored = edgeControls?.[edgeKey];
  if (authored && 'c1' in authored) {
    return from.idx < to.idx ? { from, to, c1: authored.c1, c2: authored.c2 }
      : { from, to, c1: authored.c2, c2: authored.c1 };
  }
  const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy);
  const a = from.id ?? from.idx ?? 0, b = to.id ?? to.idx ?? 1;
  const sign = (Math.min(a, b) % 2 === 0 ? 1 : -1) * (a < b ? 1 : -1);
  const bend = Math.min(.16, 100 / Math.max(1, length)) * sign;
  const control = authored && 'x' in authored ? authored : {
    x: (from.x + to.x) / 2 - dy * bend, y: (from.y + to.y) / 2 + dx * bend,
  };
  return { from, to,
    c1: { x: from.x + (control.x - from.x) * 2 / 3, y: from.y + (control.y - from.y) * 2 / 3 },
    c2: { x: to.x + (control.x - to.x) * 2 / 3, y: to.y + (control.y - to.y) * 2 / 3 } };
}

export function lingangRouteMaskLayers(motion) {
  if (motion.reveal >= 1) return [{ alpha: 1, progress: 1 }];
  return Array.from({ length: motion.maskTailSegments }, (_, index) => ({
    alpha: index === motion.maskTailSegments - 1 ? 1 : .22,
    progress: Math.max(0, Math.min(1, (motion.maskTip - index * motion.maskTailStep) / 1000)),
  }));
}
