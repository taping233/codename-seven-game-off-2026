import { uiText, translateGameText, gameLanguage } from '../ui/game-language.js';
/* 照相馆（卡牌收藏页）：筛选/窗口挂载网格/选片台/放大查看（拆分自原四合一 game.cardslib.js）。
 * 制作坊兼容入口 → game.cardslib.designer.js（工厂注入）；
 * 共享件（Sfx/cardHTML/navigation/写入口开关）→ game.cardslib.common.js；
 * 开发模式性能探针 → game.cardslib.photo-fps.js；缩略图预解码 → game.cardslib.art-warm.js；
 * 照片陈列道具（缩略图档位/稳定落影/藏品编号）→ game.cardslib.photo-props.js。
 * ESM 垫片：window.SDT 命名空间的模块内引用（由 main.js 的加载顺序保证已存在） */
const SDT = window.SDT;
const UI = window.SDT.UI;
import { createCollectionModel } from '../ui/collection-view.js';
import { linkedBackHTML } from '../ui/home-linked-interactions.js';
import { collectionHeaderHTML, collectionToolbarHTML } from '../ui/collection-chrome.js';
import { syncViewChildren } from '../ui/view-children-sync.js';

// DEV 诊断钩子（照相馆性能专项 09-29，与 ?photoFps 同款 DEV 门，生产构建零开销）：
// ?libPerfDiag=nofilter|noshadow|nooverlay|noimg|alllayer 注入对应覆盖样式，
// 供 perf-ledger-capture --base-url "...?libPerfDiag=X" 做同口径滚动栅格化分层 A/B。
if (import.meta.env.DEV) {
  const LIB_PERF_DIAG_CSS = {
    nofilter: '#libGrid .studio-photo-art img{filter:none!important;}',
    noshadow: '#libGrid .studio-photo-paper{box-shadow:none!important;}#libGrid .studio-photo-art{box-shadow:none!important;}',
    nooverlay: '#libGrid .studio-photo-art::before,#libGrid .studio-photo-art::after,#libGrid .studio-photo-paper::before,#libGrid .studio-photo-paper::after{display:none!important;}',
    noimg: '#libGrid .studio-photo-art img{display:none!important;}',
    alllayer: '#libGrid .lib-item{will-change:transform;}',
  };
  const diag = new URLSearchParams(location.search).get('libPerfDiag');
  const diagCss = diag && LIB_PERF_DIAG_CSS[diag];
  if (diagCss) {
    const style = document.createElement('style');
    style.dataset.libPerfDiag = diag;
    style.textContent = diagCss;
    document.head.appendChild(style);
  }
}

import { esc, escAttr } from '../core/shared.js';
import { createCardDescriptionRenderer, highlightSearchText } from '../cards/card-description-links.js';
import { displayCardName, localizedCardDescription } from '../cards/card-language.js';
import { termKeyFor } from '../ui/term-tips.js';
import { DRAW_EXPLANATION, hasDrawExplanation } from '../cards/card-draw-explanation.js';
import { createCardRenderContext } from '../cards/card-render-context.js';
import { cardRarityCategories } from '../cards/card-rarity.js';
import { game } from '../run/game.session.js';
import { characterName } from '../core/characters.js';
import { planarEnemyPortrait } from '../core/enemy-portrait-presentation.js';
import mapData from '../../data/map.json';
import { PHOTO_NOTE_PLACEHOLDER, photoNoteEditorValue, photoNoteFor, photoNotePending, savePhotoNoteResult } from '../cards/card-photo-notes.js';
import { createPhotoCatalogCache } from './photo-studio-catalog-cache.js';
import { Sfx, cardPageOpen, setCardPageOpen, configureCardPageClosers, cancelPendingCardPageEntry } from './game.cardslib.common.js';
import {
  photoFpsEnabled, configurePhotoFps, stopPhotoFpsProbe, samplePhotoFps,
  clearPhotoFpsSettledTimer, scheduleSettledPhotoFps,
} from './game.cardslib.photo-fps.js';
import { warmLibArt, resetLibArtWarmup } from './game.cardslib.art-warm.js';
import { LIB_ART, photoFocus, photoNo } from './game.cardslib.photo-props.js';
import { createCardDesigner } from './game.cardslib.designer.js';
import { bindPhotoStudioControls, refreshPhotoStudioControls, closePhotoStudioControls } from './photo-studio-controls.js';
import { bindPhotoStudioTabMarker, updatePhotoStudioTabMarker } from './photo-studio-tabs.js';
import { createPhotoStudioBrowseHistory, createPhotoStudioMotion } from './photo-studio-navigation.js';
import '../../css/photo-studio-mounts.css';
import '../../css/photo-studio-unified.css';
import '../../css/photo-studio-exhibition.css';

const STUDIO_SHUTTER_ICON = '<svg class="studio-shutter" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m7.5 4.2 5 8.6m8-3.4h-10m6 10.4-5-8.6m-8 3.4h10"/></svg>';

const RARITIES = SDT.Cards.RARITIES;
const compareChinese = new Intl.Collator('zh').compare;
const compareEnglish = new Intl.Collator('en').compare;
const compareCardNames = (a, b) => gameLanguage() === 'en'
  ? compareEnglish(displayCardName(a), displayCardName(b))
  : compareChinese(String(a.name), String(b.name));
const TYPES = SDT.Cards.TYPES;
const DMG_TYPES = SDT.Cards.DMG_TYPES;
let cardPagePrevState = null;  // 打开库/制作坊前的游戏状态（从标题界面打开时关回 'title'）
let libDescriptionRenderer = createCardDescriptionRenderer();
let libCatalog = [];           // 此次照相馆数据刷新使用的浅数组快照
let libCards = [];             // 库页面缓存（悬停预览用）
const libFilterFields = { cardSearch:'q', libRar:'rar', libCls:'cls', libSort:'sort' };
let libFilter = { tab: '全部', rar: '全部', cls: '全部', q: '', sort: 'rarity' };
let libSelectedId = null;     // 照相馆选片台当前陈列卡
let libRenderContext = null;
const libBrowseHistory = createPhotoStudioBrowseHistory();
const libMotion = createPhotoStudioMotion();
let libRenderedFilter = null;
let libSearchComposing = false;
let libPageSession = null;

function isCurrentLibPage(session = libPageSession) {
  const current = !!session && libPageSession === session && session.root.isConnected &&
    document.querySelector('.card-library-page') === session.root && SDT.Base?.slot === session.slot;
  if (!current && session && libPageSession === session) releaseLibPageResources(true);
  return current;
}

function libAct(name, callback) {
  const session = libPageSession;
  const action = (...args) => { if (isCurrentLibPage(session)) return callback(...args); };
  session.actions.set(name, action);
  UI.act(name, action);
}

const libModel = createCollectionModel({
  keyOf:card => card.id, exclude:card => card.id === 'tt-token-color',
  searchOf:card => `${displayCardName(card)}\n${localizedCardDescription(card.desc, card.id, card)}`,
  matches:(card,filter,skip) => (skip === 'tab' || filter.tab === '全部' || card.type === filter.tab)
    && (filter.rar === '全部' || cardRarityCategories(card, libRarityOf(card)).includes(filter.rar))
    && (filter.cls === '全部' || (filter.cls === '通用' ? !card.cls : card.cls === filter.cls)),
  compare:(a,b,filter) => {
    if (filter.sort === 'name') return compareCardNames(a, b);
    if (filter.sort === 'cost') return (a.cost - b.cost) || compareCardNames(a, b);
    return RARITIES.indexOf(libRarityOf(b)) - RARITIES.indexOf(libRarityOf(a))
      || compareChinese(String(a.type),String(b.type)) || compareCardNames(a, b);
  },
});
function libCategoryCounts() {
  const counts = {全部:0};
  for (const card of libModel.project(libFilter,'tab').items) { counts.全部++; counts[card.type] = (counts[card.type] || 0) + 1; }
  return counts;
}

function rememberLibBrowse() {
  const grid = document.getElementById('libGrid');
  if (!grid || !libRenderedFilter) return;
  const scrollTop = grid.scrollTop;
  const rect = scrollTop > 0 ? grid.getBoundingClientRect() : null;
  const anchor = rect
    ? [...grid.children].find(node => node.classList.contains('lib-item') && node.getBoundingClientRect().bottom > rect.top + 1)
    : grid.firstElementChild;
  const offset = anchor && rect
    ? (anchor.getBoundingClientRect().top - rect.top) / (rect.height / grid.offsetHeight || 1)
    : 0;
  const tile = /** @type {HTMLElement} */ (anchor);
  libBrowseHistory.remember(libRenderedFilter, {
    selectedId: libSelectedId,
    anchorId: tile?.dataset.cardId || /** @type {HTMLElement} */ (tile?.querySelector('[data-card]'))?.dataset.card || null,
    offset,
  });
  return scrollTop;
}

