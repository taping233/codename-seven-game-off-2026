export function textureExtent(sprite,artboard){
  const w=sprite.width*sprite.scaleX,h=sprite.height*sprite.scaleY;
  if(!artboard||w<=0||h<=0)return null;
  const angle=sprite.rotation||0,c=Math.cos(angle),s=Math.sin(angle);
  let left=-w/2,right=w/2,top=-h/2,bottom=h/2;
  for(const x of [artboard.left,artboard.left+artboard.width]){
    for(const y of [artboard.top,artboard.top+artboard.height]){
      const dx=x-sprite.x,dy=y-sprite.y,localX=dx*c+dy*s,localY=dy*c-dx*s;
      left=Math.min(left,localX);right=Math.max(right,localX);
      top=Math.min(top,localY);bottom=Math.max(bottom,localY);
    }
  }
  const width=right-left,height=bottom-top,cx=(right+left)/2,cy=(bottom+top)/2;
  const [u,v,du,dv]=sprite.uvRect??[0,0,1,1];
  return {x:sprite.x+cx*c-cy*s,y:sprite.y+cx*s+cy*c,width,height,
    uv:[u+(left/w+.5)*du,v+(top/h+.5)*dv,width/w*du,height/h*dv]};
}

export function isFloor3RedTexture(scene,sprite){
  const path=sprite.psdSource?.path;
  return scene.floor===3&&path?.at(-2)==='红底'&&path.at(-1)==='贴图';
}
