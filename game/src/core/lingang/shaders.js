export const spriteVertex = `
attribute vec2 aPosition;
attribute vec2 aUV;
uniform vec2 uCenter,uSize,uCamera,uViewport;
uniform vec4 uUVRect;
uniform float uRotation,uPixelsPerWorld;
varying vec2 vUV;
varying vec2 vWorld;
void main(){
 vec2 p=aPosition*uSize;
 float c=cos(uRotation),s=sin(uRotation);
 p=vec2(c*p.x-s*p.y,s*p.x+c*p.y)+uCenter-uCamera;
 gl_Position=vec4(p.x*uPixelsPerWorld*2.0/uViewport.x,-p.y*uPixelsPerWorld*2.0/uViewport.y,0.,1.);
 vUV=uUVRect.xy+aUV*uUVRect.zw;
 vWorld=p+uCamera;
}`;

export const spriteFragment = `
precision highp float;
varying vec2 vUV;
varying vec2 vWorld;
uniform sampler2D uTexture,uBackdrop;
uniform int uFilterCount;
uniform vec3 uFilterNodes[32];
uniform vec2 uViewport;
uniform float uBlendMode;
uniform float uPaperRepeat,uFeatherPaper;
uniform vec4 uEntryInk;
uniform vec4 uEntryBounds;
uniform float uEntrySpread,uEntryOpacity;
uniform vec2 uEdgeFeather;
uniform vec4 uArtboardClip;
uniform vec4 uCityAir,uCityCrop,uUVRect;
uniform vec2 uSize;
uniform float uRotation;
uniform float uDiffuseTail;
uniform int uFloorEffect;
uniform int uBirdCount;
uniform float uFloorPhase;
uniform float uFloorGain;
uniform vec2 uBirdAnchors[5];
uniform vec4 uColor,uTint,uOriginal1,uOriginal2,uReplacement;
uniform float uUseSwap,uPrecision,uSwapProgress,uReveal,uProgress,uSmoothness,uGraphicInk,uHudQuiet;
uniform vec2 uDirection;
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
float sat(vec3 c){return max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b);}
vec3 setSat(vec3 c,float s){return (c-min(min(c.r,c.g),c.b))*s/max(sat(c),.00001);}
vec3 setLum(vec3 c,float l){
 c+=l-lum(c);
 float lo=min(min(c.r,c.g),c.b),hi=max(max(c.r,c.g),c.b);
 if(lo<0.)c=l+(c-l)*l/max(l-lo,.00001);
 if(hi>1.)c=l+(c-l)*(1.-l)/max(hi-l,.00001);
 return c;
}
vec3 hardLight(vec3 b,vec3 s){return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(vec3(.5),s));}
void main(){
 vec2 uv=vUV;
 if(uCityAir.z>0.){
  vec2 relative=vWorld-uCityAir.xy;
  float t=uCityAir.w;
  float intensity=.31+.69*smoothstep(4.,75.,max(0.,-relative.y));
  float horizontal=.72*sin(relative.y*.067-t)+.28*sin(relative.y*.031+relative.x*.018+t*1.37);
  float vertical=.37*sin(relative.x*.071+relative.y*.015+t*.93);
  vec2 offset=uCityAir.z*intensity*vec2(horizontal,vertical);
  float c=cos(uRotation),s=sin(uRotation);
  uv+=vec2(c*offset.x+s*offset.y,c*offset.y-s*offset.x)*uUVRect.zw/uSize;
  if(any(lessThan(uv,uCityCrop.xy))||any(greaterThan(uv,uCityCrop.zw)))discard;
 }
 if(uArtboardClip.z>uArtboardClip.x){
  if(any(lessThan(vWorld,uArtboardClip.xy))||any(greaterThan(vWorld,uArtboardClip.zw)))discard;
  // Fold only the overflow back into the neighbouring texture, preserving the source UVs.
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))uv=1.-abs(mod(uv,2.)-1.);
 }
 if(uFloorEffect==1){
  float taper=smoothstep(0.,.08,uv.x)*smoothstep(0.,.08,1.-uv.x)*smoothstep(0.,.07,uv.y)*smoothstep(0.,.07,1.-uv.y);
  float wave=uv.x*18.-uFloorPhase;
  uv+=taper*vec2(.016*sin(wave),.019*sin(wave+uv.y*7.));
 }else if(uFloorEffect==2){
  vec2 hinge=uBirdAnchors[0];
  float distanceToBird=10.;
  for(int i=0;i<5;i++){
   vec2 delta=uv-uBirdAnchors[i];
   float distanceSquared=dot(delta*vec2(.7,1.),delta*vec2(.7,1.));
   if(distanceSquared<distanceToBird){distanceToBird=distanceSquared;hinge=uBirdAnchors[i];}
  }
  vec2 wing=uv-hinge;
  float flex=smoothstep(.018,.095,abs(wing.x))* (1.-smoothstep(.105,.17,abs(wing.x)));
  uv.y+=.022*flex*sin(uFloorPhase+hinge.y*2.-abs(wing.x)*5.);
 }else if(uFloorEffect==3){
  vec2 displacement=vec2(0.);
  float totalWeight=0.;
  for(int i=0;i<5;i++){
   if(i>=uBirdCount)break;
   vec2 wing=uv-uBirdAnchors[i];
   float reach=length(wing*vec2(2.2,1.));
   float weight=1.-smoothstep(.12,.40,reach);
   float bird=float(i);
   float cycle=fract(uFloorPhase/(6.8+.55*bird)+.28*bird);
   float phase=clamp(cycle/.57,0.,1.);
   float beat=sin(6.2831853*phase)*sin(3.14159265*phase);
   float flex=smoothstep(.035,.14,reach);
   displacement+=weight*flex*beat*vec2(.007*sin(wing.y*8.),.027);
   totalWeight+=weight;
  }
  // Blend adjacent warp fields so a wing crossing them never jumps between phases.
  vec2 inset=smoothstep(vec2(0.),vec2(.045),min(uv,1.-uv));
  uv+=uFloorGain*inset.x*inset.y*displacement/max(1.,totalWeight);
 }else if(uFloorEffect==4){
  vec2 inset=smoothstep(vec2(0.),vec2(.10),min(uv,1.-uv));
  vec2 wave=vec2(uv.y*5.+uv.x*6.,uv.x*9.-uv.y*4.);
  vec2 drift=sin(wave+vec2(-uFloorPhase,uFloorPhase))-sin(wave);
  uv+=uFloorGain*inset.x*inset.y*drift*vec2(.008,.011);
 }else if(uFloorEffect==5){
  // Bend the original gilded ribbon in its local space.
  float height=clamp(uv.y,0.,1.);
  float arc=sin(height*3.14159265);
  uv.x+=uFloorGain*arc*(.073*sin(height*5.-uFloorPhase)+.027*sin(height*11.+uFloorPhase));
  uv.y+=uFloorGain*.035*sin(uv.x*6.+uFloorPhase)*arc;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
 }
 if(uPaperRepeat>.5)uv=1.-abs(mod(vUV*3.,2.)-1.);
 float tail=1.;
 if(uDiffuseTail>0.&&uv.x>1.){
  float advance=clamp((uv.x-1.)/uDiffuseTail,0.,1.);
  uv.x=2.-uv.x;
  uv.y=clamp(uv.y+advance*.013*sin(uv.y*38.+advance*4.),0.,1.);
  tail=pow(1.-smoothstep(0.,1.,advance),1.65);
 }
 vec4 c=texture2D(uTexture,uv);
 if(uFilterCount>0){
  float nearest=1.e20;
  float unlocked=0.;
  for(int i=0;i<32;i++){
   if(i>=uFilterCount)break;
   vec2 offset=vWorld-uFilterNodes[i].xy;
   float distanceSquared=dot(offset,offset);
   if(distanceSquared<nearest){
    nearest=distanceSquared;
    unlocked=uFilterNodes[i].z;
   }
  }
  // The authored locked-yellow plate has this same RGBA at every pixel.
  if(unlocked<.5)c=vec4(170.,164.,123.,179.)/255.;
 }
 if(uFloorEffect==1)c.a*=.86+.14*sin(vUV.x*18.-uFloorPhase);
 c.a*=tail;
 if(uEdgeFeather.x>0.)c.a*=smoothstep(0.,uEdgeFeather.x,vUV.x);
 if(uEdgeFeather.y>0.)c.a*=smoothstep(0.,uEdgeFeather.y,1.-vUV.y);
 if(uFeatherPaper>.5){
  vec2 edge=min(vUV,1.-vUV);
  c.a*=smoothstep(0.,.018,min(edge.x,edge.y));
 }
 if(c.a<0.000001)discard;
 if(uUseSwap>.5 && min(distance(c.rgb,uOriginal1.rgb),distance(c.rgb,uOriginal2.rgb))<=uPrecision)
  c.rgb=mix(c.rgb,uReplacement.rgb,uSwapProgress);
 if(uGraphicInk>.5){
  // Source-style material swap consolidates scattered accents into the geographic planes.
  float blue=smoothstep(.12,.35,c.b-max(c.r,c.g));
  float yellow=smoothstep(.14,.38,min(c.r,c.g)-c.b);
  float line=1.-dot(c.rgb,vec3(.299,.587,.114));
  c.rgb=mix(c.rgb,max(vec3(0.),c.rgb-(1.-c.rgb)*.65),smoothstep(.06,.4,line));
  c.rgb=mix(c.rgb,vec3(.965,.965,.945),yellow);
  c.rgb=mix(c.rgb,vec3(.065),blue);
 }
 if(uReveal>.5){
  float sm=max(uSmoothness,.000001);
  vec2 direction=uDirection/max(length(uDirection),.000001);
  c.a*=1.-smoothstep(uProgress-sm,uProgress+sm,dot(direction,vUV));
 }
 c*=uColor*uTint;
 // Soften saturated decorative pixels near the top-left HUD and leave printed linework intact.
 if(uHudQuiet>0. && gl_FragCoord.x<uViewport.x*.43 && gl_FragCoord.y>uViewport.y*.73){
  vec2 screen=gl_FragCoord.xy/uViewport;
  float nearHud=(1.-smoothstep(.22,.43,screen.x))*smoothstep(.73,.90,screen.y);
  float chroma=smoothstep(.16,.55,sat(c.rgb));
  float quiet=uHudQuiet*nearHud*chroma;
  c.rgb=mix(c.rgb,vec3(lum(c.rgb)),quiet*.66);
  c.a*=1.-quiet*.38;
 }
 if(uEntrySpread<1.){
  vec2 page=clamp((vWorld-uEntryBounds.xy)/max(vec2(1.),uEntryBounds.zw),0.,1.);
  vec2 fiber=floor(vWorld*vec2(.16,.25));
  float grain=fract(sin(dot(fiber,vec2(12.9898,78.233)))*43758.5453);
  float fringe=.067*sin(page.x*40.)+.04*sin(page.x*103.+page.y*16.);
  float edge=.72*(1.-page.y)+.096*page.x+.10*grain+fringe;
  float wash=mix(-.16,1.20,uEntrySpread);
  c.a*=1.-smoothstep(wash-.17,wash+.16,edge);
 }
 if(uBlendMode>.5){
  vec4 b=texture2D(uBackdrop,gl_FragCoord.xy/uViewport);vec3 mixed=c.rgb;
  if(uBlendMode<1.5)mixed=max(b.rgb-c.rgb,vec3(0.));
  else if(uBlendMode<2.5)mixed=b.rgb+c.rgb-2.*b.rgb*c.rgb;
  else if(uBlendMode<3.5)mixed=mix(min(b.rgb,2.*c.rgb),max(b.rgb,2.*c.rgb-1.),step(vec3(.5),c.rgb));
  else if(uBlendMode<4.5)mixed=max(b.rgb,c.rgb);
  else if(uBlendMode<5.5)mixed=min(b.rgb+c.rgb,1.);
  else if(uBlendMode<6.5)mixed=hardLight(c.rgb,b.rgb);
  else if(uBlendMode<7.5)mixed=hardLight(b.rgb,c.rgb);
  else if(uBlendMode<8.5)mixed=min(b.rgb/max(1.-c.rgb,.00001),1.);
  else if(uBlendMode<9.5)mixed=step(1.,b.rgb+c.rgb);
  else if(uBlendMode<10.5)mixed=max(b.rgb+c.rgb-1.,0.);
  else if(uBlendMode<11.5)mixed=setLum(c.rgb,lum(b.rgb));
  else if(uBlendMode<12.5)mixed=setLum(setSat(b.rgb,sat(c.rgb)),lum(b.rgb));
  else if(uBlendMode<13.5)mixed=setLum(b.rgb,lum(c.rgb));
  else if(uBlendMode<14.5)mixed=min(b.rgb/max(c.rgb,.00001),1.);
  else if(uBlendMode<15.5)mixed=clamp(b.rgb+2.*c.rgb-1.,0.,1.);
  else if(uBlendMode<16.5)mixed=mix(1.-min((1.-b.rgb)/max(2.*c.rgb,.00001),1.),min(b.rgb/max(2.*(1.-c.rgb),.00001),1.),step(vec3(.5),c.rgb));
  else c.a=step(fract(sin(dot(floor(vUV*4096.),vec2(12.9898,78.233)))*43758.5453),c.a);
  c.a*=uEntryOpacity;
  gl_FragColor=vec4(mix(b.rgb,mixed,c.a),b.a+c.a*(1.-b.a));
 }else gl_FragColor=vec4(mix(c.rgb,uEntryInk.rgb,uEntryInk.a),c.a*uEntryOpacity);
}`;

