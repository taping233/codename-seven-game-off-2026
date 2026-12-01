// Presentation coordinates only. Logical indices, edges and save identities stay owned by the run map.
import { FIXED_NETWORK_GENERATOR_VERSION, MAIN_ROAD_GENERATOR_VERSION, CURRENT_ROAD_GENERATOR_VERSION } from '../run/map-generation-rules.js';
import { authoredLingangRoads, mainRoadControls, currentRoadControls } from './lingang-road-layout.js';

const NODE_PADDING = 90;
const southHarborAnchors = { 6: { x: 683, y: 1344 }, 4: { x: 978, y: 1456 } };

/** @typedef {{regionIds: Array<number|null>, streetPoints?: Record<number, {x:number,y:number}>,
 * anchorPoints?: Record<number, {x:number,y:number}>}} FloorPlan */

/** @type {FloorPlan[]} */
const fixedFloorPlans = [
  {
    regionIds: [4, 5, 2, 6, 3, 7, 1],
  },
  {
    regionIds: [9, 8, 3, 4, 2, 10, 11, 7, 5, 1, 6],
  },
  {
    // The west road connects to the waterfront and returns past the northeast buildings.
    regionIds: [11, 17, 15, 16, 10, 4, null, 13, 21, 22, 19, 20, 7, 12, 5, 1],
    streetPoints: { 6: { x: 1010, y: 400 } },
    // Keep the two waterfront approaches and the northeast stairs separate.
    anchorPoints: { 20: { x: 1800, y: 455 }, 5: { x: 1696, y: 208 }, 1: { x: 1157, y: 167 } },
  },
  {
    // From the northeast entrance, follow the north and west streets before the south harbor road.
    regionIds: [1, 2, 16, 14, 12, 11, 8, 9, 5, 6, 4, 10, 3, 7, 15, 13],
    anchorPoints: southHarborAnchors,
  },
];

/** @type {FloorPlan[]} */
const mainRoadFloorPlans = [
  { regionIds: [5, 4, 6, 3, 2, 1, 7] },
  { regionIds: [9, 3, 4, 10, 6, 7, 1, 2, 8, 5, 11] },
  {
    regionIds: [16, 10, 4, 21, 22, 19, 12, 20, 5, 1, 15, 11, 17, 13, null, 7],
    streetPoints: { 14: { x: 2007, y: 689 } },
    // The dock apron and the terrace stairs give each road its own approach.
    anchorPoints: { 20: { x: 1813, y: 468 }, 5: { x: 1702, y: 162 } },
  },
  { regionIds: [2, 1, 14, 12, 15, 8, 5, 6, 4, 10, 3, 7, 16, 11, 9, 13], anchorPoints: southHarborAnchors },
];

function sceneBounds(scene) {
  const frame = scene?.panoramaFrame, camera = scene?.camera;
  if (frame && camera && [frame.width, frame.height, camera.x, camera.y].every(Number.isFinite)
      && frame.width > 0 && frame.height > 0) {
    return {
      left: camera.x - frame.width / 2, right: camera.x + frame.width / 2,
      top: camera.y - frame.height / 2, bottom: camera.y + frame.height / 2,
    };
  }
  const bounds = scene?.bounds;
  if (bounds && [bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isFinite)
      && bounds.right > bounds.left && bounds.bottom > bounds.top) return bounds;
  const board = scene?.editorArtboard;
  if (board && [board.left, board.top, board.width, board.height].every(Number.isFinite)
      && board.width > 0 && board.height > 0) {
    return { left: board.left, top: board.top, right: board.left + board.width, bottom: board.top + board.height };
  }
  return null;
}

function uniqueRegions(scene, bounds) {
  const occupied = new Set();
  return (scene.regions || []).filter(region => {
    if (!region) return false;
    const key = `${region.x},${region.y}`;
    if (!Number.isFinite(region.x) || !Number.isFinite(region.y) || occupied.has(key)
        || region.x < bounds.left || region.x > bounds.right
        || region.y < bounds.top || region.y > bounds.bottom) return false;
    occupied.add(key);
    return true;
  });
}

