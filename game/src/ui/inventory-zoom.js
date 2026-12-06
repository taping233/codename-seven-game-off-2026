import { esc } from '../core/shared.js';
import { battleStartExplanation } from '../cards/card-battle-start-explanation.js';
import { descRich } from '../cards/cards.view.js';
import { displayCardName } from '../cards/card-language.js';
import { gameLanguage, translateGameText, uiText } from './game-language.js';
import '../../css/inventory-zoom.css';

const mountedInventoryZooms = new WeakMap();

/** @param {import('./ui.dom.types.js').UIElement | null} zoom @param {import('../hub/game.store.types.js').CardSnapshot} card */
export function mountInventoryZoom(zoom, card, { description = card.desc || '' } = {}) {
  if (!zoom) return;
  const mounted = mountedInventoryZooms.get(zoom);
  if (mounted?.card === card && mounted.description === description && mounted.language === gameLanguage()) return;
  zoom.classList.add('inventory-zoom');
  zoom.setAttribute('aria-label', uiText(`${card.name}卡牌详情`, `${displayCardName(card)} Details`));
  const rarity = window.SDT?.Cards?.rarityOf?.(card) ?? card.rarity;
  const metadata = [card.type, rarity].filter(Boolean).map(translateGameText).join(' · ');
  const name = displayCardName(card);
  const startHint = battleStartExplanation(card);
  const effect = `<h3>${uiText('卡牌效果', 'Card Effects')}</h3><div class="inventory-zoom-rules card-rules-copy">${descRich(description, card.id, card)}</div>${startHint ? `<p class="inventory-zoom-start-hint">${esc(translateGameText(startHint))}</p>` : ''}`;
  let info = zoom.querySelector('.inventory-zoom-info');
  if (info) {
    info.querySelector('header h2').textContent = name;
    info.querySelector('header small').textContent = metadata;
    info.querySelector('.inventory-zoom-effect').innerHTML = effect;
  }
  else {
    info = zoom.ownerDocument.createElement('article');
    info.className = 'inventory-zoom-info';
    info.innerHTML = `<header><h2>${esc(name)}</h2><small>${esc(metadata)}</small></header><section class="inventory-zoom-effect">${effect}</section>`;
    zoom.querySelector('.cz-card')?.insertAdjacentElement('afterend', info);
    const close = zoom.querySelector('.cz-close');
    if (close) info.prepend(close);
    const footer = zoom.querySelector('.cz-foot');
    if (footer) info.append(footer);
  }
  mountedInventoryZooms.set(zoom, { card, description, language: gameLanguage() });
}

/** @param {{reserve?: string[]}} [options] */
export function captureInventoryZoomActions({ reserve = [] } = {}) {
  const zoom = /** @type {import('./ui.dom.types.js').UIElement} */ (document.getElementById('cardZoom'));
  if (!zoom) return;
  const acts = window.SDT.UI?._acts || {};
  const names = new Set([...reserve, ...[.../** @type {NodeListOf<HTMLElement>} */ (zoom.querySelectorAll('.cz-foot [data-act]'))].map(button => button.dataset.act)]);
  zoom._inventoryActions = Object.fromEntries([...names].map(name => [name, acts[name]]).filter(([, handler]) => typeof handler === 'function'));
}
