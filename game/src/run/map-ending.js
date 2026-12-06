import { assetUrl } from '../core/asset-url.js';
import { characterFor } from '../core/characters.js';
import SDT from '../core/sdt-facade.js';
import { isTurbo } from '../core/turbo.js';
import { bindDialogSurface } from '../ui/dialog-surface.js';
import { currentScreenOwner } from '../ui/screen-owner.js';
import { watchSurfaceActivity } from '../ui/surface-activity.js';
import { translateGameText, uiText } from '../ui/game-language.js';
import '../../css/map-ending.css';

// Seam coordinates on the original 1344 × 768 comics. Shared gutters split adjoining panels.
const COMICS = Object.freeze({
  changwuyu: [
    { seam: [0,0,958,0,958,236,0,555], motion: 'surge', cue: 'attackPsychic', text: '紫光划过树冠，逼退了最后一重阻拦。' },
    { seam: [0,555,958,236,958,768,0,768], motion: 'drift', cue: 'rustle', text: '黑雾仍在楼梯间徘徊。常无欲沿着栏杆走向下层。' },
    { seam: [958,0,1344,0,1344,768,958,768], motion: 'stairs', cue: 'scene', text: '走过最后一级台阶，青光照亮了门前。' },
  ],
  xingyue: [
    { seam: [0,0,535,0,535,181,0,474], motion: 'surge', cue: 'attackLightning', text: '星月扬手，一道星芒破空而出。' },
    { seam: [0,474,535,181,535,768,0,768], motion: 'impact', cue: 'armorBreak', text: '星芒击中巨环，碎石从裂口坠下。' },
    { seam: [535,0,801,0,801,768,535,768], motion: 'drift', cue: 'storyClue', text: '星月在月光下停了一瞬，回望来路。' },
    { seam: [801,0,1344,0,1344,768,801,768], motion: 'stairs', cue: 'scene', text: '她提起裙摆，沿青灯照亮的楼梯向下。' },
  ],
  heixiang: [
    { seam: [0,0,825,0,683,768,0,768], motion: 'impact', cue: 'attackBossHeavy', text: '黑像挥下重剑，劈开了迎面扑来的黑影。' },
    { seam: [825,0,1344,0,1344,351,760,351], motion: 'settle', cue: 'armorBreak', text: '碎石落定。他把重剑收回背后。' },
    { seam: [760,351,1344,351,1344,768,683,768], motion: 'stairs', cue: 'scene', text: '他背着剑奔下阶梯，橙色围巾掠过扶栏。' },
  ],
  wu: [
    { seam: [0,0,582,0,640,246,0,560], motion: 'surge', cue: 'attackPsychic', text: '无抬手一点，紫晶迸裂。' },
    { seam: [0,560,640,246,764,768,0,768], motion: 'impact', cue: 'attackSlash', text: '青光横过碎晶，剑落进残骸。' },
    { seam: [582,0,1344,0,1344,768,764,768], motion: 'stairs', cue: 'scene', text: '她转过身，轻快地跑下楼梯。' },
  ],
});

const FRAME_HOLD_MS = 1350;
const FINAL_FRAME_HOLD_MS = 2100;

export const mapEndingCharacters = Object.keys(COMICS).map(id => characterFor(id));

function panelMask(seam) {
  const points = [];
  for (let i = 0; i < seam.length; i += 2) {
    points.push(`${seam[i] / 13.44}% ${seam[i + 1] / 7.68}%`);
  }
  return `polygon(${points.join(', ')})`;
}

/** @param {string} characterId @param {{onDone?:()=>void}} [options] */
export function playMapEnding(characterId, { onDone } = {}) {
  const character = characterFor(characterId);
  const frames = character && COMICS[character.id];
  if (!frames || isTurbo()) { onDone?.(); return; }

  const root = document.createElement('section');
  root.className = 'map-ending';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const name = character.id === 'wu' ? uiText('无', 'Wu') : translateGameText(character.name);
  root.setAttribute('aria-label', uiText(`${name}结局`, `${name}'s Ending`));
  const image = assetUrl(`assets/scenes/map-ending/${character.id}.webp`);
  root.innerHTML = `
    <div class="map-ending__layout">
      <header class="map-ending__header"><h1>${name}</h1><span>${uiText('临港 · 终局撤离', 'Lingang · Final Extraction')}</span></header>
      <div class="map-ending__comic" aria-hidden="true">
        ${frames.map(frame => `
          <div class="map-ending__panel" style="clip-path:${panelMask(frame.seam)}" data-motion="${frame.motion}" hidden>
            <img src="${image}" alt="" draggable="false">
          </div>`).join('')}
      </div>
      <div class="map-ending__controls">
        <p class="map-ending__caption" aria-live="polite"></p>
        <span class="map-ending__progress" aria-label="${uiText('分镜进度', 'Comic Progress')}"></span>
        <button class="map-ending__advance" type="button">${uiText('下一格', 'Next Panel')}</button>
        <button class="map-ending__skip" type="button">${uiText('跳过', 'Skip')}</button>
      </div>
    </div>`;
  document.body.append(root);

  const panels = [...root.querySelectorAll('.map-ending__panel')];
  const images = [...root.querySelectorAll('.map-ending__panel img')];
  const caption = root.querySelector('.map-ending__caption');
  const progress = root.querySelector('.map-ending__progress');
  const next = /** @type {HTMLButtonElement} */ (root.querySelector('.map-ending__advance'));
  let index = 0, finished = false;
  let timer, activity;
  const stopAutoPlay = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const show = () => {
    stopAutoPlay();
    const frame = frames[index];
    panels[index].hidden = false;
    caption.textContent = translateGameText(frame.text);
    progress.textContent = `${index + 1} / ${frames.length}`;
    next.textContent = index === frames.length - 1 ? uiText('继续', 'Continue') : uiText('下一格', 'Next Panel');
    SDT.Sound?.sfx(frame.cue);
    scheduleAutoPlay();
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    stopAutoPlay();
    activity.dispose();
    release();
    root.remove();
    onDone?.();
  };
  const ownsInput = () => !finished && !root.inert && currentScreenOwner()?.root === root;
  const release = bindDialogSurface(root, { initialFocus: next, priority:60, onBack:finish });
  const advance = () => {
    if (!ownsInput()) return;
    if (++index >= frames.length) finish();
    else show();
  };
  const scheduleAutoPlay = () => {
    if (timer !== undefined || !activity?.active() || !ownsInput() || !images[index].complete) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (activity.active()) advance();
    }, index === frames.length - 1 ? FINAL_FRAME_HOLD_MS : FRAME_HOLD_MS);
  };
  activity = watchSurfaceActivity(root, {
    isActive: ownsInput,
    onChange(active) {
      if (active) scheduleAutoPlay();
      else stopAutoPlay();
    },
  });
  for (const image of images) {
    image.addEventListener('load', scheduleAutoPlay);
    image.addEventListener('error', scheduleAutoPlay);
  }
  next.addEventListener('click', advance);
  root.querySelector('.map-ending__comic').addEventListener('click', advance);
  root.querySelector('.map-ending__skip').addEventListener('click', () => {
    if (ownsInput()) finish();
  });
  show();
}
