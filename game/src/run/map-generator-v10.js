import { CURRENT_ROAD_GENERATOR_VERSION } from './map-generation-rules.js';
import { buildNetworkTopology, generateSeededNetwork } from './map-generator-v8.js';

// Keep the existing landmark indices. Order the main street from entrance to exit;
// each optional stop uses a single short spur from a distinct junction.
function street(main, spurs, types, fixedRooms = []) {
  const coords = Array(main.length + spurs.length);
  const edges = main.slice(1).map((node, index) => [main[index], node]);
  main.forEach((node, column) => { coords[node] = [column, 0]; });
  spurs.forEach(([junction, node], index) => {
    coords[node] = [coords[junction][0], index % 2 === 0 ? -1 : 1];
    edges.push([junction, node]);
  });
  return { coords, edges, types, fixedRooms, exit: main.at(-1), maxX: main.length - 1 };
}

const STREETS = [
  street([0, 1, 2, 3, 4, 5], [[3, 6]],
    ['entrance', 'battle', 'event', 'battle', 'fire', 'door', 'chest']),
  street([0, 7, 1, 8, 2, 3, 4, 5, 6], [[3, 9], [4, 10]],
    ['entrance', 'battle', 'event', 'battle', 'chest', 'resource', 'door', 'event', 'shop', 'chest', 'battle']),
  street([0, 1, 10, 11, 2, 12, 3, 4, 5, 6, 14, 7, 8, 9], [[4, 13], [6, 15]],
    ['entrance', 'battle', 'event', 'fire', 'battle', 'event', 'battle', 'chest', 'chest', 'door',
      'chest', 'event', 'battle', 'chest', 'resource', 'emergencyExit'], [15]),
  street([0, 1, 2, 12, 3, 4, 5, 14, 6, 7, 8, 9, 10, 11], [[4, 13], [9, 15]],
    ['entrance', 'battle', 'chest', 'event', 'battle', 'chest', 'battle', 'resource', 'event',
      'altar', 'boss', 'extraction', 'chest', 'shop', 'battle', 'chest'], [9, 10]),
];

export function currentRoadTopology() {
  return buildNetworkTopology(STREETS);
}

export function isPinnedCurrentRoadRoom(layerIndex, nodeIndex) {
  return STREETS[layerIndex].fixedRooms.includes(nodeIndex);
}

/** @param {string | number} [seed] */
export function generateCurrentRoadMap(seed = 0) {
  return generateSeededNetwork(seed, STREETS, CURRENT_ROAD_GENERATOR_VERSION);
}
