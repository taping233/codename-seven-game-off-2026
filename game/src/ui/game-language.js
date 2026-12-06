import { storeGet, storeSet } from '../core/storage.js';
import englishTerms from '../../data/locale/en/terms.json';
import englishCards from '../../data/locale/en/cards.json';
import { applyTitleLanguage } from './title-language.js';
import '../../css/game-language.css';

const LANGUAGE_KEY = 'sdt-language';
const languages = [
  { code: 'zh-CN', name: '简体中文' },
  { code: 'en', name: 'English' },
];
const savedLanguage = storeGet(LANGUAGE_KEY);
let preference = languages.find(language => language.code === savedLanguage)?.code;
let saved = true;
const cardNames = new Map();
for (const { sourceName, name } of Object.values(englishCards)) {
  if (!cardNames.has(sourceName)) cardNames.set(sourceName, name);
  else if (cardNames.get(sourceName) !== name) cardNames.set(sourceName, null);
}

export const uiText = (chinese, english) => preference === 'en' ? english : chinese;
export const gameLanguage = () => preference || 'zh-CN';

/** Translate a display term while keeping the original value available to game logic. */
export function translateGameText(text) {
  if (preference !== 'en' || typeof text !== 'string') return text;
  return Object.hasOwn(englishTerms, text) ? englishTerms[text] : cardNames.get(text) ?? text;
}

function applyLanguage() {
  document.documentElement.lang = preference || 'zh-CN';
  document.title = '代号柒 | Codename Seven';
  applyTitleLanguage(document, uiText);
  const title = document.getElementById('title');
  title?.setAttribute('aria-label', document.title);
  title?.querySelector('.home-cover-title img')?.setAttribute('alt', document.title);
  const labels = [
    ['#homeStartLabel', '进入游戏', 'Enter Game'],
    ['#homeStartHint', '继续对局，或开启新档', 'Resume a run or start a new save'],
    ['#homeGuideLabel', '生存指南', 'Survival Guide'],
    ['#homeGuideHint', '由于工期问题 此处暂未开放', 'Unavailable in this build'],
    ['#homeStudioLabel', '照相馆', 'Photo Studio'],
    ['#homeStudioHint', '查阅卡牌图鉴与收藏', 'Browse cards and collections'],
    ['#mSettings .home-button-cn', '设置', 'Settings'],
    ['#mCredits .home-button-cn', '制作名单', 'Credits'],
    ['#btnTitleExit .home-button-cn', '退出游戏', 'Exit Game'],
    ['#homeCreditsTitle', '制作名单', 'Credits'],
  ];
  for (const [selector, chinese, english] of labels) {
    const label = title?.querySelector(selector);
    if (label) label.textContent = uiText(chinese, english);
  }
  title?.querySelector('#btnTitleExit')?.setAttribute('aria-label', uiText('退出游戏', 'Exit Game'));
  document.getElementById('homeOpening')?.setAttribute('aria-label', uiText('首页开场', 'Opening cinematic'));
  document.querySelector('#homeOpening button')?.setAttribute('aria-label', uiText('跳过开场', 'Skip opening'));
}

function chooseLanguage(code) {
  preference = code;
  saved = storeSet(LANGUAGE_KEY, code);
  applyLanguage();
}

export function languageSettingsHTML() {
  const options = languages.map(({ code, name }) =>
    `<option lang="${code}" value="${code}"${code === preference ? ' selected' : ''}>${name}</option>`).join('');
  return `<div class="settings-field game-language-setting">
    <label class="chk" for="setGameLanguage"><span>${uiText('界面语言', 'Interface Language')}</span>
      <select id="setGameLanguage" aria-describedby="gameLanguageHelp">${options}</select>
    </label>
    <p class="hint" id="gameLanguageHelp">${uiText('语言偏好会保存在当前浏览器。', 'Your language preference is saved in this browser.')}</p>
    <p class="hint" role="status"${saved ? ' hidden' : ''}>${uiText('语言偏好保存失败。刷新后可能恢复上次保存的选择。', 'Could not save language. Reloading may restore your previous choice.')}</p>
  </div>`;
}

export function bindLanguageSettings(root, onChange) {
  const select = /** @type {HTMLSelectElement | null} */ (root.querySelector('#setGameLanguage'));
  select?.addEventListener('change', () => {
    if (!languages.some(language => language.code === select.value)) return;
    chooseLanguage(select.value);
    onChange();
  });
}

export function selectLanguageOnFirstEntry(continueToTitle) {
  applyLanguage();
  if (preference) {
    continueToTitle();
    return;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'game-language-dialog';
  dialog.setAttribute('aria-labelledby', 'gameLanguageTitle');
  dialog.innerHTML = `<h2 id="gameLanguageTitle">选择语言 <span lang="en">Choose your language</span></h2>
    <div class="game-language-choices">${languages.map(({ code, name }) =>
      `<button type="button" lang="${code}" value="${code}">${name}</button>`).join('')}</div>`;
  dialog.addEventListener('cancel', event => event.preventDefault());
  dialog.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
    chooseLanguage(button.value);
    dialog.close();
    dialog.remove();
    continueToTitle();
  }, { once: true }));
  document.body.append(dialog);
  dialog.showModal();
}