function refreshLibRenderContext(catalog) {
  libRenderContext = createCardRenderContext(catalog);
}

const libCatalogCache = createPhotoCatalogCache();
let libCatalogLanguage = gameLanguage();
const encounterEnemyIds = new Set([
  ...mapData.encounters.flatMap(encounter => [
    ...encounter.entries.map(entry => entry.id),
    ...(encounter.groups || []).flatMap(group => group.enemyIds),
    ...(encounter.guaranteedElite || []),
    ...(encounter.elite?.chance > 0 ? encounter.elite.pool : []),
  ]),
  ...mapData.altar.bosses.map(boss => boss.id),
]);
const photoBossIds = new Set(['boss_mysterious_blocker', 'boss_necromancer']);
const photoBossCards = mapData.altar.bosses.filter(boss => photoBossIds.has(boss.id)).map(boss => ({
  id: `foe-${boss.id}`, name: boss.name, type: '生物', rarity: '衍生', cost: 0,
  art: boss.id, unrandom: true, sellable: false,
  desc: `攻击力 ${boss.atk} 点，生命 ${boss.hp} 点。首脑。${boss.desc}`,
}));
function refreshLibCatalog() {
  const language = gameLanguage();
  const catalogueChanged = libCatalogCache.update(SDT.Cards.all(), SDT.Art?.cardIcon, catalog => {
    const existing = new Set(catalog.map(card => card.id));
    libCatalog = [...catalog, ...photoBossCards.filter(card => !existing.has(card.id))].filter(card =>
      !card.id.startsWith('foe-') || encounterEnemyIds.has(card.id.slice(4))
    ).map(card => {
      const portrait = card.id.startsWith('foe-') && planarEnemyPortrait(card.art);
      return portrait ? { ...card, name: portrait.name, photoEnemyPortrait: true } : card;
    });
    refreshLibRenderContext(libCatalog);
    libCards = libModel.replace(libCatalog);
    libDescriptionRenderer = createCardDescriptionRenderer(libCatalog);
    libTileHTMLByCard = new WeakMap();
  });
  if (!catalogueChanged && language !== libCatalogLanguage) {
    libCards = libModel.replace(libCatalog);
    libTileHTMLByCard = new WeakMap();
  }
  libCatalogLanguage = language;
}

function libRarityOf(card) {
  return libRenderContext ? libRenderContext.rarityOf(card) : SDT.Cards.rarityOf(card);
}

// 切片装配：探针只读卡页开关；制作坊经工厂注入开/关页回调，壳↔切片零回环
configurePhotoFps({ isCardPageOpen: () => cardPageOpen });
const { openCardDesigner, closeDesigner } = createCardDesigner({
  openCardLibrary,
  closeLibPage,
});

// ======== 卡牌收藏页（照相馆） ========
// 09-24 口头改回上下滚动浏览：全量渲染照片网格，纵向滚动查看，不再固定分页。
function openCardLibrary() {
  if (game.state !== 'idle' && game.state !== 'modal' && game.state !== 'title') return;
  if (game.state !== 'modal') cardPagePrevState = game.state;   // 记录来源（idle/title），关闭时还原
  game.state = 'modal';
  renderCardLibrary();
}

// 过滤+排序结果缓存（用空间换时间）：筛选条件与卡库规模不变时直接复用，
// 翻页/重绘不再重复全量 sort。renderCardLibrary 重新取 libCards 时失效。
let libFilteredPositionById = new Map();
function libFiltered() {
  const projection = libModel.project(libFilter);
  libFilteredPositionById = projection.positions;
  return projection.items;
}

// 连续照片墙以照片 ID 定位；分类与筛选上下文独立保存浏览锚点。
let libSearchTimer = null;
let libTabFrame = null;
let pendingLibTab = null;
let libHoloTimer = null;
// 窗口化瓦片（09-29 二期·真实滚动口径归因）：占位壳常驻全量（滚动高度一次到位、
// 滚动条不跳），视口附近的壳由 IntersectionObserver 注入卡面、离窗卸载回收——
// DOM 与合成层数量有界（视口±2 屏，约几十张），不再随滚动/馆藏线性增长。
// 09-24 的「只挂不卸」版本在真实环境（Electron/核显/系统缩放）271 张全层化会打爆
// 层预算，合成器退化回逐帧重栅格化——账本无头满帧率但老板实机仍卡的根因。
const LIB_MOUNT_BATCH = 15;   // 首屏内联直挂数（视口内其余壳由 IO 首拍立即接管）
const libWindowed = typeof IntersectionObserver === 'function';
let libTileObserver = null;
let libTileObserverGrid = null;
// Keep the visible rows and a short scroll buffer ready. Remaining shells append per frame.
const LIB_SHELL_FIRST = 24;
const LIB_SHELL_BATCH = 30;
let _libShellQueue = [];
let _libShellScheduled = false;
let _libShellGeneration = 0;
let libEntryPending = false;

