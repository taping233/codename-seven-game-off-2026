// New expedition adapter is separate so the 3/9 and 6/9 public adapters remain frozen.
import { generateExplorationMap } from './map-generator-v7.js';
import { generateFixedNetworkMap } from './map-generator-v8.js';
import { generateMainRoadMap } from './map-generator-v9.js';
import { generateCurrentRoadMap } from './map-generator-v10.js';
import { createCurrentLayeredMap } from './layeredMap.js';

function adaptExplorationMap(generated,seed){
  // Display names/colours belong to the existing layer presentation; never reuse its roads.
  const presentation=createCurrentLayeredMap(seed);
  return generated.layers.map((layer,li)=>({
    id:presentation[li].id,name:presentation[li].name,nameEn:presentation[li].nameEn,color:presentation[li].color,
    generatorVersion:generated.generatorVersion,layoutVersion:generated.layoutVersion,gridBounds:layer.gridBounds,
    nodes:layer.nodes,entrances:[layer.entry],entranceNames:[layer.nodes[layer.entry].name],
    doors:layer.doors||[],altarEntrances:layer.altarEntrances||[],exit:layer.exit,
    logical:layer.nodes.map(n=>({grid:[],fire:n.type==='fire',oldIdx:n.idx,
      def:{type:n.type,name:n.name,extraction:n.extraction},id:n.id,row:n.row,x:n.x,next:n.next})),
  }));
}

export function createExplorationLayeredMap(seed=0){
  return adaptExplorationMap(generateExplorationMap(seed),seed);
}

/** @param {string | number} [seed] */
export function createFixedNetworkLayeredMap(seed=0){
  return adaptExplorationMap(generateFixedNetworkMap(seed),seed);
}

/** @param {string | number} [seed] */
export function createMainRoadLayeredMap(seed=0){
  return adaptExplorationMap(generateMainRoadMap(seed),seed);
}

/** @param {string | number} [seed] */
export function createCurrentRoadLayeredMap(seed=0){
  return adaptExplorationMap(generateCurrentRoadMap(seed),seed);
}
