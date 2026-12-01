import { captureOverlayReturnState, restoreOverlayReturnState } from '../ui/overlay-return-state.js';
import { syncViewElement } from '../ui/view-children-sync.js';

// Reconcile only the mounted backpack presentation; inventory rules stay in its callers.
function syncAttributes(current, next) {
  if (current.matches('.bag-tile[data-card-state-motion="true"]')) {
    next.dataset.cardStateMotion = 'true';
    for (const property of ['transform','outline-color']) {
      const value = current.style.getPropertyValue(property);
      if (value) next.style.setProperty(property, value, current.style.getPropertyPriority(property));
    }
  }
  for (const { name } of [...current.attributes]) if (!next.hasAttribute(name)) current.removeAttribute(name);
  for (const { name, value } of next.attributes) if (current.getAttribute(name) !== value) current.setAttribute(name, value);
}
function syncTile(current, next) {
  syncAttributes(current, next);
  // The card face is an opaque rendered child. Keep it only when its full DOM is
  // equal; count/status siblings can change without remounting unchanged artwork.
  const wanted = [...next.childNodes];
  wanted.forEach((node, index) => {
    const old = current.childNodes[index];
    if (!old) current.append(node);
    else if (!old.isEqualNode(node)) old.replaceWith(node);
  });
  while (current.childNodes.length > wanted.length) current.lastChild.remove();
}
const tileKey = tile => JSON.stringify([tile.dataset.paneKey ?? null, tile.dataset.stack ?? null, tile.dataset.supply ?? null]);
function reconcileGrid(current, next) {
  const byKey = new Map();
  for (const tile of current.children) {
    const key = tileKey(tile);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(tile);
  }
  const tiles = [...next.children].map(wanted => {
    const tile = byKey.get(tileKey(wanted))?.shift();
    if (!tile) return wanted;
    syncTile(tile, wanted);
    return tile;
  });
  tiles.forEach((tile, index) => { if (current.children[index] !== tile) current.insertBefore(tile, current.children[index] || null); });
  while (current.children.length > tiles.length) current.lastElementChild.remove();
}
function replacePart(root, nextRoot, selector, before) {
  const current = root.querySelector(selector), next = nextRoot.querySelector(selector);
  if (current && next) { if (!current.isEqualNode(next)) current.replaceWith(next); }
  else if (current) current.remove();
  else if (next) root.insertBefore(next, before || null);
}

// Keep filter controls and their moving selection plate mounted during same-zone refreshes.
function reconcileTools(root, nextRoot, board) {
  const current = root.querySelector('.bag-tools'), next = nextRoot.querySelector('.bag-tools');
  if (!current || !next) { replacePart(root, nextRoot, '.bag-tools', board); return; }
  const retained = new Set();
  for (const wanted of [...next.children]) {
    const item = [...current.children].find(node => node.dataset.act === wanted.dataset.act
      && node.dataset.f === wanted.dataset.f && node.className.replace(/\bon\b/g, '').trim() === wanted.className.replace(/\bon\b/g, '').trim());
    if (!item) { current.insertBefore(wanted, current.querySelector('.selection-state-plate')); retained.add(wanted); continue; }
    retained.add(item);
    syncViewElement(item, wanted, {
      preserveAttribute:(current, _next, name) => name === 'aria-busy'
        && current.tagName === 'BUTTON' && current.hasAttribute('data-room-save-locked'),
    });
  }
  for (const item of [...current.children]) if (!retained.has(item) && !item.classList.contains('selection-state-plate')) item.remove();
}

