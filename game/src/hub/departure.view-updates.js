// Keep the staging page and its card nodes mounted during local selection changes.
import { bindCardNavigation, pulseNumber } from './hub.presentation.js';
import { departureStackKey } from './base-departure.commands.js';
import { displayCardName } from '../cards/card-language.js';
import { translateGameText, uiText } from '../ui/game-language.js';
const mountedViews = new WeakMap();
const bagFaces = new WeakMap();
function stackPresentation(stack, key = departureStackKey(stack)) {
  try { return JSON.stringify([key, stack.card]); }
  catch { return null; }
}
function captureView(root, pool, entries, stash, cells, renderCard) {
  const rows = entries.map(({ node }) => ({ node,
    own:node.getElementsByClassName('dep-own')[0], picked:node.getElementsByClassName('dep-picked-count')[0] }));
  const byId = id => { const node = root.ownerDocument.getElementById(id); return node && root.contains(node) ? node : root.querySelector(`#${id}`); };
  const bag = byId('depBag');
  if (bag && cells && renderCard) for (const [index, cell] of cells.entries()) {
    const node = bag.children[index];
    if (node) bagFaces.set(node, { html:renderCard(cell.card), face:node.firstElementChild, count:node.getElementsByClassName('dep-n')[0] });
  }
  mountedViews.set(root, { pool, rows, bag, signatures:stash.map(stack => stackPresentation(stack)),
    slots:root.querySelector('[data-dep-slots]'), summary:byId('depSummary'),
    footer:byId('depCapacity'), status:byId('depStatus'), pets:[...root.getElementsByClassName('pet-chip')] });
}
function currentView(root, stash) {
  const view = mountedViews.get(root);
  if (!view || !root.contains(view.pool) || !root.contains(view.bag) || stash.length !== view.signatures.length) return null;
  const nodes = view.pool.getElementsByClassName('dep-card');
  if (nodes.length !== view.rows.length) return null;
  const byKey = new Map();
  for (let i = 0; i < stash.length; i++) {
    const stack = stash[i], key = departureStackKey(stack);
    const signature = stackPresentation(stack, key);
    if (signature === null || signature !== view.signatures[i]) return null;
    byKey.set(key, stack);
  }
  for (let i = 0; i < view.rows.length; i++) {
    const row = view.rows[i];
    if (nodes[i] !== row.node || !row.node.contains(row.own) || !row.node.contains(row.picked)) return null;
  }
  for (const node of [view.slots, view.summary, view.footer, view.status, ...view.pets]) if (node && !root.contains(node)) return null;
  return { view, byKey };
}
export function bindDepartureFilters(root, stash, { filters = {}, rarities = [], types = [], rarityOf = card => card.rarity, onFiltersChange = /** @type {(filters:{rarity:string,type:string,cost:string}) => void} */ (() => {}), cells = undefined, renderCard = undefined } = {}) {
  const pool = root?.querySelector('#depPool');
  const selects = {
    rarity: root?.querySelector('#depFilterRarity'),
    type: root?.querySelector('#depFilterType'),
    cost: root?.querySelector('#depFilterCost'),
  };
  if (!pool || Object.values(selects).some(select => !select)) return;
  bindCardNavigation(pool, '.dep-card', { activate: false });
  bindCardNavigation(root.querySelector('#depBag'), '.bag-cell[tabindex]', { activate: false });
  const byName = new Map(stash.map(stack => [departureStackKey(stack), stack.card]));
  const entries = [...pool.querySelectorAll('.dep-card')].map(node => {
    const card = byName.get(node.dataset.stackKey || node.dataset.name) || {};
    return { node, rarity: rarityOf(card) || '', type: card.type || '', cost: card.cost == null ? 'none' : String(card.cost) };
  });
  const fillOptions = (select, values, label, format = translateGameText) => {
    const choices = [{ value: '', label }, ...[...new Set(values.filter(Boolean))].map(value => ({ value, label: format(value) }))];
    select.replaceChildren(...choices.map(choice => {
      const option = root.ownerDocument.createElement('option');
      option.value = choice.value;
      option.textContent = choice.label;
      return option;
    }));
  };
  fillOptions(selects.rarity, [...rarities, ...entries.map(entry => entry.rarity)], uiText('不限稀有度', 'All Rarities'));
  fillOptions(selects.type, [...types, ...entries.map(entry => entry.type)], uiText('不限类型', 'All Types'));
  const costs = [...new Set(entries.map(entry => entry.cost))].sort((a, b) => a === 'none' ? 1 : b === 'none' ? -1 : Number(a) - Number(b));
  fillOptions(selects.cost, costs, uiText('不限费用', 'All Costs'), value => value === 'none' ? uiText('无费用', 'No Cost') : uiText(`${value}费`, `${value} Energy`));
  Object.entries(selects).forEach(([key, select]) => { select.value = filters[key] || ''; });
  const count = root.querySelector('#depFilterCount');
  const empty = root.querySelector('#depNoResults');
  const reset = root.querySelector('#depFilterReset');
  const notices = [...pool.querySelectorAll('.ov-empty')];
  const apply = () => {
    const next = /** @type {{rarity:string,type:string,cost:string}} */ (Object.fromEntries(Object.entries(selects).map(([key, select]) => [key, select.value])));
    const criteria = Object.entries(next).filter(([, value]) => value);
    const active = criteria.length > 0;
    let visible = 0;
    for (const entry of entries) {
      const hidden = !criteria.every(([key, value]) => entry[key] === value);
      if (entry.node.hidden !== hidden) entry.node.hidden = hidden;
      if (!hidden) visible++;
    }
    setText(count, uiText(`显示 ${visible}/${entries.length}`, `Showing ${visible}/${entries.length}`));
    const hideEmpty = visible > 0 || !active;
    if (empty && empty.hidden !== hideEmpty) empty.hidden = hideEmpty;
    if (reset && reset.disabled === active) reset.disabled = !active;
    notices.forEach(notice => { if (notice.hidden !== active) notice.hidden = active; });
    pool.scrollTop = 0;
    onFiltersChange(next);
  };
  Object.values(selects).forEach(select => select.addEventListener('change', apply));
  reset?.addEventListener('click', () => {
    Object.values(selects).forEach(select => { select.value = ''; });
    apply();
  });
  apply();
  captureView(root, pool, entries, stash, cells, renderCard);
}

