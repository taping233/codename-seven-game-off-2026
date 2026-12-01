import { clamp01, ease } from './motion-primitives.js';

export const LINGANG_ENTRY_SPEED = 1.3;
export const LINGANG_ENTRY_DARK = [16, 23, 27];
const RESUME_PAPER_TIME = .25;
const LINGANG_ENTRY_SECONDS = 3.35;
export const LINGANG_PASSAGE_MAP_SECONDS = 2.62;
const HUD_ENTRANCE_START = 2.66;
const REVEAL_DELAY = 1.20;
const BUILDING_REVEAL_DELAY = .95;
const SWEEP_WINDOWS = {
  buildings: [.16, 1.55, BUILDING_REVEAL_DELAY],
  roads: [.40, 1.36],
  detail: [.28, LINGANG_PASSAGE_MAP_SECONDS - BUILDING_REVEAL_DELAY, BUILDING_REVEAL_DELAY],
  nodes: [.38, 1.35],
};

function stage(time, start, end, curve = ease.smooth) {
  return curve(clamp01((time - start) / (end - start)));
}

/** @param {number} time @param {keyof typeof SWEEP_WINDOWS} layer */
function sweepEnvelope(time, layer) {
  const [start, end, revealDelay = REVEAL_DELAY] = SWEEP_WINDOWS[layer];
  return stage(time, start, end + revealDelay);
}

/** @param {{x:number,y:number,radius:number}|null|undefined} focus */
export function lingangEntryDistance(focus, x, y) {
  return focus ? Math.hypot(x - focus.x, y - focus.y) / focus.radius : 0;
}

/**
 * @param {ReturnType<typeof lingangEntryFrame>|null} frame
 * @param {keyof typeof SWEEP_WINDOWS} layer
 * @param {number} distance normalized world distance from the active map node
 */
export function lingangEntryAt(frame, layer, distance) {
  if (!frame) return 1;
  const envelope = frame[layer];
  if (envelope === 0 || envelope === 1) return envelope;
  const [start, end, revealDelay = REVEAL_DELAY] = SWEEP_WINDOWS[layer];
  const delay = clamp01(distance) * revealDelay;
  return stage(frame.time, start + delay, end + delay, ease.smoother);
}

/** @param {{x:number,y:number,radius:number}|null} [focus] */
export function lingangEntryFrame(time, focus = null) {
  const camera = 1 - stage(time, .32, 2.45, ease.smoother);
  return {
    time,
    focus,
    paper: stage(time, 0, .62, ease.smoother),
    scenery: stage(time, .24, 2.18, ease.smoother),
    birds: stage(time, 1.12, 2.36, ease.smoother),
    paperLightPosition: -.22 + 1.66 * stage(time, .60, 2.26, ease.smoother),
    paperLightStrength: .38 * stage(time, .60, 1.08) * (1 - stage(time, 1.36, 2.26)),
    camera,
    buildings: sweepEnvelope(time, 'buildings'),
    roads: sweepEnvelope(time, 'roads'),
    detail: sweepEnvelope(time, 'detail'),
    nodes: sweepEnvelope(time, 'nodes'),
    stamp: stage(time, 1.80, 2.45),
    stampText: stage(time, 2.02, 2.62),
    portrait: stage(time, HUD_ENTRANCE_START, 3.20, ease.smoother),
    health: stage(time, 2.72, 3.26),
    healthFill: stage(time, 2.78, 3.31),
    healthText: stage(time, 2.90, 3.31),
  };
}

// Prepare and live drawing both read this same paper frame. Only live,
// uncovered frames start the timeline, and a later overlay cannot rewind it.
export function createLingangEntrance() {
  const runs = new WeakMap();
  const primed = new WeakMap();
  const paperReady = new WeakSet();
  const paper = Object.freeze(lingangEntryFrame(0));
  const preparedPaper = Object.freeze({ ...paper, paper:1 });
  const resumePaper = Object.freeze(lingangEntryFrame(RESUME_PAPER_TIME));
  const settle = run => {
    if (!run) return;
    primed.delete(run);
    paperReady.delete(run);
    runs.set(run, -Infinity);
  };
  function sample(run, now, { visible, skip }) {
    if (!run) return null;
    const started = runs.get(run);
    if (started === -Infinity) return null;
    if (skip) {
      settle(run);
      return null;
    }
    if (started === undefined) {
      const first = primed.get(run) ?? paper;
      if (!visible) return first;
      primed.delete(run);
      runs.set(run, now - first.time / LINGANG_ENTRY_SPEED);
      return first;
    }
    const elapsed = Math.max(0, now - started) * LINGANG_ENTRY_SPEED;
    if (elapsed >= LINGANG_ENTRY_SECONDS) {
      settle(run);
      return null;
    }
    const frame = lingangEntryFrame(elapsed);
    if (paperReady.has(run)) frame.paper = 1;
    return frame;
  }
  function startHud(run, now) {
    if (run) runs.set(run, now - HUD_ENTRANCE_START / LINGANG_ENTRY_SPEED);
  }
  function primeResume(run, replay = false) {
    if (!run) return;
    if (replay) {
      runs.delete(run);
      paperReady.add(run);
      primed.set(run, preparedPaper);
    } else if (!runs.has(run)) primed.set(run, resumePaper);
  }
  return { sample, settle, startHud, primeResume };
}
