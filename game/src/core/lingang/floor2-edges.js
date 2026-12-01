const particlesUrl='assets/floor2-building5-particles.png';
const structureUrl='assets/floor2-building5-structure.png';
const extension=.115;
const noFeather=[0,0];
const leftFeather=[.23,0];
const bottomFeather=[0,.29];

export const building5Textures=[particlesUrl,structureUrl];
export const isFloor2Building5=(scene,sprite)=>scene.floor===2&&sprite.url==='assets/floor2-18.png';

export function extendBuilding5(sprite){
  const rotation=sprite.rotation||0,c=Math.cos(rotation),s=Math.sin(rotation);
  function position(localX,localY){
    const x=localX*sprite.scaleX,y=localY*sprite.scaleY;
    return {x:sprite.x+x*c-y*s,y:sprite.y+x*s+y*c};
  }
  return [
    {...sprite,...position(sprite.width*extension/2,0),url:particlesUrl,width:sprite.width*(1+extension),
      uvRect:[0,0,1+extension,1],diffuseTail:extension},
    {...sprite,...position(-43.5,100),url:structureUrl,width:827,height:504},
  ];
}

export function floor2Feather(scene,sprite){
  if(scene.floor!==2)return noFeather;
  switch(sprite.url){
    case 'assets/floor2-9.png':
    case 'assets/floor2-13.png': return leftFeather;
    case 'assets/floor2-10.png': return bottomFeather;
    default: return noFeather;
  }
}