function setAttribute(node, name, value) {
  if (value == null) { if (node.hasAttribute(name)) node.removeAttribute(name); }
  else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}
function setText(node, value, pulse = false) {
  if (node && node.textContent !== value) { node.textContent = value; if (pulse) pulseNumber(node); }
}
function setHTML(node, value) { if (node && node.innerHTML !== value) node.innerHTML = value; }
function reconcileCells(bag, cells, capacity, renderCell, renderCard, rich, selectionLocked) {
  const named = new Map(), empty = [];
  for (const node of bag.children) {
    const key = node.dataset.stackKey || node.dataset.name;
    if (!key) empty.push(node);
    else { if (!named.has(key)) named.set(key, []); named.get(key).push(node); }
  }
  const next = [];
  for (let i = 0; i < Math.max(capacity, cells.length); i++) {
    const cell = cells[i];
    let node = cell ? named.get(cell.stackKey || cell.card.name)?.shift() : empty.shift();
    if (!cell) {
      if (!node) { node = bag.ownerDocument.createElement('div'); node.className = 'bag-cell empty'; node.setAttribute('aria-hidden', 'true'); }
    } else {
      const html = renderCard(cell.card), saved = node && bagFaces.get(node);
      if (!saved || saved.html !== html || node.firstElementChild !== saved.face || !node.contains(saved.count)) {
        const template = bag.ownerDocument.createElement('template'); template.innerHTML = rich(renderCell(cell));
        node = template.content.firstElementChild;
        bagFaces.set(node, { html, face:node.firstElementChild, count:node.getElementsByClassName('dep-n')[0] });
      } else {
        const name = displayCardName(cell.card);
        const removable = !selectionLocked && cell.selectableCount > 0 && cell.sources?.[0]?.stackKey;
        const fixedLabel = cell.fixedCount ? uiText(`含固定初始牌 ${cell.fixedCount} 张；`, `Includes ${cell.fixedCount} starter cards. `) : '';
        const actionLabel = removable ? uiText('点击查看，拖回仓库移除 1 张自选卡', 'Click to inspect. Drag to the Warehouse to remove one selected card.') : uiText('点击查看详情', 'Click to Inspect');
        setAttribute(node, 'class', `bag-cell ${cell.fixed ? 'fixed' : 'filled'}`);
        setAttribute(node, 'draggable', removable ? 'true' : null);
        setAttribute(node, 'data-remove-key', removable || null);
        setAttribute(node, 'aria-label', `${name} ×${cell.count}${uiText('，', ', ')}${fixedLabel}${actionLabel}`);
        setAttribute(node, 'title', `${name} ×${cell.count} · ${fixedLabel}${actionLabel}`);
        setText(saved.count, `×${cell.count}`);
      }
    }
    next.push(node);
  }
  next.forEach((node, index) => { if (bag.children[index] !== node) bag.insertBefore(node, bag.children[index] || null); });
  while (bag.children.length > next.length) bag.lastElementChild.remove();
}