export const screenVertex = `
attribute vec2 aPosition;
varying vec2 vUV;
void main(){gl_Position=vec4(aPosition,0.,1.);vUV=aPosition*.5+.5;}`;

export const roadVertex = `
attribute vec2 aPosition;
attribute float aDistance;
uniform vec2 uCamera,uViewport;
uniform float uPixelsPerWorld;
varying float vDistance;
void main(){
 vec2 p=aPosition-uCamera;
 gl_Position=vec4(p.x*uPixelsPerWorld*2./uViewport.x,-p.y*uPixelsPerWorld*2./uViewport.y,0.,1.);
 vDistance=aDistance;
}`;
export const roadFragment = `
precision mediump float;
uniform float uTravelDistance,uPreview,uRoadOpacity;
varying float vDistance;
void main(){
 if(uPreview>.5){gl_FragColor=vec4(.094,0.,1.,.14*uRoadOpacity);return;}
 if(vDistance>uTravelDistance)discard;
 gl_FragColor=vec4(.094,0.,1.,uRoadOpacity);
}`;

export const groundRoadFragment = `
precision mediump float;
varying vec2 vUV;
uniform sampler2D uTexture;
void main() {
  gl_FragColor = texture2D(uTexture, vUV);
}`;

export const screenFragment = `
precision mediump float;
varying vec2 vUV;
uniform sampler2D uTexture;
uniform sampler2D uFog;
uniform vec2 uEntryLight;
uniform float uEntryFogOpacity;
void main(){
 vec4 c=texture2D(uTexture,vUV);
 vec4 fog=texture2D(uFog,vec2(vUV.x,1.-vUV.y));
 if(uEntryLight.y>0.){
  float paperPosition=vUV.x+(1.-vUV.y)*.22;
  float distanceToLight=paperPosition-uEntryLight.x;
  float warmth=1.-smoothstep(.06,.40,abs(distanceToLight));
  float shade=smoothstep(.10,.72,distanceToLight);
  c.rgb=mix(c.rgb,vec3(.96,.88,.73),.13*warmth*uEntryLight.y);
  c.rgb*=1.-.18*shade*uEntryLight.y;
 }
 gl_FragColor=vec4(mix(c.rgb,fog.rgb,fog.a*uEntryFogOpacity),1.);
}`;
