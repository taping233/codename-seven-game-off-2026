import { findMapTravelPath } from '../run/map-travel-path.js';
import { entrySupplyGate } from '../run/node-reward-state.js';
import { mapNodeInfo } from '../core/node-info.js';
import { gameLanguage, translateGameText, uiText } from './game-language.js';
import '../../css/map-navigation.css';

function floorGoal(game, layer) {
  if (game.layerIdx < 3) {
    const door = layer.doors?.find(item => item.toLayer > game.layerIdx);
    return door && { index: door.at, label: `前往第 ${door.toLayer + 1} 层` };
  }
  const [type, label] = game.bossKilled ? ['extraction', '前往终局撤离点']
    : game.altarActivated || game.altarSkipped ? ['boss', '前往首脑巢穴'] : ['altar', '前往祭坛'];
  const index = layer.logical.findIndex(cell => cell.def?.type === type);
  return index < 0 ? null : { index, label };
}

function pathToGoal(layer, floor, start, goal) {
  const parents = new Map([[start, null]]);
  const queue = [start];
  for (let position = 0; position < queue.length; position++) {
    const index = queue[position];
    if (index === goal) {
      const path = [];
      for (let node = index; node !== start; node = parents.get(node)) path.unshift(node);
      return path;
    }
    for (const [nextFloor, nextIndex] of layer.logical[index].next || []) {
      if (nextFloor !== floor || !layer.logical[nextIndex] || parents.has(nextIndex)) continue;
      parents.set(nextIndex, index);
      queue.push(nextIndex);
    }
  }
  return [];
}

export function mapNavigationOptions(game) {
  const li = game.layerIdx;
  const layer = game.layerData?.[li];
  const current = layer?.logical?.[game.trackPos];
  if (!current) return { label: '', options: [] };
  if (entrySupplyGate(game)) {
    return { label: '入城', options: [{ index: game.trackPos, name: '入城补给', recommended: true }] };
  }
  const goal = floorGoal(game, layer);
  const isKnown = index => index === game.trackPos || !Object.keys(game.seen || {}).length ||
    !!(game.seen?.[`${li},${index}`] || game.visited?.[`${li},${index}`]);
  const relevant = index => isKnown(index) && findMapTravelPath(game, { li, idx: index }) !== null;
  const choices = new Set((current.next || []).filter(([floor, index]) => floor === li && relevant(index))
    .map(([, index]) => index));
  let recommended;
  if (goal?.index === game.trackPos) recommended = game.trackPos;
  else if (goal) recommended = pathToGoal(layer, li, game.trackPos, goal.index).reverse().find(relevant);
  if (recommended !== undefined) choices.add(recommended);
  const options = [...choices].map(index => ({
    index,
    name: layer.logical[index].def?.name || '相邻地点',
    recommended: index === recommended,
  })).sort((a, b) => Number(b.recommended) - Number(a.recommended));
  return { label: recommended === undefined ? '相邻地点' : goal.label, options };
}

export function renderMapNavigation(viewport, game) {
  if (!viewport) return;
  const doc = viewport.ownerDocument;
  let nav = viewport.querySelector('.map-route-nav');
  const visible = game.runActive && game.state === 'idle' && !game.battleActive && !game.nestActive &&
    doc.getElementById('overlay')?.hidden && doc.getElementById('title')?.hidden &&
    !doc.body.classList.contains('lobby');
  if (!visible) { if (nav) nav.hidden = true; return; }
  const { label, options } = mapNavigationOptions(game);
  if (!options.length) { if (nav) nav.hidden = true; return; }
  if (!nav) {
    nav = doc.createElement('nav');
    nav.className = 'map-route-nav';
    viewport.append(nav);
    nav.addEventListener('click', event => {
      const button = event.target instanceof doc.defaultView.Element && event.target.closest('button[data-map-next]');
      if (!button) return;
      const li = Number(button.getAttribute('data-floor'));
      const idx = Number(button.getAttribute('data-map-next'));
      viewport.dispatchEvent(new doc.defaultView.CustomEvent('sdt:map-action', { detail: {
        action: 'route-location', target: { li, idx },
      } }));
    });
  }
  nav.hidden = false;
  nav.setAttribute('aria-label', uiText('地图路线', 'Map Routes'));
  const key = JSON.stringify([gameLanguage(), game.layerIdx, label, options]);
  if (nav.getAttribute('data-route-key') === key) return;
  nav.setAttribute('data-route-key', key);
  const title = doc.createElement('span');
  title.textContent = uiText(label, translateGameText(label).replace(/^前往第 (\d+) 层$/, 'Toward Floor $1'));
  const buttons = options.map(option => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.dataset.mapNext = String(option.index);
    button.dataset.floor = String(game.layerIdx);
    button.toggleAttribute('data-map-recommended', option.recommended);
    const translatedName = translateGameText(option.name);
    const site = game.layerData[game.layerIdx].logical[option.index];
    button.textContent = gameLanguage() === 'en' && translatedName === option.name
      ? translateGameText(mapNodeInfo(game, { li: game.layerIdx, idx: option.index, def: site.def })[0])
      : translatedName;
    return button;
  });
  nav.replaceChildren(title, ...buttons);
}
