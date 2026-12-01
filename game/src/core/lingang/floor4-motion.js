const turn=Math.PI*2;
const moonRays = new Set(['psd-cdbe2557cd5b-6', 'psd-cdbe2557cd5b-7']);
const rayPeriod = 108;
const birds={
  '地图/底图/飞鸟':[.39,.54,.82,.76],
  '地图/飞鸟':[.085,.707,.23,.863,.824,.234,.905,.186,.928,.105],
};

export function removeFloor4GoldClouds(scene){
  if(scene.floor!==4)return;
  scene.sprites=scene.sprites.filter(sprite=>!['floor4-gold-cloud-left','floor4-gold-cloud-right'].includes(sprite.id));
  if(scene.editorGroups)scene.editorGroups=scene.editorGroups.filter(group=>group.id!=='floor4-gold-clouds');
}

function rotateAround(sprite,pivot,angle){
  const dx=sprite.x-pivot.x,dy=sprite.y-pivot.y;
  const c=Math.cos(angle),s=Math.sin(angle);
  return {angle,x:pivot.x+dx*c-dy*s,y:pivot.y+dx*s+dy*c};
}

export function cityRefraction(scene,sprite,time){
  if(scene.floor!==4||sprite.editorLocationId==null||time<=0)return null;
  const node=scene.regions.find(item=>item.id===sprite.editorLocationId);
  if(!node)return null;
  const amount=7*(1-Math.exp(-time*1.8));
  const width=sprite.width*sprite.scaleX,height=sprite.height*sprite.scaleY;
  if(width<=0||height<=0)return null;
  const pad=amount*1.5,[u,v,du,dv]=sprite.uvRect??[0,0,1,1];
  return {
    parameters:[node.x,node.y,amount,time*(1.07+(node.id%5)*.085)+node.id*.68],
    crop:[u,v,u+du,v+dv],
    geometry:{width:width+2*pad,height:height+2*pad,
      uv:[u-pad*du/width,v-pad*dv/height,du*(1+2*pad/width),dv*(1+2*pad/height)]},
  };
}

function goldCloudMotion(sprite,time){
  const echo=sprite.motion==='gold-cloud-echo';
  const period=echo?24:19,cycle=(time/period+(echo?.53:.18))%1;
  const phase=turn*cycle,origin=turn*(echo?.53:.18);
  const sway=Math.sin(phase)-Math.sin(origin);
  const coil=Math.cos(phase)-Math.cos(origin);
  const blossom=.5-.5*Math.cos(phase);
  return {effect:5,phase,gain:Math.min(1,time/1.8),angle:(echo?-1:1)*.11*sway,
    x:sprite.x+(echo?-34:40)*sway,y:sprite.y+13*coil,
    widthScale:1+.19*coil,heightScale:1+.09*sway,opacity:.24+.76*blossom};
}

export function floor4Motion(scene,sprite,time){
  if(scene.floor!==4)return null;
  if(moonRays.has(sprite.id)){
    const pivot=scene.sprites.find(layer=>layer.psdSource?.path?.slice(-2).join('/')==='月球/月');
    return pivot ? rotateAround(sprite,pivot,turn*(time%rayPeriod)/rayPeriod) : null;
  }
  if(sprite.motion==='gold-cloud'||sprite.motion==='gold-cloud-echo')return goldCloudMotion(sprite,time);
  const path=sprite.psdSource?.path;
  if(!path)return null;
  const name=path.at(-1),parent=path.at(-2);
  if(parent==='底图'&&name==='烟'){
    const direction=sprite.id==='psd-cdbe2557cd5b-3'?1:-1;
    const period=direction>0?10:14;
    const phase=turn*(time%period)/period;
    return {effect:4,phase:direction*phase,x:sprite.x+direction*36*Math.sin(phase),
      y:sprite.y-10*(1-Math.cos(phase)),opacity:1-.065*(1-Math.cos(phase)),gain:1.2};
  }
  const anchors=birds[path.join('/')];
  if(anchors){
    const shift=turn*(time%7)/7;
    return {effect:3,phase:time*1.55,anchors,x:sprite.x+9*Math.sin(shift),
      y:sprite.y-8*(1-Math.cos(shift)),gain:1.85*(1-Math.exp(-time*2))};
  }
  if(name.startsWith('星星')||(parent==='组 1'&&name==='特效')){
    const pulse=.5+.5*Math.cos(time*turn/(2.8+(sprite.order%4)*.45)+sprite.order*1.2);
    return {x:sprite.x,y:sprite.y,opacity:1-(.60-.60*pulse*pulse)*(1-Math.exp(-time*1.9))};
  }
  if(parent==='月球'&&name==='月')return {angle:turn*(time%105)/105};
  const angle=-turn*(time%76)/76;
  if(parent==='地图'&&['椭圆 4','椭圆 4 拷贝'].includes(name)){
    const pivot=scene.sprites.find(layer=>layer.psdSource?.path?.at(-1)==='椭圆 4 拷贝')??sprite;
    return rotateAround(sprite,pivot,angle);
  }
  if(parent==='月球'&&['椭圆 4','椭圆 2','椭圆 3'].includes(name)){
    const pivot=scene.sprites.find(layer=>{
      const parts=layer.psdSource?.path;
      return parts?.at(-2)==='月球'&&parts.at(-1)==='椭圆 4';
    })??sprite;
    return rotateAround(sprite,pivot,angle);
  }
  return null;
}