function libDossierDescription(c, showDamage, damage) {
  let description = localizedCardDescription(c.desc, c.id, c);
  // Remove only a matching leading damage shorthand; preserve all conditions and effects.
  const leading = description.match(/^([+-]?\d+(?:\.\d+)?)[ \t]*[′'][ \t]*[，,；;]?[ \t]*/);
  if (showDamage && leading && Number(leading[1]) === damage) description = description.slice(leading[0].length);
  const fullDamage = description.match(/^造成\s*(\d+)\s*点(?:法术|固定|真实)伤害[。；，]?\s*/);
  if (showDamage && fullDamage && Number(fullDamage[1]) === damage) description = description.slice(fullDamage[0].length);
  return libDescriptionRenderer.renderResolved(description, c.id, libFilter.q).replace(/(<b class="d-num">[^<]+<\/b>)([ \t]*(?:%|％|′|点|次|张|层|秒))/g,
    '<span class="studio-value">$1$2</span>');
}

function studioCategoryBadgeHTML(type) {
  const marks = {
    '全部': '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/>',
    '武术': '<path d="M5 4l15 15M4 5l15 15M5 19L19 5M4 17l3 3M17 4l3 3"/>',
    '法术': '<path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
    '生物': '<ellipse cx="12" cy="16" rx="5" ry="4"/><ellipse cx="5" cy="10" rx="2" ry="3"/><ellipse cx="10" cy="6" rx="2" ry="3"/><ellipse cx="16" cy="6" rx="2" ry="3"/><ellipse cx="20" cy="11" rx="2" ry="3"/>',
    '道具': '<path d="M9 3h6M10 3v5L5 18q-1 3 3 3h8q4 0 3-3L14 8V3M8 14h8"/>',
    '装备': '<path d="M12 3l8 4v6c0 4-4 7-8 9-4-2-8-5-8-9V7ZM12 7v10"/>',
    '事件': '<rect x="4" y="5" width="16" height="15"/><path d="M8 3v5M16 3v5M4 10h16M8 14h3M14 14h2"/>',
    '能力卡': '<path d="M13 2L5 13h6l-1 9 9-12h-6Z"/>',
    '资源': '<path d="M7 4h10l5 7-10 11L2 11ZM2 11h20M7 4l5 18 5-18"/>',
  };
  return '<span class="studio-tab-badge" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + (marks[type] || marks['全部']) + '</svg></span>';
}

function libReferenceOptions(card) {
  return {
    presentation: 'photo', photoNumber: photoNo(card.id),
    note: photoNoteFor(card), noteLabel: uiText('备注', 'Notes'), noteEditable: false,
    descriptionRenderer: libDescriptionRenderer, descriptionQuery: libFilter.q,
    createReferenceOptions: libReferenceOptions,
  };
}

function studioPrintHTML(c) {
  return SDT.Art?.cardIcon?.(c, { alt: displayCardName(c) }) ||
    SDT.Icons.img(SDT.Cards.TYPE_ART[c.type] || 'question');
}

function photoMetricLabel(label) {
  if (gameLanguage() !== 'en') return label;
  const labels = {
    抽牌: 'Draw', 注能: 'Infuse', 回复生命: 'Heal', 护甲: 'Armor',
    攻击伤害: 'Attack Damage', 法术伤害: 'Spell Damage',
    固定伤害: 'Fixed Damage', 真实伤害: 'True Damage', 伤害: 'Damage',
  };
  return labels[label] || translateGameText(label);
}

function libPreviewDetailsHTML(c) {
  const damage = +(c.dmg || 0);
  const showDamage = DMG_TYPES.includes(c.type) && (damage > 0 || (damage < 0 && c.dmgType === 'attack'));
  const drawN = +(c.draw || 0) || SDT.Cards.deriveDraw(c);
  const infN = +(c.infuse || 0) || SDT.Cards.deriveInfuse(c);
  const healN = +(c.heal || 0) || SDT.Cards.deriveHeal(c);
  const armorN = +(c.armor || 0) || SDT.Cards.deriveArmor(c);
  const metrics = [
    showDamage ? [`${(SDT.Cards.DMG_TYPE_META[c.dmgType] || {}).name || ''}伤害`, damage] : null,
    drawN ? ['抽牌', drawN] : null, infN ? ['注能', infN] : null,
    healN ? ['回复生命', healN] : null, armorN ? ['护甲', armorN] : null,
  ].filter(Boolean);
  const note = photoNoteFor(c);
  const cost = c.cost == null ? 0 : c.cost;
  const rarity = libRarityOf(c);
  const rarityLabel = cardRarityCategories(c, rarity).map(translateGameText).join(' · ');
  const description = libDossierDescription(c, showDamage, damage);
  return `    <header class="studio-dossier-title">${studioCategoryBadgeHTML(c.type)}<h3 class="studio-dossier-name">${highlightSearchText(displayCardName(c), libFilter.q)}</h3></header>
    <p class="pv-meta studio-dossier-meta"><span class="studio-file-field"><b class="pv-chip">${esc(translateGameText(c.type))}</b></span><span class="studio-file-field"><b class="pv-chip studio-rarity-stamp" data-studio-rarity="${escAttr(rarity)}" aria-label="${uiText('稀有度：', 'Rarity: ')}${escAttr(rarityLabel)}">${esc(rarityLabel)}</b></span><span class="studio-file-field"><small class="pv-label">${uiText('费用', 'Cost')}</small><b class="pv-cost">${cost}</b></span></p>
    ${metrics.length ? `<dl class="pv-terms studio-effect-metrics${metrics.length === 1 ? ' is-single' : ''}" aria-label="${uiText('效果词条', 'Card Effects')}">${metrics.map(([label, value, detail]) => `<div><dt${termKeyFor(label) ? ` data-term="${termKeyFor(label)}"` : ''}>${highlightSearchText(photoMetricLabel(label), libFilter.q)}</dt><dd><b>${highlightSearchText(String(value), libFilter.q)}</b>${detail ? `<small>${esc(detail)}</small>` : ''}</dd></div>`).join('')}</dl>` : ''}
    ${description ? `<p class="pv-desc">${description}</p>` : ''}
    ${hasDrawExplanation(c, drawN) ? `<p class="studio-draw-explanation">${esc(uiText(DRAW_EXPLANATION, 'In standard battles, cards are drawn only through card effects. Drawing stops when the deck is empty.'))}</p>` : ''}
    ${note ? `<div class="pv-note"><b>${uiText('备注', 'Notes')}</b>${esc(note)}</div>` : ''}`;
}

function libPreviewPosition(id) {
  const count = libFiltered().length;
  const idx = libFilteredPositionById.get(id) ?? -1;
  const pos = idx >= 0 ? `${idx + 1} / ${count}` : '';
  return { count, idx, pos };
}

function libPreviewHTML(c) {
  if (!c) return `<div class="studio-preview-empty"><div class="pv-empty">${STUDIO_SHUTTER_ICON}</div><p class="pv-hint">${uiText('请选择卡牌', 'Select a Card')}</p></div>`;
  const { count, idx, pos } = libPreviewPosition(c.id);
  return `<div class="studio-preview-copy"><div class="studio-dossier-scroll">
    <div class="studio-focus-stage">
      <button class="studio-focus-open" type="button" data-act="libInspect" data-photo-zoom-source data-card="${escAttr(c.id)}" aria-label="${uiText('查看大图与背签', 'View Full Image and Notes')}">
        <span class="studio-focus-viewport"><span class="studio-focus-print">${studioPrintHTML(c)}</span></span>
        <span class="studio-focus-caption">${STUDIO_SHUTTER_ICON}<span>${uiText('背签', 'Notes')}</span></span>
      </button>
    <div class="studio-preview-actions"><div class="studio-browse-controls"${count <= 1 ? ' hidden' : ''}><div class="pv-nav"><button type="button" class="pv-navbtn" data-act="libPrev" aria-label="${uiText('上一张', 'Previous Card')}" title="${uiText('上一张', 'Previous Card')}"${idx <= 0 ? ' disabled' : ''}><span aria-hidden="true">‹</span></button><button type="button" class="studio-locate" data-act="libLocate" aria-label="${uiText('定位当前照片', 'Locate Current Print')}" title="${uiText('定位当前照片', 'Locate Current Print')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button><span class="pv-pos" aria-label="${uiText(`当前筛选结果中的第 ${idx + 1} 张，共 ${count} 张`, `Card ${idx + 1} of ${count} filtered results`)}">${pos}</span><button type="button" class="pv-navbtn" data-act="libNext" aria-label="${uiText('下一张', 'Next Card')}" title="${uiText('下一张', 'Next Card')}"${idx < 0 || idx >= count - 1 ? ' disabled' : ''}><span aria-hidden="true">›</span></button></div></div></div>
    </div>
    <div class="studio-dossier-mount"><div class="studio-dossier-text">
    ${libPreviewDetailsHTML(c)}</div>
    </div></div></div>`;
}

function libActiveFiltersHTML() {
  const filters = [
    libFilter.tab !== '全部' ? ['tab', libFilter.tab] : null,
    libFilter.rar !== '全部' ? ['rar', libFilter.rar] : null,
    libFilter.cls !== '全部' ? ['cls', libFilter.cls === '通用' ? '通用' : characterName(libFilter.cls)] : null,
    libFilter.q.trim() ? ['q', `“${libFilter.q.trim()}”`] : null,
  ].filter(Boolean);
  // 分类已由页签表达；全局条件逐项可移除，空行由 CSS 隐藏。
  const visibleFilters = filters.filter(([key]) => key !== 'tab');
  if (!visibleFilters.length) return '';
  return `${visibleFilters.map(([key, label]) => `<button type="button" data-act="libRemoveFilter" data-filter="${key}" aria-label="${uiText('移除筛选：', 'Remove filter: ')}${escAttr(translateGameText(label))}">${esc(translateGameText(label))} <span aria-hidden="true">×</span></button>`).join('')}`;
}

// 卡面按钮（瓦片内层）：整瓦片 photoTileHTML 与壳注入 mountLibTile 共用
function libSearchPhotoHTML(html, card) {
  if (!libFilter.q.trim()) return html;
  const name = displayCardName(card);
  return html.replace('<b>' + esc(name) + '</b>', '<b>' + highlightSearchText(name, libFilter.q) + '</b>');
}

function photoTileInnerHTML(c) {
  const cached = libTileHTMLByCard.get(c);
  if (cached) return libSearchPhotoHTML(c.id === libSelectedId ? cached.replace('aria-current="false"', 'aria-current="true"') : cached, c);
  const rarity = libRarityOf(c);
  const art = (SDT.Art && SDT.Art.cardIcon && SDT.Art.cardIcon(c, { ...LIB_ART, alt: displayCardName(c), defer: true })) ||
    SDT.Icons.img(SDT.Cards.TYPE_ART[c.type] || 'question');
  const focus = photoFocus(c);
  const html = `<button type="button" class="lib-cardwrap studio-photo" data-act="libSelect" data-card="${escAttr(c.id)}" aria-label="${uiText('选择卡牌：', 'Select card: ')}${escAttr(displayCardName(c))}${uiText('，', ', ')}${escAttr(translateGameText(rarity))}" aria-current="false" title="${escAttr(displayCardName(c))} · ${escAttr(translateGameText(rarity))}">
      <span class="studio-photo-paper">
        <span class="studio-photo-art"${focus ? ` style="--photo-focus:${focus}"` : ''}>${art}</span>
        <span class="studio-photo-caption"><b>${esc(displayCardName(c))}</b></span>
      </span>
    </button>`;
  libTileHTMLByCard.set(c, html);
  return libSearchPhotoHTML(c.id === libSelectedId ? html.replace('aria-current="false"', 'aria-current="true"') : html, c);
}

function photoTileHTML(c, index) {
  const selected = c.id === libSelectedId ? ' selected' : '';
  return `<div class="lib-item${selected}" data-i="${index}" style="--i:${index}">${photoTileInnerHTML(c)}</div>`;
}

function libShellHTML(c, index) {
  const selected = c.id === libSelectedId ? ' selected' : '';
  return `<div class="lib-item lib-ph${selected}" data-i="${index}" data-card-id="${escAttr(c.id)}" style="--i:${index}"></div>`;
}

function libGridContentsHTML(all = libFiltered()) {
  if (!all.length) {
    const filtered = libCards.length > 0 &&
      (libFilter.tab !== '全部' || libFilter.rar !== '全部' || libFilter.cls !== '全部' || libFilter.q.trim() !== '');
    return `<div class="clib-empty"><div class="clib-empty-icon">${STUDIO_SHUTTER_ICON}</div>
      <p>${libCards.length ? uiText('没有匹配的卡牌', 'No Matching Cards') : (game.devMode ? uiText('卡牌库为空。可在编辑模式中制作卡牌。', 'The card library is empty. Create cards in Edit Mode.') : uiText('暂无卡牌', 'No Cards'))}</p>
      ${filtered ? `<button class="hs-btn sm" data-act="libClearFilter">${uiText('重置筛选', 'Reset Filters')}</button>` : `<button class="hs-btn sm" data-act="closeCardPage" data-cancel="default">${uiText('返回', 'Back')}</button>`}</div>`;
  }
  // 09-29 二期：壳常驻 + IO 双向窗口化；无 IntersectionObserver 的降级环境（jsdom 测试）一次性全量
  if (!libWindowed) { _libShellQueue = []; return all.map((card, offset) => photoTileHTML(card, offset)).join(''); }
  // 10-04 拆帧：点击帧只解析首窗（卡面 + 首窗壳），余壳进 idle 队列由 appendLibShellsIdle 分批补齐
  const first = Math.min(LIB_MOUNT_BATCH, all.length);
  const firstShells = first + LIB_SHELL_FIRST;
  let html = '';
  _libShellQueue = [];
  for (let i = 0; i < first; i++) html += photoTileHTML(all[i], i);
  for (let i = first; i < Math.min(firstShells, all.length); i++) html += libShellHTML(all[i], i);
  // 远端壳只排卡片引用和索引；HTML 模板与稳定样式延后到对应 rAF 批次生成。
  for (let i = firstShells; i < all.length; i++) _libShellQueue.push({ card: all[i], index: i });
  return html;
}

function libGridHTML() {
  const all = libFiltered();
  // 09-24 改回上下滚动：分页条已随分页机制一并移除（2026-09-25 休眠代码清理）
  return `<div class="lib-grid${all.length ? '' : ' is-empty'}" id="libGrid" role="tabpanel" aria-label="${uiText('馆藏卡牌', 'Card Collection')}">${libGridContentsHTML(all)}</div>`;
}

let libCardNodeById = new Map();
let libShellNodeById = new Map();
let libTileHTMLByCard = new WeakMap();

// ======== 窗口化瓦片：壳常驻，IO 就近注入 / 离窗卸载（09-29 二期） ========
function stopLibTileObserver() {
  libTileObserver?.disconnect();
  libTileObserver = null;
  libTileObserverGrid = null;
}

function observeLibTiles(grid, roots = null) {
  if (!grid || !libWindowed || libEntryPending) return;
  if (libTileObserver && libTileObserverGrid !== grid) stopLibTileObserver();
  if (!libTileObserver) {
    const generation = _libShellGeneration;
    libTileObserver = new IntersectionObserver(entries => {
      if (generation !== _libShellGeneration || document.getElementById('libGrid') !== grid) return;
      const mountedRoots = [];
      for (const entry of entries) {
        if (entry.isIntersecting) {
          if (mountLibTile(entry.target)) mountedRoots.push(entry.target);
        } else unmountLibTile(entry.target);
      }
      if (mountedRoots.length) warmLibArt({ roots: mountedRoots, nearViewport: true });
    }, { root: grid, rootMargin: '30% 0px' });
    libTileObserverGrid = grid;
  }
  const shells = roots || grid.querySelectorAll('.lib-item.lib-ph');
  for (const shell of shells) {
    if (shell?.isConnected && shell.closest('.lib-grid') === grid && shell.classList.contains('lib-ph')) {
      libShellNodeById.set(shell.dataset.cardId, shell);
      libTileObserver.observe(shell);
    }
  }
}

// 网格整段替换时废弃上一代 rAF；旧回调不得把旧队列追加到新网格。
function invalidateLibShellWork() {
  _libShellGeneration++;
  _libShellScheduled = false;
  _libShellQueue = [];
}

// 余壳分批补齐（10-04 拆帧）：rAF 链每帧一批（192 壳 ≈ 4 帧补完），页面可见时
// ~100ms 内滚动高度一次到位。不用 requestIdleCallback：面板遮挡/后台页 rIC 不触发，
// 壳会滞留首窗（实测 scrollH 停在 5290）；rAF 在页面不可见时同样不跑但用户也看不到，
// 恢复可见即续。每批 append 后重挂 IO 观察（幂等，新壳纳入挂载窗口）。
function appendLibShellBatch(grid, count) {
  const previousLast = grid.lastElementChild;
  const batch = _libShellQueue.splice(0, count);
  grid.insertAdjacentHTML('beforeend', batch.map(({ card, index }) => libShellHTML(card, index)).join(''));
  const roots = [];
  for (let shell = previousLast ? previousLast.nextElementSibling : grid.firstElementChild; shell; shell = shell.nextElementSibling) roots.push(shell);
  observeLibTiles(grid, roots);
}

function appendLibShellsIdle() {
  if (!libWindowed || libEntryPending || !_libShellQueue.length || _libShellScheduled) return;
  _libShellScheduled = true;
  const generation = _libShellGeneration;
  const step = () => {
    if (generation !== _libShellGeneration) return;
    _libShellScheduled = false;
    const grid = document.getElementById('libGrid');
    if (!grid || !_libShellQueue.length) return;
    appendLibShellBatch(grid, LIB_SHELL_BATCH);
    if (_libShellQueue.length) appendLibShellsIdle();
  };
  requestAnimationFrame(step);
}

// 定位只同步补至目标壳；滚动到底部时仍可无参补齐，避免落空。
function flushLibShellsNow(targetId = null) {
  if (!_libShellQueue.length) return;
  const grid = document.getElementById('libGrid');
  if (!grid) { _libShellQueue = []; return; }
  const targetIndex = targetId ? _libShellQueue.findIndex(({ card }) => card.id === targetId) : -1;
  if (targetId && targetIndex < 0) return;
  appendLibShellBatch(grid, targetId ? targetIndex + 1 : _libShellQueue.length);
}

// 壳就近注入卡面；返回是否真的挂了
function mountLibTile(shell) {  if (!shell || !shell.classList.contains('lib-ph')) return false;
  const card = libModel.get(shell.dataset.cardId);
  if (!card) return false;
  shell.insertAdjacentHTML('beforeend', photoTileInnerHTML(card));
  shell.classList.remove('lib-ph');
  shell.classList.toggle('selected', card.id === libSelectedId);
  const wrap = shell.firstElementChild;
  if (wrap?.dataset?.card) libCardNodeById.set(wrap.dataset.card, wrap);
  return true;
}

// 离窗卸载回壳；焦点/选中/悬停/彩蛋进行中不卸
function unmountLibTile(shell) {
  if (!shell || shell.classList.contains('lib-ph')) return;
  const wrap = shell.firstElementChild;
  if (!wrap) return;
  if (shell.contains(document.activeElement) || wrap.getAttribute('aria-current') === 'true' ||
    shell.classList.contains('selected') || shell.matches(':hover')) return;
  const grid = shell.closest('.lib-grid');
  if (grid?.classList.contains('lib-holo')) return;
  shell.textContent = '';
  shell.classList.add('lib-ph');
  if (wrap.dataset.card && libCardNodeById.get(wrap.dataset.card) === wrap) libCardNodeById.delete(wrap.dataset.card);
}

// 聚焦/定位到未挂载区时同步挂单卡（键盘翻格、选片台翻看用），返回卡面节点
function ensureLibTileMounted(id) {
  const shell = libShellNodeById.get(id);
  if (shell) mountLibTile(shell);
  return libCardNodeById.get(id) || null;
}

// 整格区重建（renderCardLibrary / renderLibGrid 的 innerHTML）后旧节点全部作废，
// Map 推倒重建：倒序认领网格里已挂载的卡面（占位壳无卡面自动跳过；降级环境全量挂载即全认领）。
function claimMountedTiles(grid, count) {
  let el = grid.lastElementChild;
  for (let claimed = 0; el && claimed < count;) {
    if (el.classList.contains('lib-item')) {
      const wrap = el.firstElementChild;
      const id = el.dataset.cardId || wrap?.dataset?.card;
      if (id) libShellNodeById.set(id, el);
      if (wrap?.dataset?.card) libCardNodeById.set(wrap.dataset.card, wrap);
      claimed++;
    }
    el = el.previousElementSibling;
  }
}

// 整格区重建（renderCardLibrary / renderLibGrid 的 innerHTML）后旧节点全部作废，
// Map 必须推倒重建；此时已挂载节点同样集中在尾部（降级环境为全部），认领逻辑复用。
function rebuildLibNodeMap(grid) {
  libCardNodeById = new Map();
  libShellNodeById = new Map();
  if (grid) claimMountedTiles(grid, Infinity);
}

// 照片定位（键盘方向键 / 选片台翻看）：直接把目标壳滚入视野，
// IO 会就近挂载；无 IO 降级环境退化为按已挂节点定位。
function locateLibPhoto(id, position = null) {
  if (!id) return;
  const grid = document.getElementById('libGrid');
  let shell = libShellNodeById.get(id);
  if (!shell && grid && _libShellQueue.length) {
    flushLibShellsNow(id);   // 只补至目标壳；其余壳继续按帧追加。
    shell = libShellNodeById.get(id);
  }
  const node = shell || libCardNodeById.get(id)?.closest('.lib-item');
  if (!node || !grid) return;
  if (position) {
    const rect = grid.getBoundingClientRect();
    const scale = rect.height / grid.offsetHeight || 1;
    grid.scrollTop += (node.getBoundingClientRect().top - rect.top) / scale - position.offset;
  } else node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  const mounted = ensureLibTileMounted(id);
  if (mounted) warmLibArt({ roots: [mounted.closest('.lib-item')], nearViewport: true });
  return mounted;
}

let _prevSelectedWrap = null;  // 上一个选中卡面节点：换选 O(1) 清态，免全网格 querySelector（09-29 三期二刀）
let releaseLibTabMarker = null;
let libFilterKeyController = null;
function syncStudioTabMarker() {
  updatePhotoStudioTabMarker(document.querySelector('.studio-unified .studio-category-tabs'));
}
function setLibSelection(id, playSound = false, refreshPreview = false, direction = 0) {
  const card = libModel.get(id) || null;
  const previousId = libSelectedId;
  const selectionChanged = previousId !== (card ? card.id : null);
  libSelectedId = card ? card.id : null;
  if (!selectionChanged && !refreshPreview) {
    if (playSound && card) Sfx.tick();
    return;
  }
  // 缓存节点可能已被整页/整格 innerHTML 重建作废，isConnected 兜底；
  // 重建后的新选中态由壳/瓦片模板自带，此处只负责「清上一个、亮下一个」
  // Initial windowed mounting can register the selected tile after the first preview update.
  const previousCard = _prevSelectedWrap?.isConnected ? _prevSelectedWrap : libCardNodeById.get(previousId);
  previousCard?.setAttribute('aria-current', 'false');
  previousCard?.closest('.lib-item')?.classList.remove('selected');
  if (selectionChanged) {
    libShellNodeById.get(previousId)?.classList.remove('selected');
  }
  const selected = card ? libCardNodeById.get(card.id) : null;
  if (selected) {
    selected.setAttribute('aria-current', 'true');
    selected.closest('.lib-item')?.classList.add('selected');
  }
  _prevSelectedWrap = selected || null;
  // 预览变化本身不补挂远端壳；翻看/键盘定位走 locateLibPhoto 单卡挂载。
  // 壳注入卡面时按 libSelectedId 自动带上选中态，选中态在窗口化下依然无损。
  const preview = document.getElementById('libPreview');
  if (preview && (selectionChanged || refreshPreview)) {
    libMotion.cancelTree(preview);
    const dossier = preview.querySelector('.studio-preview-copy');
    if (card && dossier) {
      const reading = dossier.querySelector('.studio-dossier-text');
      const opener = /** @type {HTMLButtonElement} */ (dossier.querySelector('.studio-focus-open'));
      const print = opener.querySelector('.studio-focus-print');
      const changedPrint = opener.dataset.card !== card.id;
      const nextPrint = document.createElement('span');
      if (changedPrint) nextPrint.innerHTML = studioPrintHTML(card);
      const { count, idx, pos } = libPreviewPosition(card.id);
      const actions = dossier.querySelector('.studio-preview-actions');
      /** @type {HTMLElement} */ (actions.querySelector('.studio-browse-controls')).hidden = count <= 1;
      /** @type {HTMLButtonElement} */ (actions.querySelector('[data-act="libPrev"]')).disabled = idx <= 0;
      /** @type {HTMLButtonElement} */ (actions.querySelector('[data-act="libNext"]')).disabled = idx < 0 || idx >= count - 1;
      const commit = () => {
        const oldReading = reading.scrollTop;
        if (changedPrint) {
          opener.dataset.card = card.id;
          print.replaceChildren(...nextPrint.childNodes);
        }
        const details = document.createElement('template');
        details.innerHTML = libPreviewDetailsHTML(card);
        syncViewChildren(reading, details.content);
        const position = actions.querySelector('.pv-pos');
        position.textContent = pos;
        position.setAttribute('aria-label', uiText(`当前筛选结果中的第 ${idx + 1} 张，共 ${count} 张`, `Card ${idx + 1} of ${count} filtered results`));
        reading.scrollTop = changedPrint ? 0 : oldReading;
        if (changedPrint) {
          libMotion.playPrint(print.querySelector('img'), direction);
          libMotion.playPanel(reading.querySelector('.studio-dossier-title'), direction);
        }
      };
      libMotion.prepareSwap(preview, nextPrint.querySelector('img'), commit);
    } else {
      const html = libPreviewHTML(card);
      if (preview.innerHTML !== html) preview.innerHTML = html;
    }
    preview.classList.toggle('has-preview', !!card);
  }
  if (playSound && card) Sfx.tick();
}

function bindLibGridNavigation() {
  const grid = document.getElementById('libGrid');
  if (!grid) return;
  // Map 维护已拆给 claimMountedTiles / rebuildLibNodeMap（09-29）：这里只负责
  // 网格级事件委托（focusin / 方向键），dataset.bound 保证整页生命周期只绑一次。
  if (grid.dataset.bound === '1') return;
  grid.dataset.bound = '1';
  const session = libPageSession;
  // 拆帧兜底（10-04）：rAF 补壳链未跟上时（页面冻结恢复期/极端时序），拖到距当前
  // 底部 600px 内强制补齐，避免滚动条越拖越短的落空感；队列空时零成本短路。
  grid.addEventListener('scroll', () => {
    if (!isCurrentLibPage(session)) return;
    if (_libShellQueue.length && grid.scrollTop + grid.clientHeight > grid.scrollHeight - 600) flushLibShellsNow();
  }, { passive: true });
  grid.addEventListener('focusin', (e) => {
    if (!isCurrentLibPage(session)) return;
    const card = /** @type {Element} */ (e.target).closest && /** @type {Element} */ (e.target).closest('.lib-cardwrap[data-card]');
    if (card?.matches(':focus-visible')) setLibSelection(/** @type {HTMLElement} */ (card).dataset.card);
  });
  grid.addEventListener('keydown', (e) => {
    if (!isCurrentLibPage(session)) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const current = /** @type {Element} */ (e.target).closest && /** @type {Element} */ (e.target).closest('.lib-cardwrap[data-card]');
    const item = current?.closest('.lib-item');
    const index = Number(/** @type {HTMLElement} */ (item)?.dataset.i);
    if (!current || !Number.isInteger(index)) return;
    const all = libFiltered();
    const cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length || 4);
    const delta = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -cols : cols;
    const targetIndex = index + delta;
    if (targetIndex >= 0 && targetIndex < all.length) {
      e.preventDefault();
      const targetId = all[targetIndex].id;
      setLibSelection(targetId, false, false, delta);
      const targetWrap = locateLibPhoto(targetId);
      requestAnimationFrame(() => { if (isCurrentLibPage(session)) targetWrap?.focus(); });
    }
  });
}

// 筛选后只重绘卡格区（整页 showOverlay 会重置搜索焦点、重挂全部事件）
function renderLibGrid({ reason = 'filter', direction = 0, reset = false } = {}) {
  if (!cardPageOpen || !isCurrentLibPage()) return;
  if (pendingLibTab && !reset) libFilter.tab = pendingLibTab;
  cancelLibTab();
  const previousScroll = rememberLibBrowse();
  const grid = document.getElementById('libGrid');
  clearTimeout(libSearchTimer);
  libSearchTimer = null;
  invalidateLibShellWork();
  stopLibTileObserver();
  const filtered = libFiltered();
  const n = filtered.length;
  const restored = reason === 'tab' ? libBrowseHistory.restore(libFilter, filtered) : null;
  const nextSelectedId = reset ? filtered[0]?.id || null : restored?.selectedId ||
    (reason !== 'tab' && filtered.some(c => c.id === libSelectedId) ? libSelectedId : filtered[0]?.id || null);
  const resultCount = document.getElementById('libResultCount');
  if (resultCount) {
    // 全量时隐藏「陈列」组（09-23 计数语义：馆藏=总量，陈列只在筛选分家后有意义）
    const showWrap = resultCount.closest('.lib-show');
    if (showWrap) /** @type {HTMLElement} */ (showWrap).hidden = (n === libCards.length);
    resultCount.textContent = n;
  }
  if (grid) {
    clearTimeout(libHoloTimer);
    libHoloTimer = null;
    grid.classList.remove('lib-holo');
    grid.classList.toggle('is-empty', !filtered.length);
    resetLibArtWarmup();
    if (previousScroll > 0) grid.scrollTop = 0;
    grid.innerHTML = libGridContentsHTML(filtered);
    rebuildLibNodeMap(grid);
    bindLibGridNavigation();
    observeLibTiles(grid);
    appendLibShellsIdle();
    if (reason === 'tab') libMotion.playPanel(grid, direction);
  }
  const active = document.getElementById('libActiveFilters');
  if (active) active.innerHTML = libActiveFiltersHTML();
  // 筛选/排序可能改变当前卡在馆藏中的位置，即使选中 ID 不变也需刷新选片台导航状态。
  setLibSelection(nextSelectedId, false, true, direction);
  if (grid) warmLibArt({ roots: [...grid.querySelectorAll('.lib-item:not(.lib-ph)')] });
  if (restored?.anchorId && (restored.anchorId !== filtered[0]?.id || restored.offset)) {
    locateLibPhoto(restored.anchorId, restored);
  } else if (!restored && !reset && nextSelectedId && nextSelectedId !== filtered[0]?.id) {
    locateLibPhoto(nextSelectedId);
  }
  libRenderedFilter = { ...libFilter };
  syncLibFilterUI();
}

function syncLibTabs(tab, counts = null) {
  for (const button of document.querySelectorAll('.studio-category-tabs .type-tab')) {
    const tabButton = /** @type {HTMLElement} */ (button);
    const type = tabButton.dataset.t;
    const active = type === tab;
    tabButton.classList.toggle('on', active);
    tabButton.setAttribute('aria-pressed', String(active));
    tabButton.setAttribute('aria-selected', String(active));
    tabButton.tabIndex = active ? 0 : -1;
    if (counts) tabButton.setAttribute('aria-label', uiText(`${type}，${counts[type] || 0} 张`, `${translateGameText(type)}, ${counts[type] || 0} cards`));
    if (active) document.getElementById('libGrid')?.setAttribute('aria-labelledby', tabButton.id);
  }
  syncStudioTabMarker();
}

function cancelLibTab() {
  if (libTabFrame !== null) cancelAnimationFrame(libTabFrame);
  libTabFrame = null;
  if (pendingLibTab) document.getElementById('libGrid')?.removeAttribute('aria-busy');
  pendingLibTab = null;
}

function switchLibTab(tab) {
  if ((pendingLibTab || libFilter.tab) === tab) return;
  cancelLibTab();
  syncLibTabs(tab);
  if (libFilter.tab === tab) return;
  pendingLibTab = tab;
  const session = libPageSession;
  document.getElementById('libGrid')?.setAttribute('aria-busy', 'true');
  // Paint the tab before replacing the catalogue. Only the latest request may commit.
  libTabFrame = requestAnimationFrame(() => {
    if (!isCurrentLibPage(session) || pendingLibTab !== tab) return;
    libTabFrame = requestAnimationFrame(() => {
      if (!isCurrentLibPage(session) || pendingLibTab !== tab) return;
      const categories = ['全部', ...TYPES];
      const direction = Math.sign(categories.indexOf(pendingLibTab) - categories.indexOf(libFilter.tab));
      renderLibGrid({ reason: 'tab', direction });
    });
  });
}

function syncLibFilterUI() {
  for (const [id, field] of Object.entries(libFilterFields)) {
    const input = /** @type {HTMLInputElement | HTMLSelectElement} */ (document.getElementById(id));
    if (input && input.value !== libFilter[field]) input.value = libFilter[field];
  }
  syncLibTabs(libFilter.tab, libCategoryCounts());
  const hasCondition = libFilter.tab !== '全部' || libFilter.rar !== '全部' || libFilter.cls !== '全部' || !!libFilter.q.trim() || libFilter.sort !== 'rarity';
  document.querySelectorAll('.studio-clear').forEach(button => { /** @type {HTMLButtonElement} */ (button).disabled = !hasCondition; });
  refreshPhotoStudioControls(document.querySelector('.studio-unified'));
}

// 稀有度筛到「棱彩」时首窗扫光，定时摘除状态。
function libHoloEgg() {
  const grid = document.getElementById('libGrid');
  if (!grid || grid.classList.contains('lib-holo')) return;
  grid.classList.add('lib-holo');
  SDT.Sound.sfx('reveal');
  libHoloTimer = setTimeout(() => { libHoloTimer = null; grid.classList.remove('lib-holo'); }, 2300);
}

function renderCardLibrary() {
  releaseLibPageResources();
  libEntryPending = !!document.querySelector('.page-loading--city');
  libFilterKeyController = new AbortController();
  const photoOpenStarted = photoFpsEnabled ? performance.now() : 0;
  setCardPageOpen(true);
  // 页面级作用域；馆内动效由 photo-studio-navigation.js 编排，不逐项驱动整库。
  document.body.classList.add('cardlib-open');
  // 员工通行证A是碎片合成材料（特殊收藏品），不进卡牌库（2026-09-16 留言「在卡牌库中删除员工通行证a」）
  // Catalog membership/order and rarity lookups share one shallow snapshot for
  // this page refresh. Designer saves/imports reopen through this function.
  refreshLibCatalog();
  // 上一页的窗口化观察器在 showOverlay 换网格前先停掉（新网格由 observeLibTiles 重挂）
  stopLibTileObserver();
  const counts = libCategoryCounts();
  const tabs = ['全部'].concat(TYPES).map((t, index) =>
    `<button type="button" id="libType${index}" role="tab" aria-label="${uiText(`${t}，${counts[t] || 0} 张`, `${translateGameText(t)}, ${counts[t] || 0} cards`)}" aria-controls="libGrid" aria-selected="${libFilter.tab === t}" tabindex="${libFilter.tab === t ? 0 : -1}" class="type-tab${libFilter.tab === t ? ' on' : ''}" data-act="libTab" data-t="${t}" aria-pressed="${libFilter.tab === t}">
    ${studioCategoryBadgeHTML(t)}${translateGameText(t)}
    </button>`).join('');
  const first = libFiltered()[0] || null;
  const restoredBrowse = libBrowseHistory.restore(libFilter, libFiltered());
  if (restoredBrowse) libSelectedId = restoredBrowse.selectedId;
  if (!libSelectedId || !libFiltered().some(c => c.id === libSelectedId)) libSelectedId = first?.id || null;
  const selectedPreview = libModel.get(libSelectedId) || first;
  UI.showOverlay('', `
    <div class="pg card-library-page photo-studio-v3 studio-index-layout studio-unified studio-archive studio-exhibition">
      <div class="studio-exhibition-art" aria-hidden="true"></div>
      ${collectionHeaderHTML({back:linkedBackHTML('closeCardPage',uiText('关闭照相馆', 'Close Photo Studio'),'studio-exit'),navigation:`<nav class="studio-category-tabs" role="tablist" aria-label="${uiText('按卡牌类型筛选', 'Filter by Card Type')}">${tabs}</nav>`})}
      <div class="clib-main">
        <section class="studio-catalog" aria-label="${uiText('馆藏卡牌', 'Card Collection')}">
          ${collectionToolbarHTML({search:`<label class="studio-field studio-query"><span class="studio-search"><input id="cardSearch" class="clib-search" aria-label="${uiText('搜索卡牌', 'Search Cards')}" placeholder="${uiText('搜索卡牌', 'Search Cards')}" value="${escAttr(libFilter.q)}"></span></label>`,filters:`<label class="studio-field studio-quick studio-quick-rarity"><span class="studio-select-shell"><select id="libRar" class="pg-select library-select" aria-label="${uiText('按稀有度筛选', 'Filter by Rarity')}"><option value="全部">${uiText('不限稀有度', 'All Rarities')}</option>${RARITIES.map(r => `<option value="${r}"${libFilter.rar === r ? ' selected' : ''}>${translateGameText(r)}</option>`).join('')}</select></span></label><label class="studio-field studio-quick studio-quick-sort"><span class="studio-select-shell"><select id="libSort" class="pg-select" aria-label="${uiText('卡牌排序', 'Sort Cards')}"><option value="rarity"${libFilter.sort === 'rarity' ? ' selected' : ''}>${uiText('稀有度', 'Rarity')}</option><option value="cost"${libFilter.sort === 'cost' ? ' selected' : ''}>${uiText('费用', 'Cost')}</option><option value="name"${libFilter.sort === 'name' ? ' selected' : ''}>${uiText('名称', 'Name')}</option></select></span></label><label class="studio-field studio-quick studio-quick-person"><span class="studio-select-shell"><select id="libCls" class="pg-select library-select" aria-label="${uiText('按人物筛选', 'Filter by Character')}"><option value="全部">${uiText('不限人物', 'All Characters')}</option><option value="通用"${libFilter.cls === '通用' ? ' selected' : ''}>${uiText('通用', 'Any Character')}</option>${[...new Set(libCards.map(c => c.cls).filter(c => c && c !== '通用'))].sort().map(c => `<option value="${escAttr(c)}"${libFilter.cls === c ? ' selected' : ''}>${esc(translateGameText(characterName(c)))}</option>`).join('')}</select></span></label>`,results:`<span class="lib-show"${libFiltered().length === libCards.length ? ' hidden' : ''}><b id="libResultCount">${libFiltered().length}</b>${uiText(' 张', ' cards')}</span><button type="button" class="studio-clear" data-act="libClearFilter">${uiText('重置筛选', 'Reset Filters')}</button>`,className:'studio-filterbar',label:uiText('搜索与筛选', 'Search and Filters')})}
          <div class="studio-active-filters" id="libActiveFilters">${libActiveFiltersHTML()}</div>
          ${libGridHTML()}
        </section>
        <aside class="library-inspector" aria-label="${uiText('选中卡牌详情', 'Selected Card Details')}"><div class="library-preview${selectedPreview ? ' has-preview' : ''}" id="libPreview" aria-live="polite">${libPreviewHTML(selectedPreview)}</div></aside>
      </div>
    </div>`, 'page');
  const page = document.querySelector('.card-library-page');
  /** @type {{root: Element, slot: number|null, actions: Map<string, (...args: unknown[]) => unknown>, inputHandler?: EventListener}} */
  const session = libPageSession = { root: page, slot: SDT.Base?.slot, actions: new Map() };
  const signal = libFilterKeyController.signal;
  document.addEventListener('sdt-overlay-mode', () => {
    if (!page.isConnected || document.querySelector('.card-library-page') !== page) releaseLibPageResources(true);
  }, { signal });
  document.addEventListener('sdt-overlay-close', () => releaseLibPageResources(true), { signal });
  bindPhotoStudioControls(document.querySelector('.studio-unified'));
  releaseLibTabMarker = bindPhotoStudioTabMarker(document.querySelector('.studio-unified .studio-category-tabs'));
  // 整页重建的网格同样走窗口挂载：还有剩余就挂上哨兵观察
  const libGrid = document.getElementById('libGrid');
  rebuildLibNodeMap(libGrid);
  observeLibTiles(libGrid);
  appendLibShellsIdle();
  bindLibGridNavigation();
  if (libGrid) warmLibArt({ roots: [...libGrid.querySelectorAll('.lib-item:not(.lib-ph)')] });
  libRenderedFilter = { ...libFilter };
  syncLibFilterUI();
  if (restoredBrowse?.anchorId) locateLibPhoto(restoredBrowse.anchorId, restoredBrowse);
  // 注意：lastPreviewId 在下方悬停处理段声明（函数内 let），此处不可提前赋值——
  // 昨晚"悬停去重"改动曾在此赋值触发 TDZ ReferenceError，导致后续全部 UI.act
  // 注册被跳过，卡牌库整页按钮（含右上关闭钮）无响应（老板留言：退出点不动）。
  libAct('closeCardPage', closeLibPage);
  libAct('newCard', () => {});
  libAct('libTab', d => switchLibTab(d.t));
  libAct('libClearFilter', () => {
    libFilter = { tab: '全部', rar: '全部', cls: '全部', q: '', sort: 'rarity' };
    renderLibGrid({ reset: true });
  });
  libAct('libRemoveFilter', (d) => {
    if (d.filter === 'tab') libFilter.tab = '全部';
    else if (d.filter === 'rar') libFilter.rar = '全部';
    else if (d.filter === 'cls') libFilter.cls = '全部';
    else if (d.filter === 'q') libFilter.q = '';
    renderLibGrid();
  });
  // 选片台翻看（09-23：上一张/下一张，在当前筛选集内走，带音效）
  const navStep = (delta) => {
    if (libSearchTimer) renderLibGrid({ reason: 'search' });
    const list = libFiltered();
    const i = libFilteredPositionById.get(libSelectedId) ?? -1;
    if (i < 0 || !list.length) return;
    const j = Math.max(0, Math.min(list.length - 1, i + delta));
    if (j === i) return;
    setLibSelection(list[j].id, true, false, delta);
    locateLibPhoto(list[j].id);
  };
  libAct('libSelect', d => {
    const direction = (libFilteredPositionById.get(d.card) ?? 0) - (libFilteredPositionById.get(libSelectedId) ?? 0);
    setLibSelection(d.card, true, false, direction);
  });
  libAct('libPrev', () => navStep(-1));
  libAct('libNext', () => navStep(1));
  libAct('libLocate', () => {
    if (libSelectedId) locateLibPhoto(libSelectedId);
  });
  libAct('libCardReference', (data, trigger) => {
    const referenced = libDescriptionRenderer.getCard(data.cardReference);
    if (referenced) UI.showCardZoom(referenced, { ...libReferenceOptions(referenced), returnFocus: trigger });
  });
  libAct('editCard', () => {});
  libAct('libInspect', (d, trigger) => {
    const card = libCards.find(c => c.id === d.card);
    if (card) {
      const active = trigger?.matches?.('[data-photo-zoom-source]')
        ? trigger
        : (document.activeElement?.matches?.(`[data-photo-zoom-source][data-card="${d.card}"]`) ? document.activeElement : null);
      const from = libSelectedId === card.id
        ? document.querySelector('#libPreview .studio-focus-print')
        : null;
      // 同步墙上选中态/选片台内容，不重建网格、不重置筛选或滚动位置。
      if (libSelectedId !== card.id) setLibSelection(card.id);
      const returnFocus = active?.classList.contains('studio-focus-open') && !active.isConnected
        ? document.querySelector('.photo-studio-v3 .studio-focus-open')
        : active;
      UI.showCardZoom(card, {
        from,
        returnFocus,
        presentation: 'photo',
        photoMotion: 'exhibition',
        descriptionRenderer: libDescriptionRenderer, descriptionQuery: libFilter.q,
        createReferenceOptions: libReferenceOptions,
        photoNumber: photoNo(card.id),
        note: photoNoteEditorValue(card),
        notePending: photoNotePending(card),
        noteLabel: uiText('备注', 'Notes'),
        noteEditable: true,
        notePlaceholder: PHOTO_NOTE_PLACEHOLDER,
        onNoteSave: value => {
          const saved = savePhotoNoteResult(card, value);
          if (libSelectedId === card.id) {
            const preview = document.getElementById('libPreview');
            const oldNote = preview?.querySelector('.pv-note');
            const note = photoNoteFor(card);
            const noteHTML = note ? `<div class="pv-note"><b>${uiText('备注', 'Notes')}</b>${esc(note)}</div>` : '';
            if (oldNote) oldNote.outerHTML = noteHTML;
            else if (noteHTML) preview?.querySelector('.studio-dossier-text')?.insertAdjacentHTML('beforeend', noteHTML);
          }
          return saved;
        },
      });
    }
  });
  libAct('delCard', () => {});
  libAct('importCards', () => {});
  // 搜索 / 稀有度筛选：只重绘卡格，保持输入焦点
  UI._inputHandler = session.inputHandler = (e) => {
    if (!isCurrentLibPage(session)) return;
    const target = /** @type {HTMLInputElement | HTMLSelectElement} */ (e.target);
    const field = Object.hasOwn(libFilterFields, target.id) ? libFilterFields[target.id] : null;
    if (!field) return;
    libFilter[field] = target.value;
    if (field === 'q') {
      clearTimeout(libSearchTimer);
      libSearchTimer = null;
      if (!/** @type {KeyboardEvent} */ (e).isComposing && !libSearchComposing) libSearchTimer = setTimeout(() => renderLibGrid({ reason: 'search' }), 120);
      return;
    }
    const prism = field === 'rar' && target.value === '棱彩';
    renderLibGrid({ reason: field === 'sort' ? 'sort' : 'filter' });
    if (prism) libHoloEgg();
  };
  const search = document.getElementById('cardSearch');
  search?.addEventListener('compositionstart', () => {
    if (!isCurrentLibPage(session)) return;
    libSearchComposing = true;
    clearTimeout(libSearchTimer);
    libSearchTimer = null;
  });
  search?.addEventListener('compositionend', () => {
    if (!isCurrentLibPage(session)) return;
    libSearchComposing = false;
    libFilter.q = /** @type {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} */ (search).value;
    clearTimeout(libSearchTimer);
    libSearchTimer = setTimeout(() => renderLibGrid({ reason: 'search' }), 120);
  });
  // Run before the host overlay's capture handler: Escape dismisses the innermost choice.
  document.addEventListener('keydown', e => {
    if (!isCurrentLibPage(session)) return;
    if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || document.getElementById('cardZoom')) return;
    const choice = page?.querySelector('.studio-choice[open]');
    if (!choice) return;
    e.preventDefault(); e.stopPropagation();
    if (choice) {
      closePhotoStudioControls();
      choice.querySelector('summary')?.focus({ preventScroll: true });
    }
  }, { capture: true, signal: libFilterKeyController.signal });
  if (page) page.addEventListener('keydown', (e) => {
    if (!isCurrentLibPage(session)) return;
    if (/** @type {KeyboardEvent} */ (e).isComposing) { e.stopPropagation(); return; }
    if (/** @type {KeyboardEvent} */ (e).key !== '/' || /** @type {KeyboardEvent} */ (e).ctrlKey || /** @type {KeyboardEvent} */ (e).metaKey || /INPUT|SELECT|TEXTAREA/.test(/** @type {Element} */ (e.target).tagName)) return;
    e.preventDefault(); document.getElementById('cardSearch')?.focus();
  });
  UI.refresh(game);
  if (photoFpsEnabled) console.info('[photo-fps]', JSON.stringify({
    label: 'render-sync',
    ms: +(performance.now() - photoOpenStarted).toFixed(1),
    photos: document.querySelectorAll('#libGrid .lib-item').length,
  }));
  clearPhotoFpsSettledTimer();
  samplePhotoFps('open', 1500);
  scheduleSettledPhotoFps();
}

