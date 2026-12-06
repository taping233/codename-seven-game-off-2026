import { uiText } from '../ui/game-language.js';
import { baseIcon } from './hub.visuals.js';

const resourceShapes = {
  wood: '<path d="m8 8 13-5 7 2 2 6-3 3-2-2-10-3-6 2-3-1ZM2 15l13-5 11 4 3 6-3 4-13 5-9-3-3-6Zm4 2-2 3 2 4 6 2 3-3-2-5-5-2Zm2 2 3 1 1 3-2 1-3-2Z"/>',
  rations: '<path d="M2 19c0-8 6-13 15-13 8 0 13 4 13 10 0 6-5 10-12 10H9c-4 0-7-2-7-7Zm5-2 2 2 5-6-2-2Zm7 0 2 2 5-7-2-1Zm7 0 2 1 4-5-2-2Z"/>',
  key: '<path d="M12 13a9 9 0 1 1 7 7l-3 3h-4v4H8v3H2v-6Zm8-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/>',
  coin: '<path d="m10 2 12 0 8 8v12l-8 8H10l-8-8V10Zm1 3-6 6v10l6 6h10l6-6V11l-6-6Zm5 4 7 7-7 7-7-7Z"/>',
  rune: '<path fill="#6d5b9a" d="m12 1 9 6-1 11-8 5-8-5L3 7Z"/><path fill="#af9ce0" d="m12 1 9 6-9 5-9-5Zm0 11 8 6-8 5Z"/><path fill="#f3e9ff" d="m12 5 2 5 4 2-4 2-2 5-2-5-4-2 4-2Z"/>',
};

function resourceArt(id, className = 'base-resource-art') {
  return `<svg class="${className}" fill="#e9e0ca" fill-rule="evenodd" viewBox="0 0 ${id === 'rune' ? '24 24' : '32 32'}" aria-hidden="true" focusable="false">${resourceShapes[id]}</svg>`;
}

export function resourceValueHTML(id, label, count, fallback = id) {
  return `<span class="base-resource-value" tabindex="0" aria-label="${label} ${count}" data-resource-name="${label}"><b class="base-resource-number">${count}</b>${Object.hasOwn(resourceShapes, id) ? resourceArt(id, 'base-painted-icon') : baseIcon(id, fallback)}<span class="base-resource-label">${label}</span></span>`;
}

export function resourceStripHTML(base) {
  const items = [['wood', uiText('木材', 'Wood'), base.data.wood || 0], ['rations', uiText('口粮', 'Rations'), base.data.rations || 0], ['key', uiText('钥匙', 'Keys'), base.data.keys || 0], ['coin', uiText('储备币', 'Reserve Coins'), base.data.coins || 0]];
  if (base.data.nestUnlocked || base.data.runes?.length) items.push(['rune', uiText('符文', 'Runes'), base.data.runes?.length || 0]);
  return `<dl class="base-resource-strip" aria-label="${uiText('基地物资', 'Base Resources')}">${items.map(([id, label, count]) => `<div class="base-resource-value" tabindex="0" aria-label="${label} ${count}" data-resource-name="${label}"><dt class="base-resource-label">${resourceArt(id)}<span>${label}</span></dt><dd class="base-resource-number">${count}</dd></div>`).join('')}</dl>`;
}
