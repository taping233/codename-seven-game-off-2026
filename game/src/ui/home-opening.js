import { reduceMotion } from '../core/motion.js';
import { storeGet } from '../core/storage.js';
import { createHomeOpeningFilm, HOME_OPENING_DURATION } from './home-opening-film.js';

export const HOME_OPENING_PREFERENCE = 'sdt-home-opening';

function playOpening() {
  const opening = /** @type {HTMLDialogElement | null} */ (document.getElementById('homeOpening'));
  const title = document.getElementById('title');
  const skip = opening?.querySelector('button');
  const door = title?.querySelector('.home-door');
  if (!opening || typeof opening.showModal !== 'function' || !title || !skip ||
      !door || title.hidden || document.hidden || reduceMotion()) return;

  const events = new AbortController();
  const options = { signal: events.signal };
  const film = createHomeOpeningFilm();
  const planet = film.querySelector('.planet');
  let fallback;
  function finish() {
    events.abort();
    clearTimeout(fallback);
    delete title.dataset.homeOpening;
    title.style.removeProperty('--opening-duration');
    film.remove();
    opening.close();
  }
  function skipWithKeyboard(event) {
    event.preventDefault();
    finish();
    document.getElementById('mStart')?.focus({ preventScroll: true });
  }

  opening.addEventListener('animationend', event => {
    if (event.target === opening && event.animationName === 'homeOpeningClock') finish();
  }, options);
  opening.addEventListener('cancel', skipWithKeyboard, options);
  opening.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    skipWithKeyboard(event);
  }, options);
  skip.addEventListener('click', event => {
    finish();
    if (event.detail === 0) document.getElementById('mStart')?.focus({ preventScroll: true });
  }, options);
  window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener('change', finish, options);
  window.addEventListener('pagehide', finish, options);

  // The film planet docks at the live planet's rendered bounds.
  function alignHandoff() {
    const stage = film.getBoundingClientRect();
    const target = door.getBoundingClientRect();
    const width = planet ? parseFloat(getComputedStyle(planet).width) : 0;
    const zoom = stage.width / parseFloat(getComputedStyle(film).width);
    if (!width || !target.width || !zoom) return;
    const x = target.left + target.width / 2 - stage.left - stage.width / 2;
    const y = target.top + target.height / 2 - stage.top - stage.height / 2;
    film.style.setProperty('--dock-x', `${x / zoom}px`);
    film.style.setProperty('--dock-y', `${y / zoom}px`);
    film.style.setProperty('--dock-scale', String(target.width / (width * zoom)));
    film.style.setProperty('--opening-planet-art', getComputedStyle(door).backgroundImage);
  }

  opening.style.setProperty('--opening-duration', `${HOME_OPENING_DURATION}ms`);
  title.style.setProperty('--opening-duration', `${HOME_OPENING_DURATION}ms`);
  opening.prepend(film);
  opening.showModal();
  title.dataset.homeOpening = 'playing';
  alignHandoff();
  window.addEventListener('resize', alignHandoff, options);
  const resize = new ResizeObserver(alignHandoff);
  resize.observe(door);
  resize.observe(film);
  events.signal.addEventListener('abort', () => resize.disconnect(), { once: true });
  fallback = setTimeout(finish, HOME_OPENING_DURATION + 1000);
}

export function showHomeOpening() {
  if (storeGet(HOME_OPENING_PREFERENCE) === '0') {
    delete document.documentElement.dataset.homeOpeningPending;
    return;
  }
  if (!window.sdtDesktop?.isDesktop) {
    try {
      playOpening();
    } finally {
      delete document.documentElement.dataset.homeOpeningPending;
    }
    return;
  }
  // The native splash owns the window until its black reveal is complete.
  const root = document.documentElement;
  const afterDesktopReveal = () => {
    const state = root.dataset.desktopStartup;
    if (state !== 'complete' && state !== 'cancelled') return;
    observer.disconnect();
    if (state === 'complete') playOpening();
  };
  const observer = new MutationObserver(afterDesktopReveal);
  observer.observe(root, { attributes: true, attributeFilter: ['data-desktop-startup'] });
  afterDesktopReveal();
}