function normalizedTargets(cells, regions, bounds) {
  const xs = cells.map(cell => cell.x), rows = cells.map(cell => cell.row);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minRow = Math.min(...rows), maxRow = Math.max(...rows);
  const left = regions.length ? Math.min(...regions.map(region => region.x)) : bounds.left;
  const right = regions.length ? Math.max(...regions.map(region => region.x)) : bounds.right;
  const top = regions.length ? Math.min(...regions.map(region => region.y)) : bounds.top;
  const bottom = regions.length ? Math.max(...regions.map(region => region.y)) : bounds.bottom;
  return cells.map(cell => ({
    x: left + (maxX === minX ? 0.5 : (cell.x - minX) / (maxX - minX)) * (right - left),
    y: top + (maxRow === minRow ? 0.5 : (cell.row - minRow) / (maxRow - minRow)) * (bottom - top),
  }));
}

function gateIndex(layer, layerIndex) {
  if (layerIndex === 3) return layer.entrances?.[0];
  return (layer.doors || []).find(door => door.toLayer > layerIndex)?.at;
}

function mainRoads(layer, layerIndex) {
  const cells = layer.logical;
  const entry = layer.entrances?.[0];
  const exit = layer.doors?.find(door => door.toLayer > layerIndex)?.at ?? layer.exit
    ?? cells.findIndex(cell => cell.def?.extraction || cell.def?.type === 'extraction');
  if (!cells[entry] || !cells[exit] || entry === exit) return new Set();
  const queue = [entry];
  const parent = new Map([[entry, null]]);
  for (let i = 0; i < queue.length && !parent.has(exit); i++) {
    const from = queue[i];
    for (const [floor, to] of cells[from].next || []) {
      if (floor !== layerIndex || !cells[to] || parent.has(to)) continue;
      parent.set(to, from);
      queue.push(to);
    }
  }
  const roads = new Set();
  if (parent.has(exit)) {
    for (let to = exit; to !== entry;) {
      const from = parent.get(to);
      roads.add(`${Math.min(from, to)},${Math.max(from, to)}`);
      to = from;
    }
  }
  return roads;
}

function authoredPositions(plan, regions, bounds) {
  const points = plan.regionIds.map((id, index) => {
    if (id === null) return plan.streetPoints?.[index];
    const region = regions.find(candidate => candidate.id === id);
    return region && (plan.anchorPoints?.[id] ?? region);
  });
  if (!points.every(point => point && point.x >= bounds.left && point.x <= bounds.right
      && point.y >= bounds.top && point.y <= bounds.bottom)) return null;
  return points.map(({ x, y }) => ({ x, y }));
}

function squaredDistance(a, b) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

// Resolve crowded neighbours in the shared display coordinates, in stable node order.
function separateCrowdedNodes(points, bounds) {
  const gap = Math.min(340, (bounds.right - bounds.left) * .115, (bounds.bottom - bounds.top) * .205);
  const limit = (value, min, max) => Math.min(max, Math.max(min, value));
  for (let pass = 0; pass < 24; pass++) {
    let adjusted = false;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      for (let j = i + 1; j < points.length; j++) {
        const b = points[j];
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance >= gap - .5) continue;
        const push = (gap - distance) / 2;
        const dx = distance ? (b.x - a.x) * push / distance : push;
        const dy = distance ? (b.y - a.y) * push / distance : 0;
        a.x = limit(a.x - dx, bounds.left, bounds.right);
        a.y = limit(a.y - dy, bounds.top, bounds.bottom);
        b.x = limit(b.x + dx, bounds.left, bounds.right);
        b.y = limit(b.y + dy, bounds.top, bounds.bottom);
        adjusted = true;
      }
    }
    if (!adjusted) break;
  }
}

// Extra legacy nodes use interior transit points, with clearance from every building anchor.
function transitPoint(target, occupied, bounds, nodeCount) {
  const width = bounds.right - bounds.left, height = bounds.bottom - bounds.top;
  const divisions = Math.max(12, nodeCount * 2);
  const clearance = Math.min(96, width / divisions, height / divisions);
  const candidates = [];
  for (let row = 1; row < divisions; row++) {
    for (let column = 1; column < divisions; column++) {
      const point = { x: bounds.left + width * column / divisions, y: bounds.top + height * row / divisions };
      const distance = Math.min(...occupied.map(other => squaredDistance(point, other)));
      candidates.push({ point, distance, cost: squaredDistance(point, target) });
    }
  }
  const clear = candidates.filter(candidate => candidate.distance >= clearance ** 2);
  // A crowded scene still receives the most widely separated remaining point.
  const choices = clear.length ? clear : candidates;
  choices.sort((a, b) => clear.length ? a.cost - b.cost || b.distance - a.distance : b.distance - a.distance || a.cost - b.cost);
  return choices[0].point;
}

