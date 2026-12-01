/* 选角页展示与输入交互；数据、资源和页面有效性由调用方注入。 */
import { syncViewChildren } from './view-children-sync.js';

export function createClassChoiceInteractions({ getRoot, isCurrent, getCard, renderPreviewHTML, richHTML, previewMotion, swapPortrait, decodeIn, tick }) {
  // 描述默认同字号；实际超出固定描述区时才逐步缩字，不省略牌效。
  const fitDescriptions = () => requestAnimationFrame(() => {
    if (!isCurrent()) return;
    document.querySelectorAll('.cls-pool-page .hsc-desc, body:has(.cls-pool-page) #cardZoom:not(.cz-photo) .hsc-desc').forEach(desc => {
      const text = desc.querySelector('span');
      if (!text || !desc.clientHeight) return;
      /** @type {HTMLElement} */ (desc).style.removeProperty('--pool-desc-size');
      let size = parseFloat(getComputedStyle(desc).fontSize);
      while (text.scrollHeight > desc.clientHeight && size > 4) {
        size = Math.max(4, size - .25);
        /** @type {HTMLElement} */ (desc).style.setProperty('--pool-desc-size', `${size}px`);
      }
    });
  });
  const fragment = html => {
    const template = document.createElement('template');
    template.innerHTML = richHTML(html);
    return template.content;
  };
  const markPreview = index => {
    getRoot()?.querySelectorAll('.pool-card-button').forEach(button => {
      const selected = Number(button.dataset.i) === index;
      button.classList.toggle('selected', selected);
      if (selected) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current');
    });
  };
  const paintPreview = entry => {
    const preview = getRoot()?.querySelector('#poolPreview');
    if (!preview) return;
    syncViewChildren(preview, fragment(renderPreviewHTML(entry?.card)));
    preview.setAttribute('data-card-index', String(entry?.index ?? -1));
    preview.setAttribute('data-card-id', entry?.card?.id || '');
    markPreview(entry?.index ?? -1);
  };
  const showPreview = (el, withTick = false) => {
    const i = Number(el?.dataset?.i);
    const c = getCard(i);
    const pv = document.getElementById('poolPreview');
    if (!c || !pv) return;
    if (el.classList.contains('selected') && pv.dataset.cardIndex === String(i)) return;
    paintPreview({ card:c, index:i });
    fitDescriptions();
    previewMotion(pv);
    decodeIn(pv);   // 侧栏 lg 大图变体显式解码，防 IAB 合成黑窗（网格小卡已解码不代表大尺寸变体可用，2026-09-20 走查实锤）
    if (withTick) tick();
  };
  const bindFocusPreview = () => {
    fitDescriptions();
    const grid = document.getElementById('poolGrid');
    if (!grid || grid.dataset.previewBound) return;
    grid.dataset.previewBound = '1';
    grid.addEventListener('pointerleave', () => {
      poolHoverAnchor = null;
      if (poolPreviewTimer) clearTimeout(poolPreviewTimer);
      poolPreviewTimer = null;
    });
    grid.addEventListener('focusin', (e) => {
      const card = /** @type {Element} */ (e.target).closest && /** @type {Element} */ (e.target).closest('[data-act="poolZoom"]');
      if (card) showPreview(card);
    });
  };
  // 悬停大图预览（炉石式，同卡牌库）：mouseover 因子元素冒泡重复触发，90ms 去抖
  let poolPreviewTimer = null;
  let poolHoverAnchor = null;
  const handleHover = (e) => {
    const w = /** @type {Element} */ (e.target).closest ? /** @type {Element} */ (e.target).closest('#poolGrid [data-act="poolZoom"]') : null;
    if (!isCurrent() || w === poolHoverAnchor) return;
    poolHoverAnchor = w;
    if (poolPreviewTimer) clearTimeout(poolPreviewTimer);
    poolPreviewTimer = null;
    if (!w) return;   // 移出卡面：保留当前预览不动，取消尚未执行的切换。
    const i = Number(/** @type {HTMLElement} */ (w).dataset.i);
    poolPreviewTimer = setTimeout(() => {
      poolPreviewTimer = null;
      const c = getCard(i);
      if (c && isCurrent() && w.isConnected && poolHoverAnchor === w) showPreview(w, true);
    }, 90);
  };
  const markSkinSelection = (cls, skin) => {
    document.querySelectorAll(`.cls2-skin-btn[data-cls="${cls}"]`)
      .forEach(b => { const active = /** @type {HTMLElement} */ (b).dataset.skin === skin; b.classList.toggle('sel', active); b.setAttribute('aria-pressed', String(active)); });
  };
  const refreshSelection = ({ local, content, selectedClass, direction }) => {
    const mounted = local && document.querySelector('#overlay .cls2-page');
    if (!mounted) return false;
    const nextContent = fragment(content);
    for (const selector of ['.cls2-fullart', '.cls2-panel']) {
      const current = mounted.querySelector(selector);
      const next = nextContent.querySelector(selector);
      if (current && next) {
        if (selector === '.cls2-fullart') swapPortrait(current, next, direction);
        else current.replaceWith(next);
      }
    }
    mounted.querySelectorAll('.cls2-face').forEach(button => {
      const selected = /** @type {HTMLElement} */ (button).dataset.cls === selectedClass;
      button.classList.toggle('sel', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    previewMotion(mounted.querySelector('.cls2-panel'));
    return true;
  };
  const capturePoolPreview = () => {
    const element = getRoot()?.querySelector('#poolPreview');
    return { element, id:element?.getAttribute('data-card-id'), index:Number(element?.getAttribute('data-card-index')) };
  };
  const refreshPoolSections = ({ renderGridHTML, renderFilterHTML, renderPagerHTML }) => {
    const grid = document.getElementById('poolGrid');
    if (grid) {
      const next = /** @type {HTMLElement} */ (fragment(renderGridHTML()).firstElementChild);
      grid.className = next.className;
      syncViewChildren(grid, next);
    }
    const filters = document.getElementById('poolFilters');
    if (filters) syncViewChildren(filters, fragment(renderFilterHTML()));
    const pager = document.getElementById('poolPager');
    if (pager) syncViewChildren(pager, fragment(renderPagerHTML()));
  };
  const finishPoolRefresh = ({ previewSnapshot, selectedEntry, selectedId, count }) => {
    paintPreview(selectedEntry);
    if (previewSnapshot.element && selectedEntry?.card.id !== selectedId) previewMotion(previewSnapshot.element);
    const countElement = document.getElementById('poolResultCount');
    if (countElement) countElement.textContent = String(count);
    bindFocusPreview();
  };
  const refreshSkinPortrait = ({ cls, skin, renderArtHTML, readCharacterId }) => {
    const portrait = document.querySelector('#overlay .cls2-fullart');
    const next = portrait?.cloneNode(true);
    if (next) {
      /** @type {HTMLElement} */ (next).innerHTML = `<div class="roster-art-surface">${renderArtHTML()}</div>`;
      /** @type {HTMLElement} */ (next).dataset.skin = skin;
      /** @type {HTMLElement} */ (next).dataset.character = readCharacterId();
    }
    swapPortrait(portrait, next);
    markSkinSelection(cls, skin);
  };
  return { fitDescriptions, markPreview, bindFocusPreview, handleHover,
    refreshSelection, capturePoolPreview, refreshPoolSections, finishPoolRefresh, refreshSkinPortrait };
}
