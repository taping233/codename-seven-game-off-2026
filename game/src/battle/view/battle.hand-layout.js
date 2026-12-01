// Keep the reading size stable; fit a hand by changing overlap, not card typography.
const CARD_WIDTH = 260;
const PREFERRED_STEP = 190;
const REST_DROP = 64;

// Distance-based spacing and time-based motion follow OpenHearthstone's hand presentation.
export const HAND_NEUTRAL_DRAG_SCALE = 1.16;
export const HAND_PICKUP_DISTANCE = 8;
export function handNeighborOffset(distance) {
  return Math.sign(distance) * 46 * Math.exp(-Math.abs(distance) * .4);
}

export function handMotionBlend(seconds) {
  return -Math.expm1(-17 * Math.max(0, seconds));
}
export function handDisplayLayout(index, count, width) {
  if (!Number.isInteger(count) || count < 1 || count > 9 || !Number.isInteger(index) || index < 0 || index >= count) {
    throw new RangeError('Battle hand layout supports one to nine groups');
  }
  const available = Number.isFinite(width) ? Math.max(CARD_WIDTH, width) : 1150;
  const step = count > 1 ? Math.min(PREFERRED_STEP, (available - CARD_WIDTH) / (count - 1)) : 0;
  return { index, x: Math.round((index - (count - 1) / 2) * step), y: 0, rot: 0, scale: 1,
    rest: REST_DROP,
    visibleWidth: index === count - 1 ? CARD_WIDTH - 16 : Math.max(0, Math.floor(step) - 16) };
}
