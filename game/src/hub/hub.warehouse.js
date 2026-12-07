import { translateGameText, uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';
import { cardPackCount } from '../cards/card-packs.js';
import { isCardBrowserCurrent, cardBrowserItems } from '../ui/card-browser-state.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { createHubOperationScope, runHubOperation } from './hub.presentation.js';
import { createCollectionArt } from '../ui/collection-view-art.js';
import { mountCollectionView, collectionItemHTML, collectionWorkspaceHTML } from '../ui/collection-view.js';
import { syncViewChildren } from '../ui/view-children-sync.js';
import { esc, escAttr } from '../core/shared.js';
import { stackKeyOf } from './collection.commands.js';
import { characterFor } from '../core/characters.js';
import { bindCardNavigation } from './hub.presentation.js';
import { captureInventoryZoomActions } from '../ui/inventory-zoom.js';
import { warehouseCategoriesV7HTML } from './hub.warehouse-categories-v7.js';
import { animateBaseRefresh } from './base-motion-v4.js';
import { cardRarityCategories } from '../cards/card-rarity.js';

const state = { slot: null, query: '', type: '', rarity: '', character: '', group: '', key: '', scrollTop:0 };
export function clearWarehouseFilters() { Object.assign(state, { query: '', type: '', rarity: '', character: '', group: '', key: '', scrollTop:0 }); }
const hasWarehouseFilters = () => Boolean(state.query || state.type || state.rarity || (state.group && !state.character));
const inventoryKeyOf = stack => stackKeyOf(stack) || stack.card.name;
function uniqueInventoryIndex(rows, wanted, readKey) {
  let found = -1;
  for (let index = 0, length = rows.length; index < length; index++) {
    if (!(index in rows) || readKey(rows[index]) !== wanted) continue;
    if (found !== -1) return -1;
    found = index;
  }
  return found;
}
const protectedCard = (base, card) => typeof base.isCollectionProtected === 'function'
  ? !!base.isCollectionProtected(card) : !!base.isCollected?.(card);
const rarityCategories = card => cardRarityCategories(card, window.SDT.Cards?.rarityOf?.(card) ?? card.rarity);
const growth = card => !!card.cls && (card.type === '能力卡' || rarityCategories(card).includes('职业'));
const supply = card => card.id === window.SDT.Base.PET_EGG_ID || cardPackCount(card.id) > 0 || !!window.SDT.Base.materialInfo?.(card);
function warehouseStackLabel(stack, pocket) {
  const name = displayCardName(stack.card);
  return uiText(`选择「${name}」，${pocket ? '待复原' : '持有'} ${stack.count} 张`,
    `Select ${name}, ${stack.count} ${stack.count === 1 ? 'card' : 'cards'} ${pocket ? 'awaiting recovery' : 'owned'}`);
}
function warehouseTypeCount(count) {
  return uiText(`${count} 种`, `${count} distinct ${count === 1 ? 'card' : 'cards'}`);
}
function matches(card) {
  const search = state.query.toLowerCase();
  return (!search || card.name.toLowerCase().includes(search) || displayCardName(card).toLowerCase().includes(search)) && (!state.type || card.type === state.type) && (!state.rarity || rarityCategories(card).includes(state.rarity))
    && (!state.character || characterFor(card.cls)?.id === state.character)
    && (!state.group || (state.group === 'growth' ? growth(card) : state.group === 'supplies' ? supply(card) : !supply(card)));
}
function synchronize(base) {
  if (state.slot !== base.slot) { clearWarehouseFilters(); state.slot = base.slot; }
}
export function focusWarehouseForCharacter(id) { synchronize(window.SDT.Base); clearWarehouseFilters(); state.character = characterFor(id)?.id || ''; state.group = 'growth'; }
export function warehouseSectionsHTML(base, view = 'cards') {
  const pending = (base.data.pocket || []).reduce((sum, stack) => sum + stack.count, 0);
  const tabs = [{id:'cards', name:uiText('仓库', 'Warehouse'), icon:'archive'}, {id:'pocket', name:uiText('待复原', 'Awaiting Recovery'), icon:'consumed-pile', count:pending}];
  return `<nav class="warehouse-sections" aria-label="${uiText('后勤分区', 'Logistics Sections')}">${tabs.map(tab => `
    <button type="button" class="base-link warehouse-view" data-act="hubStashView" data-view="${tab.id}"${view === tab.id ? ' aria-current="page"' : ''}><span aria-hidden="true">[[icon:${tab.icon}]]</span><span>${tab.name}</span>${tab.count === undefined ? '' : ` <b data-warehouse-pocket-count>${uiText(`${tab.count} 张`, String(tab.count))}</b>`}</button>
  `).join('')}</nav>`;
}
function warehouseSummary(base, pocket) {
  return { stock:(pocket ? base.data.pocket : base.data.stash).reduce((sum, stack) => sum + stack.count, 0),
    room:base.stashRoom?.() ?? '—', keys:base.data.keys || 0 };
}
function warehouseSummaryHTML(base, pocket) {
  const facts = warehouseSummary(base, pocket);
  return `<dl class="warehouse-custody-facts">${pocket ? '' : `<div><dt>${uiText('在库卡牌', 'Cards in Storage')}</dt><dd><b data-warehouse-stock>${facts.stock}</b>${uiText(' 张', '')}</dd></div>`}<div><dt>${uiText('仓库空位', 'Free Warehouse Slots')}</dt><dd><b data-warehouse-room>${facts.room}</b>${uiText(' 格', '')}</dd></div>${pocket ? `<div><dt>${uiText('钥匙', 'Keys')}</dt><dd><b data-warehouse-keys>${facts.keys}</b>${uiText(' 把', '')}</dd></div>` : ''}</dl>`;
}
function updateWarehouseSummary(root, base, pocket) {
  const facts = warehouseSummary(base, pocket);
  for (const key of ['stock', 'room', 'keys']) {
    const target = root.querySelector(`[data-warehouse-${key}]`);
    if (target) target.textContent = String(facts[key]);
  }
}
function itemHTML(base, pocket, stack, filtered = !pocket && !matches(stack.card)) {
  return collectionItemHTML(inventoryKeyOf(stack),displayCardName(stack.card),{
    className:'stash-cell',artClass:'warehouse-card-art',captionClass:'stash-card-caption',selectedClass:'selected',selected:inventoryKeyOf(stack) === state.key,
    attrs:{'data-stack-key':inventoryKeyOf(stack),'data-name':stack.card.name,'data-browse-filtered':filtered},
    ariaLabel:warehouseStackLabel(stack, pocket),caption:`<strong class="stack-count">×${stack.count}</strong>`,
    status:protectedCard(base,stack.card) ? `<span class="warehouse-protected">${uiText('收藏保护', 'Collection Protection')}</span>` : '',
  });
}
function itemsHTML(base,pocket,rows) {
  const matching = new Set(rows);
  return (pocket ? base.data.pocket : base.data.stash).map(stack => itemHTML(base,pocket,stack,!pocket && !matching.has(stack))).join('');
}
function filterOptionsHTML(base, field, label) {
  const values = new Set(base.data.stash.flatMap(({ card }) => field === 'rarity' ? rarityCategories(card) : [card[field]]).filter(Boolean));
  if (state[field]) values.add(state[field]);
  return `<option value="">${label}</option>` + [...values].map(value => `<option value="${escAttr(value)}"${state[field] === value ? ' selected' : ''}>${esc(translateGameText(value))}</option>`).join('');
}
function syncWarehouseColumns(track) {
  // Each tile reserves its complete framed art and caption height; rows never share the art slot.
  const columns = Math.max(1, Math.floor((track.clientWidth + 12) / 286));
  const layout = `repeat(${columns}, minmax(0,1fr))`;
  if (track.style.gridTemplateColumns !== layout) track.style.gridTemplateColumns = layout;
}
function refreshWarehouseBrowser(browser, reset = false, suppliedItems = null, initialLayout = false) {
  const track = browser.querySelector('.card-browser-track');
  const items = cardBrowserItems(track, suppliedItems);
  let hasVisible = false;
  syncWarehouseColumns(track);
  for (const item of items) {
    const hidden = item.dataset.browseFiltered === 'true';
    if (!hidden) hasVisible = true;
    if (item.hidden !== hidden) item.hidden = hidden;
  }
  const empty = String(!hasVisible);
  if (browser.dataset.empty !== empty) browser.dataset.empty = empty;
  if (reset) state.scrollTop = 0;
  // A new track is already at zero. Its first geometry read belongs to the art pass.
  if (initialLayout ? state.scrollTop !== 0 : track.scrollTop !== state.scrollTop) track.scrollTop = state.scrollTop;
}
function emptyWarehouseHTML(base, pocket) {
  if (pocket) return `<h3>${uiText('暂无待复原卡牌', 'No Cards Awaiting Recovery')}</h3>`;
  const character = characterFor(state.character);
  const eligible = character ? base.data.stash.some(stack => growth(stack.card) && characterFor(stack.card.cls)?.id === character.id) : base.data.stash.length > 0;
  if (character && !eligible) return `<h3>${uiText('暂无该人物的培养卡牌', 'No Training Cards for This Character')}</h3><p>${uiText('通过拆包或基地奖励获得该人物的培养卡牌后，可在这里使用。', 'Use training cards for this character here after receiving them from packs or base rewards.')}</p>`;
  if (!base.data.stash.length) return `<h3>${uiText('仓库暂无卡牌', 'Warehouse Empty')}</h3><p>${uiText('出征带回的卡牌会存入这里。', 'Cards recovered during expeditions are stored here.')}</p><button class="mini-btn" data-act="hubHome">${uiText('返回基地', 'Back to Base')}</button>`;
  return `<h3>${uiText('没有匹配的卡牌', 'No Matching Cards')}</h3><p>${uiText('试试其他牌名，或清除筛选。', 'Try another card name or clear your filters.')}</p>`;
}

export function warehouseHTML(view = 'cards') {
  const { Base: base } = window.SDT;
  synchronize(base);
  const pocket = view === 'pocket';
  const rows = pocket ? base.data.pocket : base.data.stash.filter(stack => matches(stack.card));
  state.key = inventoryKeyOf(rows.find(item => inventoryKeyOf(item) === state.key) || rows[0] || { card: { name: '' } });
  const person = characterFor(state.character);
  const options = (field, label) => filterOptionsHTML(base, field, label);
  return collectionWorkspaceHTML('warehouse',{className:'warehouse-v3 warehouse-v2 ui-scale-system',attrs:{'data-pocket':pocket},
    tools:`<aside class="warehouse-custody" aria-label="${uiText('后勤索引', 'Logistics Index')}">
      ${warehouseSectionsHTML(base, view)}
      ${warehouseSummaryHTML(base, pocket)}
      <div class="warehouse-controls-v12">${pocket
        ? `<p class="warehouse-restore-route"><span aria-hidden="true">[[icon:warning]]</span> ${uiText('出征会清空未复原卡牌。', 'Starting an expedition clears cards awaiting recovery.')}</p>`
        : `${person ? `<div class="warehouse-purpose"><b>${esc(translateGameText(person.name))} · ${uiText('职业卡牌', 'Class Cards')}</b></div>` : '<div class="warehouse-purpose" hidden></div>'}
          ${warehouseCategoriesV7HTML(state.group)}
          <div class="warehouse-toolbar collection-toolbar">
            <input data-warehouse-filter="query" aria-label="${uiText('搜索仓库卡牌', 'Search Warehouse Cards')}" placeholder="${uiText('搜索卡牌', 'Search Cards')}" value="${escAttr(state.query)}">
            <select data-warehouse-filter="type" aria-label="${uiText('筛选卡牌类型', 'Filter by Card Type')}">${options('type', uiText('全部类型', 'All Types'))}</select>
            <select data-warehouse-filter="rarity" aria-label="${uiText('筛选卡牌品质', 'Filter by Rarity')}">${options('rarity', uiText('全部品质', 'All Rarities'))}</select>
          </div>
          <button type="button" class="base-link warehouse-reset" data-act="warehouseReset"${hasWarehouseFilters() ? '' : ' hidden'}>${uiText('清除筛选', 'Clear Filters')}</button>`}
      </div>
    </aside>`,
    list:`<header class="warehouse-rack-head"><h3>${pocket ? uiText('待复原卡牌', 'Cards Awaiting Recovery') : uiText('卡牌清单', 'Card List')}</h3><span data-warehouse-count>${warehouseTypeCount(rows.length)}</span>${pocket ? '' : `<p><span aria-hidden="true">[[icon:info]]</span> ${uiText('点击物资卡可使用', 'Select a supply card to use it')}</p>`}</header><section class="card-browser" data-card-browser="${pocket ? 'warehouse-pocket' : 'warehouse'}" aria-label="${pocket ? uiText('待复原卡牌', 'Cards Awaiting Recovery') : uiText('战利品卡牌', 'Recovered Cards')}"><div class="card-browser-track collection-list" tabindex="0" aria-label="${uiText('向下滚动浏览卡牌', 'Scroll to Browse Cards')}">${itemsHTML(base, pocket, rows)}</div></section>
      <div class="warehouse-no-results"${rows.length ? ' hidden' : ''}>${emptyWarehouseHTML(base, pocket)}</div>`,
  });
}
export function bindWarehouse({ ui, base, sound, openCard, refresh = () => {}, refreshResources = () => {}, notify = (_text, _tone = 'ok') => { void _text; void _tone; }, noticeHTML = () => '' }) {
  const root = /** @type {HTMLElement} */ (document.querySelector('.warehouse-v3'));
  if (!root) return;
  const slotId = base.slot;
  const page = captureOverlayPage(window.SDT.UI);
  const currentWarehouse = () => window.SDT.Base === base && base.slot === slotId
    && page.matches({ includeRevision:false }) && isCardBrowserCurrent(root) && document.querySelector('.warehouse-v3') === root;
  const pocket = root.dataset.pocket === 'true';
  const browser = root.querySelector('[data-card-browser]');
  let artProjection = null;
  const artwork = createCollectionArt({root,track:browser.querySelector('.card-browser-track'),current:currentWarehouse,
    host:'.warehouse-card-art',margin:600,prepareRender:() => {
      const stacks = artProjection || new Map();
      if (!artProjection) for (const stack of pocket ? base.data.pocket : base.data.stash) if (!stacks.has(inventoryKeyOf(stack))) stacks.set(inventoryKeyOf(stack),stack);
      return item => {const stack = stacks.get(item.dataset.stackKey);return stack ? window.SDT.Cards.cardHTML(stack.card,'sm') : null;};
    },
  });
  const refreshArt = artwork.refresh;
  let rows = [], byKey, matchingStacks;
  let initialLayout = true;
  const view = mountCollectionView({root,browser,state,selection:'key',key:'stackKey',selectedClass:'selected',paged:false,
    current:currentWarehouse,reconcile:() => state.key,
    beforeRefresh:() => {
      synchronize(base);
      const list = pocket ? base.data.pocket : base.data.stash;
      byKey = new Map();
      for (const stack of list) if (!byKey.has(inventoryKeyOf(stack))) byKey.set(inventoryKeyOf(stack),stack);
      rows = pocket ? list : list.filter(stack => matches(stack.card));
      matchingStacks = new Set(rows);
      state.key = inventoryKeyOf(rows.find(item => inventoryKeyOf(item) === state.key) || rows[0] || {card:{name:''}});
    },
    matches:item => { const stack = byKey.get(item.dataset.stackKey); return !!stack && (pocket || matchingStacks.has(stack)); },
    layout:(items,reset) => {
      refreshWarehouseBrowser(browser,reset,items,initialLayout);
      initialLayout = false;
      artProjection = byKey;
      try {refreshArt();} finally {artProjection = null;}
    },motion:animateBaseRefresh,
    controls:['query','type','rarity'].map(field => /** @type {[string,string,{composition:boolean,skipEqual:boolean}]} */ ([`[data-warehouse-filter="${field}"]`,field,{composition:false,skipEqual:false}])),
    results:() => {
      updateWarehouseSummary(root, base, pocket);
      const reset = /** @type {HTMLButtonElement} */ (root.querySelector('.warehouse-reset'));
      if (reset) reset.hidden = !hasWarehouseFilters();
      const empty = /** @type {HTMLElement} */ (root.querySelector('.warehouse-no-results'));empty.hidden = rows.length > 0;
      if (!rows.length) empty.innerHTML = emptyWarehouseHTML(base,pocket);
      const count = root.querySelector('[data-warehouse-count]');if (count) count.textContent = warehouseTypeCount(rows.length);
      for (const button of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-act="warehouseGroup"]'))) {
        const on = button.dataset.group === state.group;button.classList.toggle('on',on);button.setAttribute('aria-pressed',String(on));
      }
      const purpose = /** @type {HTMLElement} */ (root.querySelector('.warehouse-purpose'));if (purpose) purpose.hidden = !state.character;
    },
  });
  const update = view.refresh;
  const refreshInventory = (focus = false) => {
    if (!currentWarehouse()) return false;
    const track = browser.querySelector('.card-browser-track');
    const focused = document.activeElement;
    const hadListFocus = focused instanceof HTMLElement && track.contains(focused);
    const stacks = new Map((pocket ? base.data.pocket : base.data.stash).map(stack => [inventoryKeyOf(stack), stack]));
    const items = [...cardBrowserItems(track)];
    state.scrollTop = track.scrollTop;
    if (!stacks.has(state.key)) {
      const index = items.findIndex(item => item.dataset.stackKey === state.key);
      const nearby = [...items.slice(index + 1), ...items.slice(0, Math.max(0, index)).reverse()];
      const next = nearby.find(item => !item.hidden && stacks.has(item.dataset.stackKey));
      state.key = next?.dataset.stackKey || '';
    }
    const existing = new Map(items.map(item => [item.dataset.stackKey, item]));
    let template;
    let cursor = track.firstElementChild;
    for (const [key, stack] of stacks) {
      let item = existing.get(key);
      existing.delete(key);
      if (!item) {
        template ||= document.createElement('template');
        template.innerHTML = itemHTML(base, pocket, stack);
        item = /** @type {HTMLElement} */ (template.content.firstElementChild);
      } else {
        // Artwork belongs to the mounted art window; only live inventory metadata changes.
        const count = item.querySelector('.stack-count'), quantity = `×${stack.count}`;
        if (count && count.textContent !== quantity) count.textContent = quantity;
        const label = warehouseStackLabel(stack, pocket);
        if (item.getAttribute('aria-label') !== label) item.setAttribute('aria-label', label);
        item.dataset.name = stack.card.name;
        const name = item.querySelector('.collection-label'), displayName = displayCardName(stack.card);
        if (name && name.textContent !== displayName) name.textContent = displayName;
        const protectedStatus = item.querySelector('.warehouse-protected');
        if (protectedCard(base, stack.card)) {
          if (!protectedStatus) {
            const status = document.createElement('span');
            status.className = 'warehouse-protected'; status.textContent = uiText('收藏保护', 'Collection Protection');
            item.appendChild(status);
          }
        } else protectedStatus?.remove();
      }
      if (item !== cursor) track.insertBefore(item, cursor);
      cursor = item.nextElementSibling;
    }
    for (const item of existing.values()) item.remove();
    const pendingCount = (base.data.pocket || []).reduce((sum, stack) => sum + stack.count, 0);
    const pocketCount = root.querySelector('[data-warehouse-pocket-count]');
    if (pocketCount) pocketCount.textContent = uiText(`${pendingCount} 张`, String(pendingCount));
    if (!pocket) for (const [field, label] of [['type', uiText('全部类型', 'All Types')], ['rarity', uiText('全部品质', 'All Rarities')]]) {
      const select = /** @type {HTMLSelectElement} */ (root.querySelector(`[data-warehouse-filter="${field}"]`));
      if (!select) continue;
      const next = document.createElement('select');
      next.innerHTML = filterOptionsHTML(base, field, label);
      syncViewChildren(select, next);
      if (select.value !== state[field]) select.value = state[field];
    }
    update();
    refreshResources();
    if (focus || hadListFocus && (!focused.isConnected || /** @type {HTMLElement} */ (focused).closest('[hidden]'))) {
      /** @type {HTMLElement} */ (view.source(state.key) || track).focus({ preventScroll:true });
    }
    return true;
  };
  // 资源单击使用一张；其他卡单击打开对应操作台。
  const select = (key) => {
    if (!currentWarehouse()) return;
    const list = pocket ? base.data.pocket : base.data.stash;
    if (uniqueInventoryIndex(list, key, inventoryKeyOf) === -1) return;
    state.key = key; update(); sound.tick();
  };
  const open = (key, from) => {
    if (!currentWarehouse()) return;
    const list = pocket ? base.data.pocket : base.data.stash;
    const index = uniqueInventoryIndex(list, key, inventoryKeyOf);
    if (index === -1) return;
    const stack = list[index], name = stack.card.name;
    view.select(key, false); sound.tick();
    const visibleStacks = () => pocket ? base.data.pocket : base.data.stash.filter(stack => matches(stack.card));
    const browse = {
      getBrowseState:() => {
        const stacks = visibleStacks();
        return { items:stacks.map(stack => stack.card), index:stacks.findIndex(stack => inventoryKeyOf(stack) === key) };
      },
      onBrowse:(card, nextIndex) => {
        if (!currentWarehouse()) return;
        const next = visibleStacks()[nextIndex];
        if (next?.card === card) open(inventoryKeyOf(next), view.source(inventoryKeyOf(next)));
      },
    };
    if (!pocket && openCard) { openCard(index, { from, refreshInventory, notify, browse }); return; }
    const keys = base.data.keys || 0, cost = pocket ? base.pocketKeyCost(stack) : 0;
    const count = stack.count || 1;
    const missing = pocket && (keys < cost || base.stashRoom() < count);
    const footer = pocket ? `<div class="pocket-zoom-actions warehouse-restore-order" data-restore-state="${missing ? 'blocked' : 'ready'}"><header><b>${uiText('复原入库', 'Recover to Warehouse')}</b><span>${uiText(`待复原 ${stack.count} 张`, `${stack.count} ${stack.count === 1 ? 'card' : 'cards'} awaiting recovery`)}</span></header><dl class="warehouse-restore-costs"><div${keys < cost ? ' class="missing"' : ''}><dt>${uiText('消耗钥匙', 'Key Cost')}</dt><dd><b>${cost}</b>${uiText(' 把', '')} <small>${uiText(`持有 ${keys}`, `${keys} available`)}</small></dd></div><div${base.stashRoom() < count ? ' class="missing"' : ''}><dt>${uiText('占用格数', 'Slots Required')}</dt><dd><b>${count}</b>${uiText(' 格', '')} <small>${uiText(`空闲 ${base.stashRoom()}`, `${base.stashRoom()} free`)}</small></dd></div></dl><button class="mini-btn ok" ${missing ? 'disabled' : ''} data-act="restoreCard" data-stack-key="${escAttr(stackKeyOf(stack))}" data-count="${count}" data-name="${escAttr(name)}" data-i="${index}">${uiText(`复原 ${count} 张 · ${cost} 把钥匙`, `Recover ${count} ${count === 1 ? 'card' : 'cards'} · ${cost} ${cost === 1 ? 'key' : 'keys'}`)}</button>${missing ? `<p>${[keys < cost ? uiText(`还需 ${cost - keys} 把钥匙`, `Need ${cost - keys} more ${cost - keys === 1 ? 'key' : 'keys'}`) : '', base.stashRoom() < count ? uiText(`仓库空位不足，还需 ${count - base.stashRoom()} 格`, `Need ${count - base.stashRoom()} more warehouse ${count - base.stashRoom() === 1 ? 'slot' : 'slots'}`) : ''].filter(Boolean).join(' · ')}</p>` : ''}${noticeHTML()}</div>` : '';
    /** @type {import('../ui/ui.dom.types.js').CardZoomElement | null} */ let zoom = null;
    ui.showCardZoom(stack.card, { ...browse, presentation:'inventory', from, returnFocus:from, footer,
      canNavigate:() => currentWarehouse() && !!zoom && document.getElementById('cardZoom') === zoom &&
        !zoom.querySelector('[data-act="restoreCard"][aria-busy="true"]'),
      onReopen:() => {
        const currentList = pocket ? base.data.pocket : base.data.stash;
        if (!currentWarehouse() || uniqueInventoryIndex(currentList, key, inventoryKeyOf) === -1) return false;
        open(key, view.source(key));
        return true;
      },
    });
    zoom = /** @type {import('../ui/ui.dom.types.js').CardZoomElement} */ (document.getElementById('cardZoom'));
    captureInventoryZoomActions();
    zoom?._refreshCardZoomBrowse?.();
  };
  const materialScope = createHubOperationScope({ isCurrent:currentWarehouse,
    notice:notify, log:(message, tone) => ui.log(message, tone),
  });
  browser.addEventListener('click', async event => {
    const item = /** @type {Element} */ (event.target).closest('[data-browser-key]');
    if (!item || !browser.contains(item) || /** @type {HTMLElement} */ (item).hidden || !currentWarehouse()) return;
    const rows = pocket ? base.data.pocket : base.data.stash;
    const index = uniqueInventoryIndex(rows, /** @type {HTMLElement} */ (item).dataset.browserKey, inventoryKeyOf);
    if (index === -1) return;
    const stack = rows[index];
    if (!pocket && base.materialInfo?.(stack.card)) {
      if (materialScope.busy) return;
      select(/** @type {HTMLElement} */ (item).dataset.browserKey);
      if (uniqueInventoryIndex(rows, stack.card.name, row => row.card.name) === -1) {
        const message = uiText('库存引用不唯一，请刷新仓库', 'Refresh the warehouse to resolve duplicate card references.');
        notify(message, 'warn'); ui.log(message, 'warn'); return;
      }
      if ((stack.count || 1) <= 1) return open(/** @type {HTMLElement} */ (item).dataset.browserKey, item);
      return materialScope.run(() => runHubOperation({ scope:materialScope, throwCommandErrors:true,
        run:() => base.useStashMaterial(stack.card.name, false), isSuccess:result => result?.ok === true,
        isCurrent:currentWarehouse, notice:(message, tone) => {
          const releasePending = notify(message, tone);
          if (tone === 'warn') ui.log(message, 'warn');
          return releasePending;
        }, pending:uiText(`正在使用${stack.card.name}…`, `Using ${displayCardName(stack.card)}…`),
        success:result => uiText(`使用${stack.card.name} ×${result.qty} · ${result.label} +${result.total}`,
          `Used ${displayCardName(stack.card)} ×${result.qty} · ${translateGameText(result.label)} +${result.total}`),
        failure:result => result?.msg || uiText('材料未使用，请重试。', 'Could not use the supplies. Try again.'),
        onSuccess:result => { sound.ding?.(); ui.log(result.msg, 'loot'); },
        refresh:() => { if (!refreshInventory()) refresh(); },
      }), { controls:[item] });
    }
    open(/** @type {HTMLElement} */ (item).dataset.browserKey, item);
  });
  browser.querySelector('.card-browser-track').addEventListener('scroll', event => { if (currentWarehouse()) state.scrollTop = /** @type {HTMLElement} */ (event.target).scrollTop; }, { passive:true });
  let artRefreshFrame = 0;
  browser.addEventListener('load', () => {
    if (!currentWarehouse() || artRefreshFrame) return;
    artRefreshFrame = requestAnimationFrame(() => {
      artRefreshFrame = 0;
      // Image completion changes neither inventory nor filters. Only the track
      // dimensions can need another column calculation; do not walk every stack.
      if (currentWarehouse()) syncWarehouseColumns(browser.querySelector('.card-browser-track'));
    });
  }, true);
  bindCardNavigation(browser.querySelector('.card-browser-track'), '[data-browser-key]', { activate: false });
  ui.act('warehouseGroup', data => { if (!currentWarehouse()) return; if (!['', 'battle', 'supplies', 'growth'].includes(data.group)) return; state.group = data.group; if (data.group !== 'growth') state.character = ''; update(true); sound.tick(); });
  ui.act('warehouseReset', () => {
    if (!currentWarehouse()) return;
    const character = state.character;
    const hadResetFocus = document.activeElement === root.querySelector('.warehouse-reset');
    clearWarehouseFilters();
    if (character) { state.character = character; state.group = 'growth'; }
    for (const input of root.querySelectorAll('[data-warehouse-filter]')) /** @type {HTMLInputElement | HTMLSelectElement} */ (input).value = '';
    update(true);
    if (hadResetFocus) /** @type {HTMLInputElement} */ (root.querySelector('[data-warehouse-filter="query"]'))?.focus({ preventScroll:true });
  });
  return refreshInventory;
}
