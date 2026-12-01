const SAMPLE_INTERVAL_MS = 500;
const WAITING_LABEL = '— FPS';

/** @type {HTMLDivElement | null} */
let badge = null;
/** @type {number | null} */
let frameId = null;
/** @type {number | null} */
let sampleStart = null;
let frameCount = 0;

/** @param {number} timestamp */
function sampleFrame(timestamp) {
  frameId = null;
  if (!badge || document.hidden) return;

  if (sampleStart === null) sampleStart = timestamp;
  else {
    frameCount += 1;
    const elapsed = timestamp - sampleStart;
    if (elapsed >= SAMPLE_INTERVAL_MS) {
      const label = `${Math.round(frameCount * 1000 / elapsed)} FPS`;
      if (badge.textContent !== label) badge.textContent = label;
      sampleStart = timestamp;
      frameCount = 0;
    }
  }
  frameId = requestAnimationFrame(sampleFrame);
}

function syncSampling() {
  if (frameId !== null) cancelAnimationFrame(frameId);
  frameId = null;
  sampleStart = null;
  frameCount = 0;
  if (!badge) return;

  badge.textContent = WAITING_LABEL;
  if (!document.hidden) frameId = requestAnimationFrame(sampleFrame);
}

/** @param {boolean} enabled */
export function syncDeveloperFps(enabled) {
  if (enabled === Boolean(badge)) return;
  if (enabled) {
    badge = document.createElement('div');
    badge.id = 'developer-fps';
    document.body.append(badge);
    document.addEventListener('visibilitychange', syncSampling);
  } else {
    document.removeEventListener('visibilitychange', syncSampling);
    badge?.remove();
    badge = null;
  }
  syncSampling();
}
