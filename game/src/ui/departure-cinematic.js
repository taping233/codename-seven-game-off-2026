import { coverToBlack, markBlackCovered, revealTransition } from './transition-handoff.js';
import '../../css/departure-cinematic.css';

// The transaction owns readiness; this adapter only fades the outgoing picture
// to black and releases the prepared destination through the shared handoff.
export function createDepartureCinematic(kind = 'departure') {
  const element = document.createElement('div');
  element.className = 'departure-handoff departure-black';
  element.dataset.departureKind = kind;
  element.tabIndex = -1;
  element.setAttribute('role', 'status');
  element.setAttribute('aria-live', 'polite');
  element.setAttribute('aria-label', kind === 'extraction' ? '正在显示撤离结果' : '正在准备下一画面');
  const controller = new AbortController();
  let playback;
  return {
    element,
    // There is no film to skip. Kept as an adapter port for existing consumers.
    skip() {},
    play() {
      return playback ||= coverToBlack(element, { signal:controller.signal });
    },
    covered() { markBlackCovered(element); },
    reveal() {
      return revealTransition(element, { signal:controller.signal, painted:true });
    },
    dispose() { controller.abort(); element.remove(); },
  };
}
