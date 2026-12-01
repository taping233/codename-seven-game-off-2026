import { renderScheduler } from './render-scheduler.js';

const holds = new WeakMap();

export function holdLingangMapFrame(game) {
  const owner = {};
  holds.set(game, owner);
  return () => {
    if (holds.get(game) !== owner) return;
    holds.delete(game);
    renderScheduler.invalidate();
  };
}

export function isLingangMapFrameHeld(game) {
  return holds.has(game);
}
