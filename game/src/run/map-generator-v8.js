// 8/9 freezes the verified exploration-fallback-1025 roads. Only room content uses the run seed.
import { hashSeed, nextRandom } from '../core/random-core.js';
import { FIXED_NETWORK_GENERATOR_VERSION, CURRENT_LAYOUT_VERSION, MAP_TYPE_BUDGETS,
  validateCurrentGeneratedMap } from './map-generation-rules.js';

export const MAX_FIXED_NETWORK_ASSIGNMENT_ATTEMPTS = 512;
const NAMES = { battle: '战斗', event: '事件', fire: '火堆', chest: '搜刮点', shop: '补给站',
  emergencyExit: '紧急撤离点', altar: '祭坛', boss: '首脑', resource: '物资格' };
// Coordinates, undirected edges and exits are literal data, independent of all historical generators.
// Baseline types provide a legal bounded fallback under the same final quality gate.
const TEMPLATE = [
  {
    coords: [[0,-1],[0,-2],[1,-2],[1,-1],[2,-1],[2,0],[3,0]],
    types: ['entrance','event','fire','battle','battle','chest','door'],
    edges: [[0,1],[0,3],[2,3],[3,4],[4,5],[5,6]], exit: 6, maxX: 3,
  },
  {
    coords: [[0,-1],[0,0],[1,0],[2,1],[2,0],[3,0],[3,-1],[4,-1],[4,-2],[5,-2],[3,-2]],
    types: ['entrance','event','battle','chest','resource','event','battle','shop','battle','door','chest'],
    edges: [[0,1],[1,2],[2,4],[3,4],[4,5],[5,6],[6,10],[7,8],[8,9],[8,10]], exit: 9, maxX: 5,
  },
  {
    coords: [[0,-1],[0,0],[1,-1],[2,-1],[2,0],[3,0],[3,-1],[4,-1],[4,0],[5,0],[5,1],[6,1],[6,0],[7,0],[7,1],[8,1]],
    types: ['entrance','event','battle','event','chest','event','battle','resource','battle','fire','battle','chest','chest','chest','emergencyExit','door'],
    edges: [[0,1],[0,2],[2,3],[3,4],[3,6],[4,5],[5,8],[7,8],[8,9],[9,10],[10,11],[11,12],[11,14],[12,13],[14,15]], exit: 15, maxX: 8,
  },
  {
    coords: [[0,0],[0,1],[1,1],[1,0],[2,0],[2,-1],[3,-1],[3,-2],[4,-2],[5,-2],[5,-1],[6,-1],[6,0],[7,0],[4,-1],[7,-1]],
    types: ['entrance','chest','event','chest','shop','battle','event','battle','chest','battle','chest','altar','resource','extraction','battle','boss'],
    edges: [[0,1],[0,3],[2,3],[3,4],[4,5],[5,6],[6,7],[6,14],[8,14],[9,10],[10,11],[10,14],[11,12],[11,15],[12,13]], exit: 13, maxX: 7,
  },
];

function nodeName(type, li) {
  if (type === 'entrance') return li === 0 ? '外围入口' : `第${li + 1}层入口`;
  if (type === 'door') return `通往第${li + 2}层`;
  if (type === 'extraction') return '终局撤离点';
  return `${li + 1}层·${NAMES[type]}`;
}

/** Fresh topology data for generation and snapshot validation; never runs a seeded generator. */
export function fixedNetworkTopology() {
  return buildNetworkTopology(TEMPLATE);
}

export function buildNetworkTopology(blueprint) {
  const layers = blueprint.map((template, li) => ({
    entry: 0, exit: template.exit,
    gridBounds: { minX: 0, maxX: template.maxX, minRow: -3, maxRow: 3 },
    doors: li < 3 ? [{ pair: `p${li + 1}`, at: template.exit, toLayer: li + 1, arriveAt: 0, exit: false }] : [],
    altarEntrances: [],
    nodes: template.coords.map(([x, row], idx) => ({
      id: `L${li + 1}_N${idx + 1}`, li, idx, x, row, type: template.types[idx],
      name: nodeName(template.types[idx], li), next: [], extraction: false,
    })),
  }));
  layers.forEach((layer, li) => {
    blueprint[li].edges.forEach(([a, b]) => {
      layer.nodes[a].next.push([li, b]);
      layer.nodes[b].next.push([li, a]);
    });
    if (li < 3) {
      layer.nodes[layer.exit].next.push([li + 1, 0]);
      layers[li + 1].nodes[0].next.push([li, layer.exit]);
    }
  });
  return layers;
}

function randomFor(seed) {
  let state = hashSeed(seed) || 0x9e3779b9;
  return () => { const step = nextRandom(state); state = step.state; return step.value; };
}

function shuffled(values, random) {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const quality = layers => validateCurrentGeneratedMap(layers, MAP_TYPE_BUDGETS, true, true);

/** @param {string | number} [seed] */
export function generateFixedNetworkMap(seed = 0) {
  return generateSeededNetwork(seed, TEMPLATE, FIXED_NETWORK_GENERATOR_VERSION);
}

export function generateSeededNetwork(seed, blueprint, generatorVersion) {
  const layers = buildNetworkTopology(blueprint);
  const version = `${generatorVersion}/${CURRENT_LAYOUT_VERSION}`;
  const baseline = quality(layers);
  if (!baseline.ok) throw new Error(`${version} 固定路网基准无效：${baseline.issues.join('，')}`);
  let attempts = 0, fallback = false;
  layers.forEach((layer, li) => {
    const random = randomFor(`${seed}:fixed-network:layer:${li}`);
    const { types: baselineTypes, fixedRooms = [] } = blueprint[li];
    const variableRooms = layer.nodes.filter(node =>
      node.idx !== layer.entry && node.idx !== layer.exit && !fixedRooms.includes(node.idx));
    const bag = Object.entries(MAP_TYPE_BUDGETS[li])
      .filter(([type]) => !['entrance', 'door', 'extraction'].includes(type))
      .flatMap(([type, count]) => Array(count - fixedRooms.filter(idx => baselineTypes[idx] === type).length).fill(type));
    let accepted = false;
    for (let attempt = 1; attempt <= MAX_FIXED_NETWORK_ASSIGNMENT_ATTEMPTS; attempt++) {
      const types = shuffled(bag, random);
      variableRooms.forEach((node, idx) => { node.type = types[idx]; node.name = nodeName(node.type, li); });
      attempts = Math.max(attempts, attempt);
      if (quality(layers).ok) { accepted = true; break; }
    }
    if (!accepted) {
      fallback = true;
      variableRooms.forEach(node => { node.type = baselineTypes[node.idx]; node.name = nodeName(node.type, li); });
    }
  });
  const result = quality(layers);
  if (!result.ok) throw new Error(`${version} 固定路网内容分配失败：${result.issues.join('，')}`);
  return { seed, generatorVersion, layoutVersion: CURRENT_LAYOUT_VERSION,
    layers, generation: { attempts, fallback } };
}
