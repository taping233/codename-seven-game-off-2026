import '../../css/selection-state-motion.css';
import { retargetVisual, clearVisual } from './target-motion.js';

const definitions = [
  { group: '.bag-rail', item: '.bag-rz', selected: '.bag-rz.on', kind: 'zone' },
  { group: '.bag-tools', item: '.bag-pill', selected: '.bag-pill.on', kind: 'filter' },
  { group: '.settings-nav', item: '.settings-tab', selected: '.settings-tab[aria-selected="true"]', kind: 'settings' },
  { group: '.bg-nav', item: '.bg-nav-item', selected: '.bg-nav-item[aria-current="step"]', kind: 'guide', tint:'206,182,107' },
  { group: '.ag-filters', item: '[data-gallery-filter]', selected: '[data-gallery-filter][aria-pressed="true"]', kind: 'achievement-filter', tint:'255,198,11' },
  { group: '.ag-view', item: '[data-gallery-view]', selected: '[data-gallery-view][aria-pressed="true"]', kind: 'achievement-view', tint:'57,61,57' },
];
const groupSelector = definitions.map(({ group }) => group).join(',');
const installations = new WeakMap();

// One decorative plate per retained control group; business selection stays synchronous.
export function installSelectionStateMotion(root = document.body) {
  if (!root) return () => {};
  if (installations.has(root)) return installations.get(root);
  const groups = new Map();
  const dirty = new Set();
  let frame = 0;
  let disposed = false;
  let membershipDirty = true;
  const schedule = () => {
    if (!disposed && !frame) frame = requestAnimationFrame(update);
  };
  const invalidate = group => { dirty.add(group); schedule(); };
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const { target } of entries) {
      const group = target.closest(groupSelector);
      if (group && groups.has(group)) invalidate(group);
    }
  }) : null;
  function release(group, state) {
    clearVisual(state.plate);
    state.plate.remove();
    delete group.dataset.selectionMotion;
    delete group.dataset.selectionMotionReady;
    resize?.unobserve(group);
    for (const item of state.items) resize?.unobserve(item);
    groups.delete(group);
    dirty.delete(group);
  }
  function update() {
    frame = 0;
    if (disposed) return;
    if (membershipDirty) refreshMembership();
    const measurements = [];
    for (const group of dirty) {
      const state = groups.get(group);
      if (!state) continue;
      const { definition } = state;
      const selected = group.querySelector(definition.selected);
      const bounds = group.getBoundingClientRect();
      const rect = selected?.getBoundingClientRect();
      const visible = rect && rect.width > 0 && rect.height > 0 && bounds.width > 0 && bounds.height > 0;
      if (!visible) {
        measurements.push({ group, state, target: null, signature: 'hidden' });
        continue;
      }
      // Rectangles include ancestor page scaling; animation coordinates belong to the group.
      const scaleX = group.offsetWidth ? bounds.width / group.offsetWidth : 1;
      const scaleY = group.offsetHeight ? bounds.height / group.offsetHeight : 1;
      const tint = definition.tint || (definition.kind === 'settings'
        ? getComputedStyle(selected).getPropertyValue('--settings-category-tint').trim() || '204,181,139'
        : '108,155,169');
      const target = {
        x: (rect.left - bounds.left) / scaleX + group.scrollLeft - group.clientLeft,
        y: (rect.top - bounds.top) / scaleY + group.scrollTop - group.clientTop,
        width: rect.width / scaleX, height: rect.height / scaleY,
        color: `rgb(${tint})`, opacity: 1,
      };
      measurements.push({ group, state, target, signature: JSON.stringify(target) });
    }
    dirty.clear();
    // Measure all affected groups before changing any plate or inherited styling.
    for (const { group, state, target, signature } of measurements) {
      if (state.signature === signature) continue;
      state.signature = signature;
      if (target) {
        retargetVisual(state.plate, target, state.ready ? {} : { duration: 0 });
        state.ready = true;
        group.dataset.selectionMotionReady = '';
      } else {
        retargetVisual(state.plate, { opacity: 0 });
        state.ready = false;
        delete group.dataset.selectionMotionReady;
      }
    }
  }
  function refreshMembership() {
    membershipDirty = false;
    for (const [group, state] of groups) {
      if (!root.contains(group) || !group.matches(state.definition.group)) release(group, state);
    }
    for (const definition of definitions) {
      const candidates = [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(definition.group))];
      if (root.matches?.(definition.group)) candidates.unshift(root);
      for (const group of candidates) {
        let state = groups.get(group);
        if (!state) {
          const plate = document.createElement('span');
          plate.className = 'selection-state-plate';
          plate.setAttribute('aria-hidden', 'true');
          group.dataset.selectionMotion = definition.kind;
          group.append(plate);
          state = { plate, definition, signature: '', ready: false, items: new Set() };
          groups.set(group, state);
          resize?.observe(group);
          dirty.add(group);
        }
        const items = new Set(group.querySelectorAll(definition.item));
        for (const item of state.items) if (!items.has(item)) {
          resize?.unobserve(item);
          dirty.add(group);
        }
        for (const item of items) if (!state.items.has(item)) {
          resize?.observe(item);
          dirty.add(group);
        }
        state.items = items;
      }
    }
  }
  const containsGroup = node => node instanceof Element
    && (node.matches(groupSelector) || node.querySelector(groupSelector));
  const observer = new MutationObserver(records => {
    for (const record of records) {
      const target = record.target;
      if (record.type === 'childList') {
        if ([...record.addedNodes, ...record.removedNodes].some(containsGroup)) membershipDirty = true;
        if (target instanceof Element && target.closest(groupSelector)) membershipDirty = true;
      } else if (record.attributeName === 'class' && target instanceof Element && target.matches(groupSelector)) {
        membershipDirty = true;
      }
      for (const [group, state] of groups) {
        if (record.type === 'childList') {
          if (!root.contains(group)) membershipDirty = true;
          if (group === target || group.contains(target)) dirty.add(group);
        } else if (record.attributeName === 'class' || record.attributeName === 'hidden') {
          if (target.contains(group) || state.items.has(target)) dirty.add(group);
          if (record.attributeName === 'class' && target instanceof Element
            && (target === group || (group.contains(target) && target.matches(state.definition.item)) || state.items.has(target))) {
            membershipDirty = true;
          }
        } else if (state.items.has(target)) dirty.add(group);
      }
    }
    if (membershipDirty || dirty.size) schedule();
  });
  observer.observe(root, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['class', 'aria-selected', 'aria-pressed', 'aria-current', 'hidden'] });
  const resizeAll = () => { for (const group of groups.keys()) invalidate(group); };
  const onScroll = event => {
    for (const group of groups.keys()) if (event.target === group) invalidate(group);
  };
  window.addEventListener('resize', resizeAll);
  root.addEventListener('scroll', onScroll, true);
  const dispose = () => {
    disposed = true;
    observer.disconnect();
    resize?.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', resizeAll);
    root.removeEventListener('scroll', onScroll, true);
    for (const [group, state] of groups) release(group, state);
    installations.delete(root);
  };
  installations.set(root, dispose);
  update();
  return dispose;
}