// Only visible prints participate in entry readiness. The timeout never blocks browsing
// on a missing asset, and abort/timeout removes every temporary image listener.
export async function preparePhotoStudioEntry(signal) {
  const grid = document.getElementById('libGrid');
  if (!grid || signal?.aborted) return;
  const bounds = grid.getBoundingClientRect();
  // The curtain hides the gallery. Start its visible prints directly rather than
  // relying on the next observer delivery before their readiness deadline.
  const visibleTiles = Array.from(grid.children).filter(tile => {
    const rect = tile.getBoundingClientRect();
    return rect.bottom > bounds.top && rect.top < bounds.bottom;
  });
  visibleTiles.forEach(mountLibTile);
  warmLibArt({ roots: visibleTiles, nearViewport: true });
  // Mounting and starting image loads dirties layout. Reuse the measured rows.
  const images = visibleTiles.flatMap(tile => [...tile.querySelectorAll('.studio-photo-art img')]);
  const cleanup = [];
  let finish;
  const timeout = new Promise(/** @param {(value?: void) => void} resolve */ resolve => { finish = resolve; });
  const timer = setTimeout(finish, 2200);
  const abort = () => finish();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const ready = images.map(image => {
      if (/** @type {HTMLImageElement} */ (image).complete && /** @type {HTMLImageElement} */ (image).naturalWidth) {
        try { return Promise.resolve(/** @type {HTMLImageElement} */ (image).decode?.()).catch(() => {}); }
        catch { return undefined; }
      }
      return new Promise(/** @param {(value?: void) => void} resolve */ resolve => {
        const done = () => resolve();
        image.addEventListener('load', done, { once: true });
        image.addEventListener('error', done, { once: true });
        cleanup.push(() => { image.removeEventListener('load', done); image.removeEventListener('error', done); });
      });
    });
    await Promise.race([Promise.allSettled(ready), timeout]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    cleanup.forEach(release => release());
  }
}

