const originalPlanet = 'assets/map-nov14-f6ea50acbd-3-c378aa797e8a.png';
const staticEffects = 'assets/planet-static-effects.png';
const blueGlobe = 'assets/planet-blue-globe.png';
const extension = 'assets/planet-orbit-extension.png';
const orbitPeriod = 72;
const globeRotationPeriod = 210;
const balls = [
  {url:'assets/planet-ball-yellow.png',width:181,height:181,start:43.582},
  {url:'assets/planet-ball-blue.png',width:122,height:122,start:25.989},
];
export const hasPlanetOrbit = sprite => sprite.url === originalPlanet;

export function planetOrbitTextures() {
  return [staticEffects,blueGlobe,extension,...balls.map(ball=>ball.url)];
}

export function orbitPoint(angle) {
  const c=Math.cos(angle),s=Math.sin(angle);
  return {
    x:4310.935646-1776.207*c+285.03*s,
    y:1587.027551+847.891*c+597.1*s,
  };
}

export function planetOrbitSprites(parent,seconds) {
  const rotation=parent.rotation||0,c=Math.cos(rotation),s=Math.sin(rotation);
  function element(sprite,psdX,psdY,alpha=1) {
    const dx=(psdX-4133.5)*parent.scaleX,dy=(psdY-1794)*parent.scaleY;
    return {...parent,...sprite,x:parent.x+dx*c-dy*s,y:parent.y+dx*s+dy*c,
      color:[...(parent.color??[1,1,1,1]).slice(0,3),(parent.color?.[3]??1)*alpha]};
  }
  const spin=seconds%globeRotationPeriod*2*Math.PI/globeRotationPeriod;
  const pivotX=4409,pivotY=1693;
  const dx=4581-pivotX,dy=1678-pivotY;
  const globe=element({url:blueGlobe,width:2054,height:2368},
    pivotX+dx*Math.cos(spin)-dy*Math.sin(spin),
    pivotY+dx*Math.sin(spin)+dy*Math.cos(spin));
  globe.rotation=rotation+spin;
  return [
    globe,
    {...parent,url:staticEffects},
    element({url:extension,width:355,height:915},5937.5,982.5),
    ...balls.map(ball=>{
      const phase=(ball.start+seconds*360/orbitPeriod)%360;
      const point=orbitPoint(phase*Math.PI/180);
      // The original rear arc disappears behind the planet.
      const visibility=Math.max(0,Math.min(1,(139-phase)/5))+Math.max(0,Math.min(1,(phase-199)/5));
      return element(ball,point.x,point.y,visibility);
    }),
  ];
}
