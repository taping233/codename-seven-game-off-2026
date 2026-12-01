import { mountCollectionView, collectionItemHTML, collectionWorkspaceHTML } from '../ui/collection-view.js';
import { animateBaseRefresh } from './base-motion-v4.js';
import { esc, escAttr } from '../core/shared.js';
import { cardBrowserHTML } from '../ui/card-browser.js';
import { bindCardNavigation } from './hub.presentation.js';

const browse = {slot:null,query:'',type:'',selectedId:''};
const mountedViews = new WeakMap();
let rendered;
function ownedReader(base,cards) {
  let catalog,stash;
  const rows = new Map();
  return id => {
    if (rows.has(id)) return rows.get(id);
    const records = base.data.collection || {};
    if (!Object.hasOwn(records,id)) return null;
    const record = records[id];if (!record) return null;
    catalog ||= new Map(cards.all().map(card => [card.id,card]));
    let card = catalog.get(id);
    if (!card) {
      stash ||= new Map((base.data.stash || []).map(stack => [stack.card.id,stack.card]));
      card = stash.get(id);
    }
    const row = {id,card,name:card?.name || record.name || id};rows.set(id,row);return row;
  };
}
const synchronize = base => { if (browse.slot !== base.slot) Object.assign(browse,{slot:base.slot,query:'',type:'',selectedId:''}); };
const detailHTML = (row, cards) => row ? `<div class="collection-v12-display">${row.card ? cards.cardHTML(row.card, 'sm') : '<span class="collection-legacy">暂无卡面</span>'}</div><div class="collection-v12-info"><h3>${esc(row.name)}</h3>${row.card ? `<dl><div><dt>类型</dt><dd>${esc(row.card.type || '卡牌')}</dd></div><div><dt>稀有度</dt><dd>${esc((cards.rarityOf?.(row.card) ?? row.card.rarity) || '—')}</dd></div></dl><button type="button" class="mini-btn base-command" data-act="collectionV12Zoom" data-id="${escAttr(row.id)}">查看详情 →</button>` : '<p>收藏记录已保留。</p>'}</div>` : '';

export function collectionCardsHTML(base, cards) {
  synchronize(base);
  const read = ownedReader(base,cards);
  const owned = Object.keys(base.data.collection || {}).map(read).filter(Boolean);
  rendered = {base,cards,rows:new Map(owned.map(row => [row.id,row]))};
  const types = [...new Set(owned.map(row => row.card?.type).filter(Boolean))];
  const selected = owned.find(row => row.id === browse.selectedId) || owned[0];
  browse.selectedId = selected?.id || '';
  return collectionWorkspaceHTML('owned',{className:'collection-cards-v4 collection-v12',attrs:{'data-empty':!owned.length},
    tools:`<div class="collection-browse-tools collection-toolbar"${owned.length ? '' : ' hidden'}><input data-collection-query aria-label="搜索收藏卡牌" placeholder="搜索收藏卡牌" value="${escAttr(browse.query)}"><select data-collection-type aria-label="按卡牌类型筛选"><option value="">全部类型</option>${types.map(value => `<option value="${escAttr(value)}"${value === browse.type ? ' selected' : ''}>${esc(value)}</option>`).join('')}</select><span data-collection-count>已收藏 ${owned.length} 张</span></div>`,
    detail:`<section class="collection-v12-stage collection-detail" aria-live="polite">${detailHTML(selected,cards)}</section>`,
    list:cardBrowserHTML('collection-owned','已收藏卡牌',owned.map(row => collectionItemHTML(row.id,row.name,{
      className:'collection-card',artClass:'collection-card-art',selected:row.id === browse.selectedId,ariaLabel:`选择${row.name}`,
      attrs:{'data-search':row.name,'data-type':row.card?.type || '', 'data-view-key':`collection-card/${row.id}`},
    })).join(''),{rows:1}),
    empty:owned.length
      ? '<div class="collection-empty" hidden><h3>没有匹配的收藏卡牌</h3><button class="mini-btn base-command" data-act="collectionReset">重置筛选</button></div>'
      : `<div class="collection-empty exhibition-empty"><div class="exhibition-case" aria-hidden="true">${cards.cardBackHTML?.('classic') || ''}</div><div class="exhibition-caption"><h3>尚未收藏卡牌</h3><p>可在后勤仓库收藏卡牌。</p></div></div>`,
  });
}

export function bindCollectionCards({ root, base, cards, ui }) {
  const content = root.querySelector('.collection-cards-v4');
  if (!content) return;
  const browser = content.querySelector('[data-card-browser]'), slotId = base.slot;
  const mounted = mountedViews.get(content);
  const reuse = mounted?.base === base && mounted.cards === cards && mounted.slotId === slotId;
  let initial = rendered?.base === base && rendered.cards === cards ? rendered.rows : null;
  let needle = '';
  const view = reuse ? mounted.view : mountCollectionView({root:content,browser,state:browse,selection:'selectedId',
    current:() => content.isConnected && root.contains(content) && base.slot === slotId,
    beforeRefresh:() => {
      needle = browse.query.trim().toLowerCase();
      return initial ? id => initial.get(id) : ownedReader(base,cards);
    },
    resolve:(id,operation) => (operation || ownedReader(base,cards))(id),keyOf:row => row.id,
    matches:button => (!browse.type || button.dataset.type === browse.type) &&
      (!needle || button.dataset.search.toLowerCase().includes(needle)),
    detail:{selector:'.collection-v12-stage',html:row => detailHTML(row,cards),
      enterGroups:['.collection-v12-display','.collection-v12-info']},motion:animateBaseRefresh,
    results:({items,visible}) => {
      const count = content.querySelector('[data-collection-count]');
      const text = needle || browse.type
        ? `匹配 ${visible.length} 张 · 已收藏 ${items.length} 张` : `已收藏 ${items.length} 张`;
      if (count.textContent !== text) count.textContent = text;
      const empty = content.querySelector('.collection-empty');
      const hasResults = visible.length > 0;
      if (empty.hidden !== hasResults) empty.hidden = hasResults;
      const isEmpty = String(!hasResults);
      if (content.dataset.empty !== isEmpty) content.dataset.empty = isEmpty;
    },
    prepareArt:(items,operation) => {
      const read = operation || (initial ? id => initial.get(id) : ownedReader(base,cards));
      return item => {const row = read(item.dataset.browserKey);return row?.card ? cards.cardHTML(row.card,'sm') : '<span class="collection-legacy">暂无卡面</span>';};
    },
    onPage:() => animateBaseRefresh(browser.querySelector('.card-browser-track')),
    controls:[['[data-collection-query]','query'],['[data-collection-type]','type']],
  });
  initial = null;rendered = null;
  if (reuse) view.refresh();
  else mountedViews.set(content,{base,cards,slotId,view});
  ui.act('collectionV12Zoom',data => {
    if (!view.current()) return;
    const card = ownedReader(base,cards)(data.id)?.card;
    if (!card) return;
    ui.showCardZoom(card,{presentation:'inventory',from:content.querySelector('[data-act="collectionV12Zoom"]')});
  });
  ui.act('collectionReset',view.reset);
  bindCardNavigation(browser.querySelector('.card-browser-track'),'[data-browser-key]',{activate:false});
}
