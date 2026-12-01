const birdCentres = [
  [[.72,.086],[.80,.26],[.40,.83],[.17,.91],[.32,.91]],
  [[.85,.086],[.57,.19],[.17,.79],[.17,.87],[.28,.91]],
];

const leftFeather = {
  'psd-bdf24b26483e-1': [.08, 0],
  'psd-bdf24b26483e-5': [.10, 0],
  'psd-bdf24b26483e-6': [.10, 0],
  'psd-bdf24b26483e-9': [.18, 0],
};
const noFeather = [0, 0];

export function floor3Feather(sprite) {
  return leftFeather[sprite.id] ?? noFeather;
}

export function isSunLayer(sprite){
  return sprite.psdSource?.path?.at(-2)==='日';
}

export function floor3Motion(scene,sprite,time){
  if(scene.floor!==3)return null;
  const path=sprite.psdSource?.path;
  if(!path)return null;
  const name=path.at(-1);
  if(isSunLayer(sprite)){
    const group=scene.editorGroups?.find(item=>item.id===sprite.editorGroupId);
    const pivot=group?.pivot??sprite;
    const angle=-2*Math.PI*(time%90)/90;
    const dx=sprite.x-pivot.x,dy=sprite.y-pivot.y;
    return {angle,x:pivot.x+dx*Math.cos(angle)-dy*Math.sin(angle),y:pivot.y+dx*Math.sin(angle)+dy*Math.cos(angle)};
  }
  if(name==='烟')return {effect:1,phase:time*2*Math.PI/7+(sprite.y>700?0:1.8)};
  if(name==='飞鸟')return {effect:2,phase:time*2*Math.PI/4.8,anchors:birdCentres[sprite.x>scene.camera.x?0:1].flat()};
  if(path.at(-2)==='组 1'&&(name==='特效'||name.startsWith('星星'))){
    const pulse=.5+.5*Math.sin(time*2*Math.PI/3.7+sprite.order*1.7);
    return {opacity:.43+.57*pulse*pulse};
  }
  return null;
}
