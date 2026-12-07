import { translateGameText, uiText } from './game-language.js';
import englishAchievements from '../../data/locale/en/achievements.json';
import { displayCardName } from '../cards/card-language.js';
// Presentation only: achievement predicates and reward claims stay in Meta/Base.
import { achievementMedalHTML } from './achievement-medals.js';
import { createAchievementMotion } from './achievement-motion.js';
import { linkedBackHTML } from './home-linked-interactions.js';
import { collectionHeaderHTML, collectionToolbarHTML } from './collection-chrome.js';
import { transitionRegion, cancelRegionTransition } from './region-transition.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const CATEGORIES = [
  { id: 'all', name: '全部奖章', english: 'All Medals', color: '#a2aaa8' },
  { id: 'journey', name: '远征奖章', english: 'Expedition Medals', color: '#b2a66d', ids: ['firstExtract', 'extract3', 'rich30'] },
  { id: 'battle', name: '战斗奖章', english: 'Combat Medals', color: '#c18e75', ids: ['kill10', 'firstBoss', 'allBoss', 'unlimitedEnergy', 'weaponMaster', 'excuseMe'] },
  { id: 'growth', name: '成长奖章', english: 'Progression Medals', color: '#94b1ae', ids: ['bagMax', 'safeMax', 'class3', 'petHatch1', 'petHatch3', 'petMax', 'petAll'] },
  { id: 'collection', name: '典藏奖章', english: 'Collection Medals', color: '#b5a0b6', ids: ['stash20', 'collectGold', 'collectLegend', 'collect5', 'runeFan', 'beautifulVase'] },
  { id: 'research', name: '研究奖章', english: 'Research Medals', color: '#a4b7cd', ids: ['savior', 'labScore1', 'labScore2', 'labScore3'] },
];

const ENGLISH_BACK_NAMES = {
  classic: 'Backpack Canvas', wolf: 'Hunter’s Parchment', coin: 'Merchant’s Brocade',
  vault: 'Storehouse Woodgrain', boss: 'Godslayer Obsidian', altar: 'Core Star Trail', pet: 'Faithful Pawprint',
};

export const displayCardBackName = back => uiText(back.name, ENGLISH_BACK_NAMES[back.id] || translateGameText(back.name));
const achievementTranslation = id => Object.hasOwn(englishAchievements, id) ? englishAchievements[id] : undefined;
export const displayAchievementName = entry => uiText(entry.name, achievementTranslation(entry.id)?.name ?? entry.name);
export const displayAchievementDescription = entry => uiText(entry.desc, achievementTranslation(entry.id)?.desc ?? entry.desc);

const categoryName = category => uiText(category.name, category.english);
const medalCount = count => uiText(`${count} 枚奖章`, `${count} ${count === 1 ? 'medal' : 'medals'}`);