function layoutLayer(layer, scene, layerIndex, bounds, plans, controls) {
  const cells = layer.logical, regions = uniqueRegions(scene, bounds);
  const layerBounds = {
    minX: bounds.left - NODE_PADDING, maxX: bounds.right + NODE_PADDING,
    minY: bounds.top - NODE_PADDING, maxY: bounds.bottom + NODE_PADDING,
    gridBounds: layer.gridBounds,
  };
  const plan = scene.floor === layerIndex + 1 ? plans?.[layerIndex] : null;
  const authored = plan?.regionIds.length === cells.length && authoredPositions(plan, regions, bounds);
  if (authored) return { positions: authored, ids: [...plan.regionIds], bounds: layerBounds, edgeControls: controls[layerIndex] };

  const targets = normalizedTargets(cells, regions, bounds);
  const positions = Array(cells.length), ids = Array(cells.length).fill(null);
  const usedRegions = new Set();
  const entrance = regions.findIndex(region => region.floorEntrance);
  const gate = gateIndex(layer, layerIndex);
  const assign = (nodeIndex, regionIndex) => {
    const region = regions[regionIndex];
    positions[nodeIndex] = { x: region.x, y: region.y };
    ids[nodeIndex] = region.id;
    usedRegions.add(regionIndex);
  };
  if (entrance >= 0 && Number.isInteger(gate) && cells[gate]) assign(gate, entrance);

  // Pick closest normalized-grid/building pairs globally, with stable index ties.
  const pairs = [];
  cells.forEach((_, nodeIndex) => regions.forEach((region, regionIndex) => {
    pairs.push({ nodeIndex, regionIndex, cost: squaredDistance(targets[nodeIndex], region) });
  }));
  pairs.sort((a, b) => a.cost - b.cost || a.nodeIndex - b.nodeIndex || a.regionIndex - b.regionIndex);
  for (const pair of pairs) {
    if (!positions[pair.nodeIndex] && !usedRegions.has(pair.regionIndex)) assign(pair.nodeIndex, pair.regionIndex);
  }
  const occupied = regions.map(region => ({ x: region.x, y: region.y }));
  cells.forEach((_, nodeIndex) => {
    if (positions[nodeIndex]) return;
    const point = transitPoint(targets[nodeIndex], occupied, bounds, cells.length);
    positions[nodeIndex] = point;
    occupied.push(point);
  });
  return { positions, ids, bounds: layerBounds, edgeControls: undefined };
}

/** Build deterministic scene coordinates for both new maps and restored snapshots.
 * @param {number|boolean} [generatorVersion]
 */
export function createLingangMapLayout(layerData, scenes, generatorVersion = false) {
  if (!Array.isArray(layerData) || !layerData.length || !Array.isArray(scenes)) return null;
  const sourceLayers = Array.from(layerData);
  const bounds = sourceLayers.map((_, index) => sceneBounds(scenes[index]));
  const valid = sourceLayers.every((layer, index) => bounds[index] && Array.isArray(scenes[index]?.regions)
    && Array.isArray(layer?.logical) && layer.logical.length
    && Array.from(layer.logical).every(cell => cell && Number.isFinite(cell.x) && Number.isFinite(cell.row)));
  if (!valid) return null;
  const current = generatorVersion === CURRENT_ROAD_GENERATOR_VERSION;
  const main = current || generatorVersion === MAIN_ROAD_GENERATOR_VERSION;
  const fixed = generatorVersion === true || generatorVersion === FIXED_NETWORK_GENERATOR_VERSION;
  const plans = main ? mainRoadFloorPlans : fixed ? fixedFloorPlans : null;
  const controls = current ? currentRoadControls : main ? mainRoadControls : authoredLingangRoads;
  const layers = sourceLayers.map((layer, index) => {
    const scene = scenes[index];
    const layout = layoutLayer(layer, scene, index, bounds[index], plans, controls);
    if (scene.panoramaFrame) separateCrowdedNodes(layout.positions, bounds[index]);
    return layout;
  });
  return { nodePos: layers.map(layer => layer.positions), layerBounds: layers.map(layer => layer.bounds),
    regionIds: layers.map(layer => layer.ids), edgeControls: layers.map(layer => layer.edgeControls),
    mainRoads: sourceLayers.map(mainRoads) };
}
