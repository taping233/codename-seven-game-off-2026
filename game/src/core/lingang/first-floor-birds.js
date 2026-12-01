const originalBirds='assets/map-nov14-f6ea50acbd-6-312220dae7d9.png';
export const restoredBirds='assets/first-floor-restored-birds.png';
const extraLeft=116;
const birdWidth=1569;
const birdAnchors = [.055,.48,.718,.784,.889,.523,.838,.735]
  .map((value,index)=>index%2?value:(value*birdWidth+extraLeft)/(birdWidth+extraLeft));
export const hasFirstFloorBirds=sprite=>sprite.url===originalBirds;

export function restoredBirdSprite(sprite){
  const angle=sprite.rotation||0;
  const offset=-extraLeft/2*sprite.scaleX;
  return {...sprite,url:restoredBirds,width:birdWidth+extraLeft,
    x:sprite.x+offset*Math.cos(angle),y:sprite.y+offset*Math.sin(angle)};
}

export function firstFloorBirdMotion(scene,sprite,time){
  if(scene.floor!==1||sprite.url!==restoredBirds)return null;
  return {effect:3,phase:time,anchors:birdAnchors,x:sprite.x,y:sprite.y};
}
