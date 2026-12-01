import { MAIN_ROAD_GENERATOR_VERSION } from './map-generation-rules.js';
import { buildNetworkTopology, generateSeededNetwork } from './map-generator-v8.js';

// Main-road indices run from entrance to exit. Each spur adds one room at its junction.
function roadWithSpurs(exit, junctions, types, fixedRooms = []) {
  const coords = Array.from({ length: exit + 1 }, (_, index) => [index, 0]);
  const edges = Array.from({ length: exit }, (_, index) => [index, index + 1]);
  junctions.forEach((junction, index) => {
    edges.push([junction, coords.length]);
    coords.push([junction, index % 2 === 0 ? -1 : 1]);
  });
  return { coords, edges, types, fixedRooms, exit, maxX: exit };
}

// Fixed room indices tie story facilities to their actual landmark.
const TEMPLATE = [
  roadWithSpurs(5, [3],
    ['entrance', 'battle', 'event', 'battle', 'fire', 'door', 'chest']),
  roadWithSpurs(6, [1, 2, 3, 4],
    ['entrance', 'battle', 'event', 'battle', 'chest', 'resource', 'door', 'event', 'chest', 'shop', 'battle']),
  roadWithSpurs(9, [1, 2, 3, 4, 5, 6],
    ['entrance', 'battle', 'event', 'fire', 'battle', 'event', 'battle', 'chest', 'chest', 'door',
      'chest', 'event', 'chest', 'battle', 'resource', 'emergencyExit'], [15]),
  roadWithSpurs(11, [2, 4, 5, 9],
    ['entrance', 'battle', 'chest', 'event', 'battle', 'chest', 'battle', 'resource', 'event',
      'altar', 'boss', 'extraction', 'chest', 'shop', 'battle', 'chest'], [9, 10]),
];

export function mainRoadTopology() {
  return buildNetworkTopology(TEMPLATE);
}

export function isPinnedMainRoadRoom(layerIndex, nodeIndex) {
  return TEMPLATE[layerIndex].fixedRooms.includes(nodeIndex);
}

/** @param {string | number} [seed] */
export function generateMainRoadMap(seed = 0) {
  return generateSeededNetwork(seed, TEMPLATE, MAIN_ROAD_GENERATOR_VERSION);
}