// Offscreen shells and the larger observer window resume after the illustrated
// cut finishes, so their template/layout work cannot consume its animation frames.
export function finishPhotoStudioEntry(root) {
  if (!libEntryPending || !isCurrentLibPage() || libPageSession.root !== root) return;
  libEntryPending = false;
  observeLibTiles(document.getElementById('libGrid'));
  appendLibShellsIdle();
}

// Replacing the host overlay also retires this page, without changing its successor's state.
function releaseLibPageResources(removePageClass = false) {
  libEntryPending = false;
  cancelLibTab();
  rememberLibBrowse();
  const session = libPageSession;
  libPageSession = null;
  if (session) {
    if (UI._inputHandler === session.inputHandler) UI._inputHandler = null;
    for (const [name, action] of session.actions) {
      if (UI._acts?.[name] === action) delete UI._acts[name];
    }
    session.actions.clear();
  }
  libFilterKeyController?.abort();
  libFilterKeyController = null;
  libMotion.cancelAll();
  libSearchComposing = false;
  clearTimeout(libHoloTimer);
  libHoloTimer = null;
  closePhotoStudioControls();
  releaseLibTabMarker?.();
  releaseLibTabMarker = null;
  clearPhotoFpsSettledTimer();
  stopPhotoFpsProbe();
  clearTimeout(libSearchTimer);
  libSearchTimer = null;
  stopLibTileObserver();
  resetLibArtWarmup();
  invalidateLibShellWork();   // 关页丢弃余壳队列（idle 批次不再向已拆除的网格补壳）
  // Keep only the current catalogue's derived data/templates for a later visit.
  // refreshLibCatalog replaces them together whenever data or artwork changes.
  libCardNodeById.clear();
  libShellNodeById.clear();
  _prevSelectedWrap = null;
  libRenderedFilter = null;
  if (removePageClass) document.body.classList.remove('cardlib-open');
}

