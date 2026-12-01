import { motionReduced } from './motion-presets.js';
import { registerScreenOwner } from './screen-owner.js';
import { transitionFrame, transitionPause } from './transition-handoff.js';
import { isTurbo } from '../core/turbo.js';
import '../../css/lingang-map-entry-prelude.css';

const paperColors = ['#ebe8e7', '#d8c49d', '#ebc9d2', '#090824'];
const darkDuration = 140;
const paperDuration = 300;
const passingDuration = 180;
let activePrelude = null;

/** @param {{isCurrent?: () => boolean, signal?: AbortSignal}} [options] */
export function beginLingangMapPrelude({ isCurrent = () => true, signal } = {}) {
  if (motionReduced() || isTurbo() || signal?.aborted || !isCurrent()) return null;
  if (document.querySelector('.lingang-map-entry-prelude')) return null;
  const element = document.createElement('div');
  element.className = 'lingang-map-entry-prelude';
  element.setAttribute('role', 'presentation');
  element.dataset.phase = 'source';
  document.body.append(element);
  const controller = new AbortController();
  const effects = new AbortController();
  const current = () => !controller.signal.aborted && isCurrent();
  const skip = () => { element.dataset.skip = ''; effects.abort(); };
  const releaseInput = registerScreenOwner({ root:element, priority:120, isCurrent:current, onBack:skip });
  const dispose = () => {
    controller.abort();
    effects.abort();
    signal?.removeEventListener('abort', dispose);
    releaseInput();
    element.remove();
    if (activePrelude === operation) activePrelude = null;
  };
  signal?.addEventListener('abort', dispose, { once:true });

  async function phase(name, duration) {
    if (!current()) return false;
    element.style.setProperty('--lg-entry-phase-duration', `${duration}ms`);
    element.dataset.phase = name;
    await transitionPause(motionReduced() ? 0 : duration, effects.signal);
    return current();
  }

  const black = (async () => {
    await transitionFrame(controller.signal);
    await transitionFrame(controller.signal);
    return phase('black', darkDuration);
  })();
  const operation = {
    black, dispose,
    async paper(layer) {
      if (!await black || !current()) return false;
      element.style.setProperty('--lg-entry-paper', paperColors[layer] || paperColors[0]);
      return phase('paper', paperDuration);
    },
    async unveil() {
      try { return await phase('passing', passingDuration); }
      finally { dispose(); }
    },
  };
  activePrelude = operation;
  return operation;
}

export function currentLingangMapPrelude() { return activePrelude; }

export function lingangMapPreludeHolding() {
  return !!document.querySelector('.lingang-map-entry-prelude:not([data-phase="passing"])');
}
