// 成就页内部反馈独立于整页入场；不修改筛选结果、奖章状态或奖励。
import { rect } from './ui-scale.js';
import { trackLinkedAnimation } from './home-linked-interactions.js';
import { motionTiming, motionEasing, motionReduced as reduced } from './motion-presets.js';

export function createAchievementMotion(root) {
  const scroll = /** @type {HTMLElement} */ (root.querySelector('.ag-scroll'));
  const grid = /** @type {HTMLElement} */ (root.querySelector('.ag-grid'));
  const empty = /** @type {HTMLElement} */ (root.querySelector('.ag-empty'));
  let listAnimation = null;
  let source = null;
  let tileAnimations = [];
  let categoryAnimation = null;
  let categoryMarker = null;
  const categoryNav = /** @type {HTMLElement} */ (root.querySelector('.ag-categories'));
  const categoryButtons = [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-gallery-category]'))];
  let categoryIndex = Math.max(0, categoryButtons.findIndex(button => button.getAttribute('aria-pressed') === 'true'));

  const animate = (el, frames, options) => {
    if (!el?.isConnected || reduced() || typeof el.animate !== 'function') return null;
    return trackLinkedAnimation(el.animate(frames, { easing: motionEasing.enter, fill: 'backwards', ...options }));
  };
  const settleEntry = () => {
    /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-surface-role]')).forEach(el => {
      el.getAnimations?.().forEach(animation => {
        if (animation.effect && 'target' in animation.effect && animation.effect.target === el && 'animationName' in animation) animation.cancel();
      });
    });
  };
  const cancelTiles = () => {
    tileAnimations.forEach(animation => animation?.cancel());
    tileAnimations = [];
  };
  const revealTiles = (initial = false, direction = 1) => {
    if (!grid?.isConnected || reduced()) return;
    const edge = rect(scroll);
    const visible = [];
    for (const tile of /** @type {NodeListOf<HTMLElement>} */ (grid.querySelectorAll('[data-gallery-item]'))) {
      if (tile.hidden) continue;
      const bounds = rect(tile);
      if (bounds.top + bounds.height > edge.top && bounds.top < edge.top + edge.height) {
        visible.push({ tile, bounds });
        if (visible.length === 12) break;
      }
    }
    let row = -1, rowTop = -Infinity, column = 0;
    tileAnimations = visible.map(({ tile, bounds }) => {
      if (Math.abs(bounds.top - rowTop) > 3) { row++; rowTop = bounds.top; column = 0; }
      const delay = Math.min(row * 18 + column++ * 10, 88);
      return animate(tile, [
        { opacity: initial ? .42 : .7, transform: initial ? 'translateY(7px)' : `translateX(${direction * 6}px)` },
        { opacity: 1, transform: 'none' },
      ], { duration: motionTiming.change, delay });
    });
  };
  const moveCategory = () => {
    const next = Math.max(0, categoryButtons.findIndex(button => button.getAttribute('aria-pressed') === 'true'));
    const direction = next >= categoryIndex ? 1 : -1;
    const previous = categoryButtons[categoryIndex];
    const selected = categoryButtons[next];
    const movingRect = categoryMarker?.isConnected ? rect(categoryMarker) : null;
    categoryIndex = next;
    categoryAnimation?.cancel();
    categoryMarker?.remove();
    if (reduced() || !previous || !selected || previous === selected) return direction;
    const oldRect = movingRect || rect(previous), newRect = rect(selected), parent = rect(categoryNav);
    const marker = document.createElement('i');
    marker.className = 'ag-category-marker';
    marker.setAttribute('aria-hidden', 'true');
    Object.assign(marker.style, { left: `${newRect.left - parent.left + categoryNav.scrollLeft}px`, top: `${newRect.top - parent.top}px`, width: `${newRect.width}px`, height: `${newRect.height}px` });
    categoryNav.appendChild(marker);
    categoryMarker = marker;
    categoryAnimation = animate(marker, [
      { transform: `translate(${oldRect.left - newRect.left}px,${oldRect.top - newRect.top}px)`, opacity: .7 },
      { transform: 'none', opacity: 1 },
    ], { duration: motionTiming.change });
    if (categoryAnimation) categoryAnimation.finished.then(() => marker.remove()).catch(() => marker.remove());
    else marker.remove();
    return direction;
  };
  const revealList = (kind = 'category') => {
    settleEntry();
    cancelTiles();
    if (kind === 'search') {
      listAnimation?.cancel();
      listAnimation = null;
      return;
    }
    const target = empty.hidden ? grid : empty;
    const showTiles = empty.hidden && (kind === 'category' || kind === 'reset');
    const currentOpacity = !showTiles && listAnimation && target?.isConnected ? Number(getComputedStyle(target).opacity) : 1;
    listAnimation?.cancel();
    const category = kind === 'category';
    if (category || kind === 'reset') {
      const direction = moveCategory();
      if (showTiles) { listAnimation = null; revealTiles(false, direction); return; }
    }
    const startOpacity = Math.min(currentOpacity, category ? .65 : .86);
    listAnimation = animate(target, [
      { opacity: startOpacity, transform: `translateY(${category ? 4 : 0}px)` },
      { opacity: 1, transform: 'none' },
    ], { duration: category ? motionTiming.change : motionTiming.feedback });
  };
  const captureAnchor = () => {
    settleEntry();
    cancelTiles();
    listAnimation?.cancel();
    listAnimation = null;
    const edge = rect(scroll);
    const tiles = /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-gallery-item]'));
    for (const [index, tile] of tiles.entries()) {
      if (tile.hidden) continue;
      const bounds = rect(tile);
      if (bounds.top + bounds.height > edge.top && bounds.top < edge.top + edge.height) {
        return { tile, index, offset: bounds.top - edge.top };
      }
    }
    return null;
  };
  const restoreAnchor = anchor => {
    if (!anchor?.tile.isConnected) return;
    let target = anchor.tile;
    if (target.hidden) {
      const tiles = /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-gallery-item]'));
      target = null;
      for (let index = anchor.index; index < tiles.length && !target; index++) {
        if (!tiles[index].hidden) target = tiles[index];
      }
      for (let index = Math.min(anchor.index, tiles.length) - 1; index >= 0 && !target; index--) {
        if (!tiles[index].hidden) target = tiles[index];
      }
    }
    if (!target) return;
    scroll.scrollTop += rect(target).top - rect(scroll).top - (target === anchor.tile ? anchor.offset : 0);
  };
  const openDetail = tile => {
    source?.classList.remove('is-detail-source');
    source = tile;
    source.classList.add('is-detail-source');
  };
  const closeDetail = finish => {
    source?.classList.remove('is-detail-source');
    source = null;
    finish();
  };
  const enterGallery = () => {
    cancelTiles();
    revealTiles(true);
    animate(/** @type {HTMLElement} */ (root.querySelector('.ag-progress > span')), [
      { transform: 'scaleX(0)' }, { transform: 'scaleX(1)' },
    ], { duration: motionTiming.pageEnter, delay: motionTiming.stagger * 3 });
    animate(/** @type {HTMLElement} */ (root.querySelector('.ag-total')), [
      { opacity: .55, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' },
    ], { duration: motionTiming.change });
  };
  return { enterGallery, revealList, captureAnchor, restoreAnchor, openDetail, closeDetail };
}
