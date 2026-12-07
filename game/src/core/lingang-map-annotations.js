import '../../css/lingang-map-annotations.css';
import { uiText } from '../ui/game-language.js';

const views = new WeakMap();
const gap = 5;
const overlaps = (a, b) => a.x < b.x + b.width + gap && a.x + a.width + gap > b.x &&
  a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;

export function layoutLingangAnnotations(candidates, { width, height, overview, reserved = [] }) {
  const blocked = [...reserved, ...candidates.map(node => ({ x:node.x - 22, y:node.y - 23, width:44, height:46 }))];
  const labels = [], clusters = [], omitted = [];
  function place(node, labelWidth) {
    const labelHeight = 22;
    const positions = [[node.x - labelWidth / 2, node.y + 29], [node.x - labelWidth / 2, node.y - 51],
      [node.x + 29, node.y - labelHeight / 2], [node.x - labelWidth - 29, node.y - labelHeight / 2]];
    if (node.priority >= 2) {
      positions.push([node.x - labelWidth / 2, node.y + 46], [node.x - labelWidth / 2, node.y - 68],
        [node.x + 47, node.y - labelHeight / 2], [node.x - labelWidth - 47, node.y - labelHeight / 2]);
    }
    for (const [x, y] of positions) {
      const rect = { x, y, width:labelWidth, height:labelHeight };
      if (x < 8 || y < 8 || x + labelWidth > width - 8 || y + labelHeight > height - 8) continue;
      if (!blocked.some(other => overlaps(rect, other))) {
        blocked.push(rect);
        return rect;
      }
    }
    return null;
  }
  const sorted = [...candidates].sort((a,b) => b.priority - a.priority || a.idx - b.idx);
  for (const node of sorted) {
    const rect = place(node, Math.min(170, node.labelWidth + 16));
    if (rect) labels.push({ ...node, rect });
    else if (overview && node.priority <= 1) omitted.push(node);
  }
  const groups = [];
  for (const node of omitted) {
    const group = groups.find(group => Math.hypot(group[0].x - node.x, group[0].y - node.y) <= 125);
    if (group) group.push(node);
    else groups.push([node]);
  }
  for (const members of groups) {
    if (members.length < 2) continue;
    const center = {
      x: members.reduce((total,node) => total + node.x, 0) / members.length,
      y: members.reduce((total,node) => total + node.y, 0) / members.length,
    };
    const rect = place({ ...center, priority:2 }, 37);
    if (rect) clusters.push({ members, rect });
  }
  return { labels, clusters };
}

/** Reuse collision layout while the camera, labels and loaded font are stable. */
export function createLingangAnnotationLayout() {
  const measuredWidths = new Map();
  let previousFont, previousReady, previous;
  return (ctx, candidates, width, height, overview) => {
    const fonts = document.fonts;
    const ready = fonts?.status === 'loaded' ? fonts.ready : null;
    if (!ready || previousReady !== ready || previousFont !== ctx.font) {
      measuredWidths.clear();
      previous = null;
      previousReady = ready;
      previousFont = ctx.font;
    }
    if (previous && previous.width === width && previous.height === height && previous.overview === overview &&
        previous.candidates.length === candidates.length && previous.candidates.every((old, i) => {
          const node = candidates[i];
          return old.li === node.li && old.idx === node.idx && old.name === node.name && old.key === node.key && old.direct === node.direct &&
            old.x === node.x && old.y === node.y && old.priority === node.priority && old.opacity === node.opacity;
        })) return previous.layout;
    const measured = candidates.map(node => {
      let labelWidth = measuredWidths.get(node.name);
      if (labelWidth === undefined) {
        labelWidth = ctx.measureText(node.name).width;
        if (measuredWidths.size >= 64) measuredWidths.clear();
        measuredWidths.set(node.name, labelWidth);
      }
      return { ...node, labelWidth };
    });
    const header = Math.min(height * .19, width * .105);
    const reserved = [{ x:0, y:0, width:width * .24, height:header },
      { x:width * .75, y:0, width:width * .25, height:header }];
    const layout = layoutLingangAnnotations(measured, { width, height, overview, reserved });
    previous = { width, height, overview, candidates:measured, layout };
    return layout;
  };
}

export function showLingangNodeClusters(viewport, game, clusters) {
  if (!viewport) return;
  let view = views.get(viewport);
  const run = game?.discoveredPairs || game?.layerData;
  if (!clusters.length || (view && (view.run !== run || view.layer !== game.layerIdx))) {
    view?.root.remove();
    views.delete(viewport);
    view = null;
  }
  if (!clusters.length) return;
  const { viewW, viewH } = game.cam;
  if (view?.clusters === clusters && view.viewW === viewW && view.viewH === viewH) return;
  if (!view) {
    const root = viewport.ownerDocument.createElement('div');
    root.className = 'lg-map-clusters';
    viewport.append(root);
    views.set(viewport, view = { root, run, layer:game.layerIdx, entries:new Map() });
  }
  view.clusters = clusters;
  view.viewW = viewW;
  view.viewH = viewH;
  const active = new Set();
  for (const { members, rect } of clusters) {
    const key = members.map(node => node.idx).join(',');
    active.add(key);
    let element = view.entries.get(key);
    if (!element) {
      const doc = viewport.ownerDocument;
      element = doc.createElement('details');
      const button = doc.createElement('summary');
      button.textContent = `+${members.length}`;
      const list = doc.createElement('ul');
      for (const node of members) {
        const item = doc.createElement('li');
        const choice = doc.createElement('button');
        choice.type = 'button';
        choice.addEventListener('click', () => {
          element.open = false;
          viewport.dispatchEvent(new CustomEvent('sdt:map-action', {
            detail:{ action:'preview-cluster-node', target:{ li:node.li, idx:node.idx }, run },
          }));
        });
        item.append(choice);
        list.append(item);
      }
      element.append(button, list);
      element.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !element.open) return;
        event.preventDefault(); event.stopPropagation();
        element.open = false;
        button.focus();
      });
      view.entries.set(key, element);
      view.root.append(element);
    }
    const summary = element.querySelector('summary');
    const label = uiText(`查看 ${members.length} 个相邻地点`, `View ${members.length} nearby locations`);
    if (summary.getAttribute('aria-label') !== label) summary.setAttribute('aria-label', label);
    element.querySelectorAll('li button').forEach((choice, index) => {
      const name = members[index].name;
      if (choice.textContent !== name) choice.textContent = name;
    });
    element.style.left = `${(rect.x + rect.width / 2) / viewW * 100}%`;
    element.style.top = `${(rect.y + rect.height / 2) / viewH * 100}%`;
    const opacity = Math.max(...members.map(node => node.opacity ?? 1));
    element.style.opacity = String(opacity);
    element.inert = opacity < .1;
    element.classList.toggle('lg-cluster-align-right', rect.x > viewW * .72);
    element.classList.toggle('lg-cluster-open-up', rect.y > viewH * .63);
  }
  for (const [key, element] of view.entries) {
    if (!active.has(key)) { element.remove(); view.entries.delete(key); }
  }
}
