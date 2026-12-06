import '../../css/settings-navigation.css';
import '../../css/home-ui-tokens.css';
import { enterSurface } from './surface-motion.js';
import { uiText } from './game-language.js';

const ENGLISH_TITLES = {
  general: 'Interface & Reading',
  display: 'Graphics & Motion',
  audio: 'Audio',
  input: 'Controls & Combat',
  data: 'Data & Saves',
  about: 'About & Debugging',
};

/** @type {[string, string, string[], [number, number, number, number][]][]} */
const CATEGORIES = [
  // The same three diagonal-cut plates become a viewfinder, shutters, a pulse,
  // a row of keys, stacked file dividers, or a central diagnostic mark.
  ['general', '界面与阅读', ['general'], [[4, 6, 96, 24], [16, 29, 84, 73], [4, 78, 96, 96]]],
  ['display', '画质与动效', ['display'], [[4, 20, 33, 94], [36, 5, 65, 85], [68, 15, 97, 73]]],
  ['audio', '音频', ['audio'], [[3, 43, 31, 73], [35, 7, 65, 93], [69, 33, 97, 66]]],
  ['input', '操作与战斗', ['battle', 'input'], [[5, 29, 33, 76], [36, 29, 64, 76], [67, 29, 95, 76]]],
  ['data', '数据与存档', ['records', 'danger'], [[16, 10, 97, 31], [9, 38, 90, 62], [2, 69, 83, 93]]],
  ['about', '关于与调试', ['credits', 'developer'], [[4, 39, 28, 64], [31, 16, 69, 86], [72, 39, 96, 64]]],
];
const plateGeometry = CATEGORIES.map(([, , , plates]) => plates.map(([left, top, right, bottom], index) => {
  const cut = 7;
  return `--settings-plate-${index + 1}:polygon(${left + cut}% ${top}%,${right}% ${top}%,${right}% ${bottom - cut}%,${right - cut}% ${bottom}%,${left}% ${bottom}%,${left}% ${top + cut}%)`;
}).join(';'));
const plateFacesHTML = '<span></span><span></span><span></span>';

// Build the final structure before the overlay mounts: no connected group moves or
// checkbox reparenting. Callers supply trusted, freshly rendered control HTML.
export function settingsLayoutHTML(groups) {
  const tabs = CATEGORIES.map(([key, title], index) =>
    `<button type="button" class="settings-tab" id="settings-tab-${key}" data-chapter="${key}" role="tab" aria-controls="settings-panel-${key}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}"><span class="ui-control-label">${uiText(title, ENGLISH_TITLES[key])}</span></button>`).join('');
  const panels = CATEGORIES.map(([key, title, names], index) => {
    const content = names.map(name => name === 'danger'
      ? `<details class="settings-secondary" id="settings-extra-danger"><summary>${uiText('清除数据', 'Clear Data')}</summary>${groups[name]}</details>`
      : groups[name]).join('');
    return `<section class="settings-panel" id="settings-panel-${key}" data-chapter="${key}" role="tabpanel" aria-labelledby="settings-tab-${key}"${index ? ' hidden' : ''}>
      <header class="settings-panel-head">
        <div class="settings-composition" aria-hidden="true">
          <div class="settings-plates settings-plates-previous">${plateFacesHTML}</div>
          <div class="settings-plates settings-plates-current" style="${plateGeometry[index]}">${plateFacesHTML}</div>
        </div>
        <span class="settings-chapter-emblem" aria-hidden="true"></span>
        <h3>${uiText(title, ENGLISH_TITLES[key])}</h3>
      </header>
      <div class="settings-chapter-body">
        <div class="settings-paper-content">${content}</div>
      </div>
    </section>`;
  }).join('');
  return `<div class="settings settings-layout"><nav class="settings-nav" role="tablist" aria-label="${uiText('设置分类', 'Settings categories')}" aria-orientation="horizontal">${tabs}</nav><div class="settings-content">${panels}</div></div>`;
}

const initialized = new WeakMap();
export function captureSettingsNavigation(root) { return initialized.get(root)?.capture() || null; }
export function initSettingsNavigation(root, context = null) {
  if (!root || initialized.has(root)) return;
  const nav = /** @type {HTMLElement} */ (root.querySelector('.settings-nav'));
  const content = /** @type {HTMLElement} */ (root.querySelector('.settings-content'));
  const tabs = [.../** @type {NodeListOf<HTMLElement>} */ (nav.querySelectorAll('.settings-tab'))];
  const panels = [.../** @type {NodeListOf<HTMLElement>} */ (content.querySelectorAll('.settings-panel'))];
  const previousPlates = [.../** @type {NodeListOf<HTMLElement>} */ (content.querySelectorAll('.settings-plates-previous'))];
  const chapterEmblems = [.../** @type {NodeListOf<HTMLElement>} */ (content.querySelectorAll('.settings-chapter-emblem'))];
  let selected = Math.max(0, CATEGORIES.findIndex(([key]) => key === context?.category));
  const readingPositions = new Map((context?.positions || []).filter(([key, top]) =>
    CATEGORIES.some(([category]) => category === key) && Number.isFinite(top) && top >= 0));
  const apply = index => {
    root.dataset.settingsCategory = CATEGORIES[index][0];
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
    content.scrollTop = readingPositions.get(CATEGORIES[index][0]) || 0;
  };
  initialized.set(root, { capture:() => {
    readingPositions.set(CATEGORIES[selected][0], content.scrollTop);
    return { category:CATEGORIES[selected][0], positions:[...readingPositions] };
  } });
  const select = (index, focus = false, direction = Math.sign(index - selected)) => {
    if (selected !== index) {
      readingPositions.set(CATEGORIES[selected][0], content.scrollTop);
      content.dataset.settingsTurn = direction < 0 ? 'backward' : 'forward';
      const previousChapter = CATEGORIES[selected][0];
      previousPlates[index].dataset.chapter = previousChapter;
      previousPlates[index].setAttribute('style', plateGeometry[selected]);
      chapterEmblems[index].dataset.chapter = previousChapter;
      apply(index);
      selected = index;
    }
    if (focus) tabs[index].focus({ preventScroll: true });
    tabs[index].scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', event => {
      let target;
      const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (direction) target = (index + direction + tabs.length) % tabs.length;
      if (event.key === 'Home') target = 0;
      if (event.key === 'End') target = tabs.length - 1;
      if (target === undefined) return;
      event.preventDefault();
      select(target, true, direction || Math.sign(target - selected));
    });
  });
  // Fresh markup already selects the first tab and starts at the top.
  // Only a restored category or reading position needs an initial scroll.
  if (selected !== 0 || readingPositions.get(CATEGORIES[0][0])) {
    apply(selected);
    tabs[selected].scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  } else if (root.dataset.settingsCategory !== CATEGORIES[0][0]) {
    root.dataset.settingsCategory = CATEGORIES[0][0];
  }
  enterSurface(root.closest('#overlay'), { restart: false });
}
