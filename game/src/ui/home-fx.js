import { interfaceReducedMotion } from './interface-motion.js';
import '../../css/home-polish.css';
import { watchSurfaceActivity } from './surface-activity.js';

// Visible homepage effects and selected-control feedback.
const title = document.getElementById('title');
const inner = /** @type {HTMLElement} */ (title?.querySelector('.title-inner'));
const credits = /** @type {HTMLDialogElement} */ (document.getElementById('homeCredits'));

function sceneInteractive() {
  return !title.hidden && !document.hidden && !credits?.open
    && !title.classList.contains('wallpaper-only') && title.dataset.homePhase !== 'out'
    && !document.body.classList.contains('page-covered');
}

function make(tag, className, vars = {}) {
  const el = document.createElement(tag);
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  for (const [key, value] of Object.entries(vars)) el.style.setProperty(key, value);
  return el;
}

const PICKS = new Set(['mStart', 'mGuide', 'btnCardLib', 'mSettings', 'mCredits', 'btnTitleExit']);

function center(el) {
  const box = el.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function ripple(button, event) {
  const box = button.getBoundingClientRect();
  const sx = box.width ? button.clientWidth / box.width : 1;
  const sy = box.height ? button.clientHeight / box.height : 1;
  const x = event.detail ? (event.clientX - box.left) * sx : button.clientWidth / 2;
  const y = event.detail ? (event.clientY - box.top) * sy : button.clientHeight / 2;
  const wave = make('i', 'home-ripple', { '--rx': `${Math.round(x)}px`, '--ry': `${Math.round(y)}px` });
  button.appendChild(wave);
  const expiry = setTimeout(() => wave.remove(), 900);
  wave.addEventListener('animationend', () => {
    clearTimeout(expiry);
    wave.remove();
  }, { once: true });
}

// The clicked control keeps a mark through departure and return so the CSS can choreograph both around it.
function bindPick() {
  const clear = () => {
    delete title.dataset.homePick;
    /** @type {HTMLElement} */ (title.querySelector('.is-picked'))?.classList.remove('is-picked');
  };
  new MutationObserver(() => { if (title.dataset.homePhase === 'rest') clear(); })
    .observe(title, { attributes: true, attributeFilter: ['data-home-phase'] });
  // Registered ahead of home-menu-motion's handler, so the phase is still the one before this click.
  title.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest?.('button');
    if (!button || !title.contains(button) || button.closest('dialog') || button.disabled || !PICKS.has(button.id)) return;
    if (title.dataset.homePhase === 'out' || interfaceReducedMotion()) return;
    clear();
    title.dataset.homePick = button.id;
    button.classList.add('is-picked');
    const from = center(button);
    for (const plate of /** @type {NodeListOf<HTMLElement>} */ (title.querySelectorAll('.home-plate'))) {
      const at = center(plate);
      const delay = plate === button ? 0 : Math.min(90, Math.hypot(at.x - from.x, at.y - from.y) / 11);
      plate.style.setProperty('--hd', `${Math.round(delay)}ms`);
    }
    ripple(button, event);
  }, true);
}

function bindWarmupHint() {
  const tip = document.getElementById('warmupTip');
  const num = document.getElementById('warmupNum');
  if (!tip || !num) return;
  const sync = () => tip.toggleAttribute('data-idle', /^0\s*\/\s*0$/.test(num.textContent.trim()));
  sync();
  new MutationObserver(sync).observe(num, { childList: true, characterData: true, subtree: true });
}

if (title && inner && title.classList.contains('home-composed')) {
  for (const className of ['home-depth', 'home-mist', 'home-grain', 'home-flash']) {
    title.insertBefore(make('div', className), inner);
  }
  watchSurfaceActivity(title, {
    isActive: sceneInteractive,
    extraRoots: [credits],
    onRefresh: active => {
      const ambient = active && !interfaceReducedMotion() ? 'running' : 'paused';
      if (title.dataset.homeAmbient !== ambient) title.dataset.homeAmbient = ambient;
    },
  });
  bindPick();
  bindWarmupHint();
}