export function updateDepartureView(root, { stash, picks, availability = undefined, selectionLocked = false, cells, renderCell, renderCard, slots, capacity, capacityHtml, hint, petId, rich, summaryHtml }) {
  const current = currentView(root, stash);
  if (!current) return false;
  const { view: { rows, bag, slots: count, summary, footer, status, pets }, byKey } = current;
  for (const { node:card, own:owned, picked:pickedCount } of rows) {
    const key = card.dataset.stackKey || card.dataset.name;
    const stack = byKey.get(key);
    if (!stack) continue;
    const name = displayCardName(stack.card);
    const selected = picks[key] || 0;
    const remaining = Math.max(0, stack.count - selected);
    const addState = availability?.get(key);
    const canAdd = addState ? addState.canAdd : remaining > 0;
    const reason = addState?.reason || uiText('仓库中没有更多此卡', 'No more copies in the Warehouse.');
    if (card.classList.contains('picked') !== (selected > 0)) card.classList.toggle('picked', selected > 0);
    if (card.classList.contains('drained') !== (remaining <= 0)) card.classList.toggle('drained', remaining <= 0);
    card.classList.toggle('unavailable', !canAdd);
    setAttribute(card, 'data-can-add', String(canAdd));
    setAttribute(card, 'draggable', canAdd ? 'true' : null);
    setAttribute(card, 'aria-pressed', selected > 0 ? 'true' : 'false');
    setAttribute(card, 'aria-label', canAdd ? uiText(`带入${name}，还可带 ${remaining} 张`, `Bring ${name}, ${remaining} more available`) : uiText(`${name}，${reason}，点击查看详情`, `${name}. ${reason} Click to inspect.`));
    setAttribute(card, 'title', canAdd ? uiText(`${name} · 还可带 ${remaining}`, `${name} · ${remaining} more available`) : `${name} · ${reason} · ${uiText('点击查看详情', 'Click to Inspect')}`);
    setText(owned, String(remaining), true);
    if (pickedCount) {
      setText(pickedCount, String(selected), true);
      setAttribute(pickedCount, 'title', uiText(`已选带入 ${selected} 张`, `${selected} selected`));
    }
  }
  reconcileCells(bag, cells, capacity, renderCell, renderCard, rich, selectionLocked);
  bag.classList.toggle('full', slots >= capacity);
  if (count) {
    const changed = count.textContent !== `${slots}/${capacity}`;
    if (changed) count.textContent = `${slots}/${capacity}`;
    count.classList.toggle('fulled', slots >= capacity);
    if (changed) pulseNumber(count);
  }
  if (summary && summaryHtml !== undefined) setHTML(summary, rich(summaryHtml));
  setHTML(footer, rich(capacityHtml));
  if (status) {
    status.hidden = !hint;
    setHTML(status, hint ? rich(hint) : '');
  }
  pets.forEach(chip => chip.classList.toggle('on', chip.dataset.id === petId));
  return true;
}
