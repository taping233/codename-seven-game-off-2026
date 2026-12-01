export {textureExtent as glowGeometry} from './texture-extent.js';

const MAX_NODES = 32;
export const hasGlowFilter = (scene,sprite) => scene.floor===2 && sprite.id==='floor2-23';

export function filterNodes(regions,unlocked) {
  const nodes=regions.slice(0,MAX_NODES);
  const points=new Float32Array(nodes.length*3);
  nodes.forEach((node,i)=>points.set([node.x,node.y,Number(unlocked.has(String(node.id)))],i*3));
  return points;
}