function closeLibPage() {
  if (!isCurrentLibPage()) return;
  releaseLibPageResources();
  cancelPendingCardPageEntry();
  setCardPageOpen(false);
  UI.hideOverlay();
  // 摘 cardlib-open 必须等公共浮层退场结束：提前摘会让 #overlay * 的禁动画规则
  // 集体解除、未关闭的几百张卡同时重播入场动画（09-23 留言「退出照相馆莫名闪烁」根因）；
  // 期间若重新打开照相馆则跳过；基地也共用 cardPageOpen，必须按真实页面根判断。
  // 测试宿主拆除后定时器仍可能触发，document 已删时安全短路。
  setTimeout(() => {
    if (typeof document === 'undefined') return;
    if (!document.querySelector('.card-library-page') && !document.getElementById('cdesStage')) document.body.classList.remove('cardlib-open');
  }, Math.max(240, (UI._motionExitDuration ?? 0) + 32));
  game.state = cardPagePrevState || 'idle';   // 从标题界面打开则回到标题，其余维持原 'idle' 行为
  cardPagePrevState = null;
  UI.refresh(game);
  samplePhotoFps('title', 3500, false);
}

configureCardPageClosers({ closeLibrary: closeLibPage, closeDesigner });

// ---------- 导出面（与拆分前逐名一致，调用方零改动） ----------

export { openCardDesigner, openCardLibrary };