export function achievementGalleryHTML({ achievements, base, slot, isUnlocked, backs, cards, progressFor = () => '', inBase = false }) {
  const entries = achievements.map((achievement, index) => ({
    ...achievement, number: String(index + 1).padStart(2, '0'),
    category: CATEGORIES.find(category => category.ids?.includes(achievement.id)) || CATEGORIES[1],
    unlocked: !!base && isUnlocked(achievement, base),
    claimed: !!base?.achClaimed?.[achievement.id],
  }));
  const done = entries.filter(entry => entry.unlocked).length;
  const pending = entries.filter(entry => entry.unlocked && !entry.claimed).length;
  const claimed = entries.filter(entry => entry.claimed).length;
  const percentage = entries.length ? Math.round(done / entries.length * 100) : 0;
  const cardNames = new Map(cards.map(card => [card.id, card.name ? displayCardName(card) : '']));
  const backNames = new Map(backs.map(back => [back.id, displayCardBackName(back)]));
  const tiles = entries.map(entry => {
    const name = displayAchievementName(entry);
    const description = displayAchievementDescription(entry);
    const search = uiText(`${entry.name} ${entry.desc}`, `${name} ${description} ${entry.name} ${entry.desc}`);
    const rewards = [
      entry.reward?.wood ? `${uiText('木材', 'Wood')} ×${entry.reward.wood}` : '',
      entry.reward?.rations ? `${uiText('口粮', 'Rations')} ×${entry.reward.rations}` : '',
      entry.reward?.keys ? `${uiText('钥匙', 'Keys')} ×${entry.reward.keys}` : '',
      entry.reward?.card ? cardNames.get(entry.reward.card) || uiText('稀有卡牌', 'Rare Card') : '',
      entry.back ? `${uiText('卡背', 'Card Back')} · ${backNames.get(entry.back) || entry.back}` : '',
    ].filter(Boolean).join(' / ') || uiText('远征纪念', 'Expedition Keepsake');
    const state = entry.claimed ? 'claimed' : entry.unlocked ? 'unlocked' : 'locked';
    const label = entry.claimed ? uiText('已领取', 'Claimed') : entry.unlocked ? uiText('已获得 · 待领取', 'Unlocked · Unclaimed') : uiText('未获得', 'Locked');
    return `<button type="button" class="ag-medal ag-${state}" aria-pressed="false" data-gallery-item data-medal-id="${esc(entry.id)}" data-number="${entry.number}" data-rewards="${esc(rewards)}" data-progress="${esc(progressFor(entry.id))}" data-category="${entry.category.id}" data-unlocked="${entry.unlocked}" data-search="${esc(search)}" aria-label="${esc(uiText(`${name}，${label}，查看详情`, `${name}, ${label}, view details`))}">
      <span class="ag-emblem">${achievementMedalHTML(entry.id)}</span>
      <span class="ag-medal-copy"><span class="ag-item-heading"><strong>${esc(name)}</strong><span class="ag-state"><i>${entry.unlocked ? '✓' : '◇'}</i>${label}</span></span>
      <span class="ag-description">${esc(description)}</span>
      <span class="ag-item-footer">${categoryName(entry.category)}</span></span>
    </button>`;
  }).join('');
  const categories = `<nav class="ag-categories" aria-label="${uiText('奖章分类', 'Medal Categories')}">${CATEGORIES.map(category => `<button type="button" data-gallery-category="${category.id}" aria-pressed="${category.id === 'all'}">${categoryName(category)}<small>${category.id === 'all' ? entries.length : entries.filter(entry => entry.category.id === category.id).length}</small></button>`).join('')}</nav>`;
  const summary = `<div class="ag-summary"><span class="ag-total">${uiText('已获得', 'Unlocked')} <strong>${done}</strong><span>/ ${entries.length}</span></span><div class="ag-progress" role="progressbar" aria-label="${uiText('成就收集进度', 'Achievement Progress')}" aria-valuemin="0" aria-valuemax="${entries.length}" aria-valuenow="${done}"><span style="width:${percentage}%"></span><i class="ag-cabinet-glint" aria-hidden="true"></i></div><span class="ag-archive">${slot ? uiText(`档案 ${String(slot).padStart(2, '0')}`, `Slot ${String(slot).padStart(2, '0')}`) : uiText('尚无远征档案', 'No Expedition Save')}</span></div>`;
  const filters = `<nav class="ag-filters" aria-label="${uiText('获得状态', 'Unlock Status')}"><button type="button" data-gallery-filter="all" aria-pressed="true">${uiText('全部', 'All')}</button><button type="button" data-gallery-filter="unlocked" aria-pressed="false">${uiText('已获得', 'Unlocked')}</button><button type="button" data-gallery-filter="locked" aria-pressed="false">${uiText('未获得', 'Locked')}</button><button type="button" data-gallery-filter="pending" aria-pressed="false">${uiText('待领取', 'Unclaimed')} <b>${pending}</b></button><button type="button" data-gallery-filter="claimed" aria-pressed="false">${uiText('已领取', 'Claimed')} <b>${claimed}</b></button></nav>`;
  const actions = `<details class="ag-display-menu"><summary>${uiText('展柜灯光', 'Display Lighting')}</summary><div class="ag-display-options"><button type="button" data-gallery-ambient aria-pressed="true">${uiText('微光 · 开', 'Ambient Light On')}</button><button type="button" data-gallery-polish>${uiText('擦亮展柜', 'Polish Display')}</button></div></details>`;
  return `<section class="achievement-gallery" aria-label="${uiText('成就陈列室', 'Achievement Gallery')}" data-base-gallery="${inBase}">
    ${collectionHeaderHTML({title:uiText('成就陈列室', 'Achievement Gallery'),back:linkedBackHTML('achBack',inBase ? uiText('返回收藏室', 'Back to Collection') : uiText('返回', 'Back'),'ag-back'),navigation:categories,summary,actions,className:'ag-header'})}
    <div class="ag-body">
      <main class="ag-content">
        <div class="ag-tools">${collectionToolbarHTML({search:`<label class="ag-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="${uiText('搜索成就', 'Search Achievements')}" placeholder="${uiText('搜索奖章或获得条件', 'Search medals or unlock conditions')}" autocomplete="off"/></label>`,filters,results:`<span class="ag-result-count" aria-live="polite">${medalCount(entries.length)}</span><nav class="ag-view" aria-label="${uiText('陈列方式', 'Display Mode')}"><button type="button" data-gallery-view="list" aria-pressed="true">${uiText('列表', 'List')}</button><button type="button" data-gallery-view="grid" aria-pressed="false">${uiText('网格', 'Grid')}</button></nav>`,className:'ag-list-heading',label:uiText('成就搜索与筛选', 'Achievement Search and Filters')})}</div>
        <div class="ag-scroll"><div class="ag-grid" data-view="list">${tiles}</div><div class="ag-empty" hidden><h3>${uiText('暂无符合条件的奖章', 'No Matching Medals')}</h3><p class="ag-empty-copy">${uiText('试试其他分类或搜索词。', 'Try another category or search term.')}</p><button type="button" data-gallery-reset>${uiText('查看全部奖章', 'View All Medals')}</button></div></div>
      </main>
      <aside class="ag-inspector" aria-label="${uiText('奖章浏览详情', 'Medal Inspector')}"><div class="ag-detail-empty"><span aria-hidden="true">◇</span><h3>${uiText('选择一枚奖章', 'Choose a Medal')}</h3><p>${uiText('查看获得方式与奖励，可连续切换比较。', 'Read the unlock condition and reward. Switch between medals to compare them.')}</p></div><section class="ag-detail" hidden role="region" aria-label="${uiText('奖章详情', 'Medal Details')}"><div class="ag-detail-toolbar"><button type="button" data-gallery-prev aria-label="${uiText('上一枚奖章', 'Previous Medal')}">←</button><button type="button" data-gallery-next aria-label="${uiText('下一枚奖章', 'Next Medal')}">→</button><button type="button" class="ag-detail-close" data-gallery-dismiss data-cancel="true" aria-label="${uiText('收起奖章详情', 'Hide Medal Details')}">${uiText('收起详情', 'Hide Details')}</button></div><div class="ag-detail-content"></div></section></aside>
    </div>
  </section>`;
}
// Detail content is built only for the selected medal, not for every tile at entry.
function achievementDetailHTML(tile) {
  const claimed = tile.classList.contains('ag-claimed');
  const unlocked = tile.dataset.unlocked === 'true';
  const category = CATEGORIES.find(item => item.id === tile.dataset.category) || CATEGORIES[1];
  const label = claimed ? uiText('已领取', 'Claimed') : unlocked ? uiText('已获得 · 待领取', 'Unlocked · Unclaimed') : uiText('未获得', 'Locked');
  const inBase = tile.closest('[data-base-gallery="true"]');
  return `<span class="ag-detail-art">${achievementMedalHTML(tile.dataset.medalId, 'detail')}</span><span class="ag-detail-copy"><span class="ag-detail-category">${categoryName(category)} / NO. ${esc(tile.dataset.number)}</span><h3>${esc(/** @type {HTMLElement} */ (tile.querySelector('.ag-item-heading strong')).textContent)}</h3><span class="ag-state"><i>${unlocked ? '✓' : '◇'}</i>${label}</span><p class="ag-detail-condition"><b>${uiText('获得方式', 'Unlock Condition')}</b><span>${esc(/** @type {HTMLElement} */ (tile.querySelector('.ag-description')).textContent)}</span></p>${tile.dataset.progress ? `<p class="ag-detail-condition"><b>${uiText('当前进度', 'Progress')}</b><span>${esc(tile.dataset.progress)}</span></p>` : ''}<p class="ag-detail-reward"><b>${uiText('达成奖励', 'Reward')}</b><span>${esc(tile.dataset.rewards)}</span></p>${inBase && unlocked && !claimed ? `<button type="button" class="mini-btn ok" data-act="achievementReward" data-id="${esc(tile.dataset.medalId)}">${uiText('前往领取奖励', 'Claim Reward')}</button>` : `<p class="ag-detail-note">${claimed ? uiText('奖励已记入该档位的基地档案。', 'This reward is saved in the base record for this slot.') : unlocked ? uiText('请进入该档位的基地领取奖励。', 'Enter the base in this slot to claim your reward.') : uiText('完成以上条件后，即可解锁这枚奖章。', 'Complete the condition above to unlock this medal.')}</p>`}</span>`;
}
export function bindAchievementGallery(root, { deferEntry = false } = {}) {
  if (!root) return { closeDetail: () => false, openMedal: id => { void id; } };
  const input = /** @type {HTMLInputElement} */ (root.querySelector('input'));
  const tiles = [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-gallery-item]'))];
  const filters = [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-gallery-filter]'))];
  const categories = [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-gallery-category]'))];
  const detail = /** @type {HTMLElement} */ (root.querySelector('.ag-detail'));
  const detailEmpty = /** @type {HTMLElement} */ (root.querySelector('.ag-detail-empty'));
  const detailContent = /** @type {HTMLElement} */ (root.querySelector('.ag-detail-content'));
  const empty = /** @type {HTMLElement} */ (root.querySelector('.ag-empty'));
  const emptyCopy = root.querySelector('.ag-empty-copy');
  const resultCount = root.querySelector('.ag-result-count');
  const motion = createAchievementMotion(root);
  let cancelEntryWait = () => {};
  let selected = 'all', category = 'all', openedTile = null;
  let polishAnimation = null;
  const visibleTiles = () => tiles.filter(tile => !tile.hidden);
  const syncDetailNavigation = () => {
    const visible = visibleTiles(), index = visible.indexOf(openedTile);
    const prev = /** @type {HTMLButtonElement} */ (root.querySelector('[data-gallery-prev]'));
    const next = /** @type {HTMLButtonElement} */ (root.querySelector('[data-gallery-next]'));
    const last = index < 0 || index >= visible.length - 1;
    if (prev.disabled !== (index <= 0)) prev.disabled = index <= 0;
    if (next.disabled !== last) next.disabled = last;
  };
  const closeDetail = ({restoreFocus = true} = {}) => {
    if (detail.hidden) return false;
    cancelRegionTransition(detailContent);
    motion.closeDetail(() => { detail.hidden = true; detailEmpty.hidden = false; });
    openedTile?.setAttribute('aria-pressed', 'false');
    if (restoreFocus && openedTile?.isConnected && !openedTile.hidden) openedTile.focus({preventScroll:true});
    return true;
  };
  const selectDetail = button => {
    cancelEntryWait();
    const changed = detailContent.dataset.medalId !== button.dataset.medalId;
    const initial = detail.hidden;
    cancelRegionTransition(detailContent);
    if (openedTile !== button && openedTile?.getAttribute('aria-pressed') === 'true') openedTile.setAttribute('aria-pressed', 'false');
    openedTile = button;
    detail.hidden = false; detailEmpty.hidden = true;
    if (button.getAttribute('aria-pressed') !== 'true') button.setAttribute('aria-pressed', 'true');
    if (changed) {
      const html = achievementDetailHTML(button);
      const commit = () => { detailContent.innerHTML = html; detailContent.dataset.medalId = button.dataset.medalId; };
      if (initial) commit();
      else void transitionRegion(detailContent, commit, {direction:0,isCurrent:() => root.isConnected && !detail.hidden && openedTile === button});
    }
    motion.openDetail(button);
    syncDetailNavigation();
  };
  const refresh = (reason = 'search') => {
    cancelEntryWait();
    const anchor = motion.captureAnchor();
    const query = input.value.trim().toLocaleLowerCase();
    let visible = 0;
    for (const tile of tiles) {
      const matchesState = selected === 'all' || selected === 'pending' && tile.classList.contains('ag-unlocked') || selected === 'claimed' && tile.classList.contains('ag-claimed') || selected === 'unlocked' && tile.dataset.unlocked === 'true' || selected === 'locked' && tile.dataset.unlocked !== 'true';
      const hidden = !matchesState || (category !== 'all' && tile.dataset.category !== category) || !tile.dataset.search.toLocaleLowerCase().includes(query);
      if (tile.hidden !== hidden) tile.hidden = hidden;
      if (!hidden) visible++;
    }
    if (reason !== 'search') {
      for (const button of [...filters, ...categories]) {
        const pressed = String(button.dataset.galleryFilter === selected || button.dataset.galleryCategory === category);
        if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      }
    }
    if (empty.hidden !== (visible > 0)) empty.hidden = visible > 0;
    const emptyState = selected === 'unlocked' && !query ? 'earned' : 'filtered';
    if (empty.dataset.emptyState !== emptyState) empty.dataset.emptyState = emptyState;
    const message = emptyState === 'earned'
      ? uiText('尚未获得奖章。', 'No medals unlocked yet.') : selected === 'pending' ? uiText('当前范围没有待领取奖励。', 'No unclaimed rewards match the current filters.') : selected === 'claimed' ? uiText('当前范围没有已领取的奖章。', 'No claimed medals match the current filters.') : uiText('试试其他分类、名称或获得条件。', 'Try another category, title or unlock condition.');
    if (emptyCopy.textContent !== message) emptyCopy.textContent = message;
    const count = medalCount(visible);
    if (resultCount.textContent !== count) resultCount.textContent = count;
    if (reason === 'category' || reason === 'reset') /** @type {HTMLElement} */ (root.querySelector('.ag-scroll')).scrollTop = 0;
    else motion.restoreAnchor(anchor);
    if (openedTile?.hidden) closeDetail({restoreFocus:false});
    syncDetailNavigation();
    motion.revealList(reason);
  };
  input.addEventListener('input', () => refresh('search'));
  detail.addEventListener('keydown', event => {
    // The shared overlay capture route uses the visible cancel button. Standalone
    // galleries retain the same top-detail Escape behavior without that host.
    if (event.key === 'Escape') {
      if (event.isComposing || event.keyCode === 229) return;
      if (!detail.hidden) {
        event.preventDefault(); event.stopPropagation();
        if (!event.repeat) closeDetail();
      }
      return;
    }
  });
  root.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-gallery-dismiss]')) { closeDetail(); return; }
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-gallery-ambient')) {
      const off = root.classList.toggle('ag-ambient-off');
      button.setAttribute('aria-pressed', String(!off));
      button.textContent = off ? uiText('微光 · 关', 'Ambient Light Off') : uiText('微光 · 开', 'Ambient Light On');
      return;
    }
    if (button.hasAttribute('data-gallery-polish')) {
      if (document.body.classList.contains('reduce-motion') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const glint = /** @type {HTMLElement} */ (root.querySelector('.ag-cabinet-glint'));
      polishAnimation?.cancel();
      polishAnimation = glint?.animate?.([
        { opacity: 0, transform: 'translateX(-110%)' },
        { opacity: 1, transform: 'translateX(0)', offset: .45 },
        { opacity: 0, transform: 'translateX(110%)' },
      ], { duration: 1100, easing: 'ease-in-out' });
      return;
    }
    if (button.dataset.galleryFilter && selected !== button.dataset.galleryFilter) {
      selected = button.dataset.galleryFilter;
      refresh('filter');
    }
    if (button.dataset.galleryCategory && category !== button.dataset.galleryCategory) {
      category = button.dataset.galleryCategory;
      refresh('category');
    }
    if (button.dataset.galleryView) {
      const grid = /** @type {HTMLElement} */ (root.querySelector('.ag-grid'));
      if (grid.dataset.view === button.dataset.galleryView) return;
      const anchor = motion.captureAnchor();
      grid.dataset.view = button.dataset.galleryView;
      /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-gallery-view]')).forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      motion.restoreAnchor(anchor);
      motion.revealList('layout');
    }
    if (button.hasAttribute('data-gallery-reset')) { selected = 'all'; category = 'all'; input.value = ''; refresh('reset'); input.focus(); }
    if (button.hasAttribute('data-gallery-prev') || button.hasAttribute('data-gallery-next')) {
      const visible = visibleTiles(), index = visible.indexOf(openedTile);
      const next = visible[index + (button.hasAttribute('data-gallery-prev') ? -1 : 1)];
      if (next) { selectDetail(next); next.scrollIntoView?.({block:'nearest'}); }
    }
    if (button.hasAttribute('data-gallery-item')) selectDetail(button);
  });
  if (!deferEntry) motion.enterGallery();
  else {
    // The caller installs its cut in this same turn. Watch its removal so both
    // cold and warm entry keep medal animations until the page is uncovered.
    const overlay = root.closest('#overlay');
    let entryCancelled = false;
    root.dataset.galleryEntry = 'waiting';
    const observer = new MutationObserver(enterWhenVisible);
    cancelEntryWait = () => { entryCancelled = true; observer.disconnect(); delete root.dataset.galleryEntry; };
    function enterWhenVisible() {
      if (entryCancelled) return;
      if (!root.isConnected || overlay?.hidden || overlay?.classList.contains('closing') || overlay?.hasAttribute('data-ui-closing')) {
        cancelEntryWait(); return;
      }
      if (document.querySelector('.page-loading') || overlay?.querySelector('.camp-entry-cut')) return;
      cancelEntryWait();
      motion.enterGallery();
    }
    observer.observe(document.body, { childList:true });
    if (overlay) {
      observer.observe(overlay, { childList:true, subtree:true, attributes:true, attributeFilter:['hidden','class','data-ui-closing'] });
      if (overlay.parentElement) observer.observe(overlay.parentElement, { childList:true });
    }
    queueMicrotask(enterWhenVisible);
  }
  return { closeDetail, openMedal(id) {
    const tile = tiles.find(item => item.dataset.medalId === id);
    if (!tile || tile.hidden) return;
    selectDetail(tile);
    tile.scrollIntoView?.({ block: 'nearest' });
  } };
}
