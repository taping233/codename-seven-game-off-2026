const DRAG_SLOP = 5;
const VELOCITY_WINDOW_MS = 90;
const MAX_SPEED = 2600;
const DECELERATION_RATE = .99;

/** Select a detent using the projected stop point of the release velocity. */
export function projectLingangSheetDetent(height, velocity, half, expanded) {
  const projected = height + velocity / 1000 * DECELERATION_RATE / (1 - DECELERATION_RATE);
  if (projected < half / 2) return 'closed';
  if (expanded > half && projected > (half + expanded) / 2) return 'expanded';
  return 'half';
}

/** Owns resizing input from the grab handle. Panel scrolling and canvas panning stay native. */
export function bindLingangSheetGesture(handle, { signal, onStart, onDrag, onFinish }) {
  const view = handle.ownerDocument.defaultView;
  let gesture = null;
  let suppressClick = false;

  /** @param {PointerEvent} event */
  function sample(event) {
    const { clientY, timeStamp } = event;
    const offset = gesture.y - clientY;
    const samples = gesture.samples;
    samples.push({ offset, time: timeStamp });
    while (samples.length > 1 && samples[0].time < timeStamp - VELOCITY_WINDOW_MS) samples.shift();
    if (Math.abs(offset) >= DRAG_SLOP) gesture.dragged = true;
    return offset;
  }

  function finish(offset = 0, velocity = 0, canceled = false) {
    if (!gesture) return false;
    const { id, dragged } = gesture;
    gesture = null;
    suppressClick = dragged || canceled;
    try { if (handle.hasPointerCapture?.(id)) handle.releasePointerCapture(id); }
    catch { /* The browser may have released this pointer. */ }
    onFinish({ offset, velocity, dragged, canceled });
    return true;
  }
  const cancel = () => finish(0, 0, true);

  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.isPrimary === false || gesture || handle.disabled) return;
    suppressClick = false;
    gesture = { id: event.pointerId, y: event.clientY, dragged: false, samples: [] };
    sample(event);
    onStart();
    try { handle.setPointerCapture?.(event.pointerId); }
    catch { /* Window listeners still cover movement and release. */ }
  }, { signal });
  view.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return;
    const offset = sample(event);
    if (gesture.dragged) onDrag(offset);
  }, { signal });
  view.addEventListener('pointerup', event => {
    if (gesture?.id !== event.pointerId) return;
    const offset = sample(event);
    const first = gesture.samples[0];
    const elapsed = event.timeStamp - first.time;
    const speed = elapsed > 0 ? (offset - first.offset) * 1000 / Math.max(elapsed, 8) : 0;
    finish(offset, Math.max(-MAX_SPEED, Math.min(MAX_SPEED, speed)));
  }, { signal });
  const cancelMatching = event => { if (gesture?.id === event.pointerId) cancel(); };
  view.addEventListener('pointercancel', cancelMatching, { signal });
  handle.addEventListener('lostpointercapture', cancelMatching, { signal });
  handle.addEventListener('click', event => {
    if (event.detail && suppressClick) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }
  }, { signal });
  return { cancel };
}
