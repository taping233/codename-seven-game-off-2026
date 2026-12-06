import { uiText } from '../ui/game-language.js';
const categories = [
  ['', '全部', 'All', '▦'],
  ['battle', '战斗卡牌', 'Combat Cards', '✦'],
  ['supplies', '消耗物品', 'Consumables', '▣'],
  ['growth', '职业卡牌', 'Class Cards', '◈'],
];

export function warehouseCategoriesV7HTML(group = '') {
  return `<nav class="warehouse-categories-v7" aria-label="${uiText('战利品用途', 'Loot Categories')}">${categories.map(([id, chinese, english, icon]) => `<button type="button" class="${group === id ? 'on' : ''}" data-act="warehouseGroup" data-group="${id}" aria-pressed="${group === id}"><span aria-hidden="true">${icon}</span><b>${uiText(chinese, english)}</b></button>`).join('')}</nav>`;
}