export function patchBackpackPane(UI, SDT, markup, bagZone, refreshOnly) {
  const mountedBag = refreshOnly && UI.el.ovBody?.querySelector('.bag-v2');
  if (!mountedBag || UI.el.overlay.hidden || UI.el.overlay.classList?.contains('closing')) return false;
  const template = document.createElement('template');
  template.innerHTML = SDT.Icons.rich(markup);
  const next = template.content.querySelector('.bag-col');
  const previous = mountedBag.querySelector('.bag-col');
  const board = previous?.querySelector('.bag-board'), grid = board?.querySelector('.bag-grid');
  const nextBoard = next?.querySelector('.bag-board'), nextGrid = nextBoard?.querySelector('.bag-grid');
  if (!previous || !next || !board || !grid || !nextBoard || !nextGrid) return false;
  const sameZone = grid.dataset.zone === bagZone;
  const focused = previous.contains(document.activeElement) ? document.activeElement : null;
  const position = sameZone ? captureBackpackPosition(UI.el.ovBody) : null;
  if (!sameZone) previous.replaceWith(next);
  else {
    reconcileGrid(grid, nextGrid);
    replacePart(previous, next, '.bag-head2', board);
    reconcileTools(previous, next, board);
    replacePart(board, nextBoard, '.bag-receipt', grid);
    replacePart(board, nextBoard, '.bag-supply-pager', grid);
    replacePart(board, nextBoard, '.bag-empty2');
    restoreBackpackPosition(UI.el.ovBody, position, {
      restoreFocus:!!focused && document.activeElement !== focused,
    });
  }
  for (const button of mountedBag.querySelectorAll('.bag-rz')) {
    const zone = button.dataset.zone;
    const source = template.content.querySelector('.bag-rz[data-zone="' + zone + '"]');
    if (button.classList.contains('on') !== (zone === bagZone)) button.classList.toggle('on', zone === bagZone);
    if (button.getAttribute('aria-pressed') !== String(zone === bagZone)) button.setAttribute('aria-pressed', String(zone === bagZone));
    if (button.getAttribute('aria-label') !== source.getAttribute('aria-label')) button.setAttribute('aria-label', source.getAttribute('aria-label'));
    const badge = button.querySelector('.bag-bdg'), text = source.querySelector('.bag-bdg').textContent;
    if (badge.textContent !== text) badge.textContent = text;
  }
  return true;
}

// Container, confirmation and close/reopen paths share the same presentation snapshot.
export function captureBackpackPosition(body, name) {
  const board = body?.querySelector('.bag-board'), grid = board?.querySelector('.bag-grid');
  if (!board || !grid) return null;
  const tiles = [...grid.children];
  const active = body.contains(document.activeElement) ? document.activeElement : null;
  const target = name ? tiles.find(tile => tile.dataset.stack === name) : active;
  const context = { zone:grid.dataset.zone,
    name:target?.dataset.stack, index:tiles.indexOf(target),
    paneKey:target?.dataset.paneKey, supply:target?.hasAttribute('data-supply'),
    supplyPage:/** @type {HTMLInputElement} */ (board.querySelector('[data-supply-page]'))?.value,
    supplyInput:target?.hasAttribute('data-supply-page'),
    action:target?.dataset.act, filter:target?.dataset.f, page:target?.dataset.page, actionZone:target?.dataset.zone,
    help:target?.dataset.help };
  return captureOverlayReturnState(body, target, { readContext:() => context, scrollTargets:[board] });
}
export function restoreBackpackPosition(body, snapshot, { restoreFocus = true } = {}) {
  const board = body?.querySelector('.bag-board'), grid = board?.querySelector('.bag-grid');
  const state = snapshot?.context;
  if (!state || !board || !grid || grid.dataset.zone !== state.zone) return;
  restoreOverlayReturnState(body, snapshot, {
    resolveFocus:() => {
      if (!restoreFocus) return null;
      const tiles = [...grid.children];
      const exact = tiles.find(tile => state.paneKey && tile.dataset.paneKey === state.paneKey);
      if (exact) return exact;
      if (state.supply) return board.querySelector('.bag-supply-pager button:not(:disabled)')
        || tiles.find(tile => tile.hasAttribute('data-supply')) || body.querySelector(`.bag-rz[data-zone="${state.zone}"]`);
      if (state.supplyInput) return board.querySelector('[data-supply-page]')
        || tiles[0] || body.querySelector(`.bag-rz[data-zone="${state.zone}"]`);
      return tiles.find(tile => state.name && tile.dataset.stack === state.name)
        || (state.index >= 0 ? tiles[Math.min(state.index, tiles.length - 1)] : null)
        || (state.action && [...body.querySelectorAll('[data-act]')].find(node =>
          node.dataset.act === state.action && node.dataset.f === state.filter && node.dataset.page === state.page
          && node.dataset.zone === state.actionZone && node.dataset.help === state.help && !node.hasAttribute('disabled')))
        || (state.action?.startsWith('bagSupply') && (board.querySelector('.bag-supply-pager button:not(:disabled)') || tiles[0]))
        || body.querySelector(`.bag-rz[data-zone="${state.zone}"]`);
    },
  });
}
