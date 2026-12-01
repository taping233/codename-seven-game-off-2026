const birdAnchors=[.105,.698,.157,.833,.27,.847,.57,.62,.685,.333];

export function floor2Motion(scene,sprite,time){
  if(scene.floor!==2)return null;
  if(sprite.id==='floor2-11')return {effect:1,phase:time*Math.PI*2/8.5};
  if(sprite.id==='floor2-24')return {effect:3,phase:time,anchors:birdAnchors,x:sprite.x,y:sprite.y};
  return null;
}
