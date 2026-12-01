const painters = {};
const clampUnit = value => Math.max(0, Math.min(1, value));

{
  const firstPhase=.62;
  const clamp=v=>Math.min(1,Math.max(0,v));
  const smooth=v=>v*v*(3-2*v);
  const lerp=(a,b,t)=>a+(b-a)*t;
  const drops=[
    {x:.265,y:.50,delay:0,along:1.75,across:.85},
    {x:.43,y:.42,delay:.20,along:1.20,across:.58},
    {x:.68,y:.38,delay:.26,along:1.60,across:.86},
    {x:.57,y:.64,delay:.36,along:1.05,across:.78},
    {x:.84,y:.24,delay:.45,along:1.17,across:.57},
  ];

  function generator(seed){
    return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  }

  function noise(columns,rows,random){
    const stride=columns+1,values=Float32Array.from({length:stride*(rows+1)},random);
    return (u,v)=>{
      const x=u*columns,y=v*rows,i=Math.floor(x),j=Math.floor(y),offset=j*stride+i;
      const fx=smooth(x-i),fy=smooth(y-j);
      return lerp(lerp(values[offset],values[offset+1],fx),lerp(values[offset+stride],values[offset+stride+1],fx),fy)-.5;
    };
  }

class InkPainter {
  constructor(canvas, source, bounds, options, origin) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { willReadFrequently: true });
    this.source = source;
    this.bounds = bounds;
    this.drops = origin ? drops.map(drop => ({ ...drop,
      x: clampUnit(origin.x + (drop.x - drops[0].x) * .58),
      y: clampUnit(origin.y + (drop.y - drops[0].y) * .86),
    })) : drops;
    const ranges = {coverMs:[1480,500,3400],revealMs:[1270,350,2400],bleed:[100,50,155]};
    this.options = Object.fromEntries(Object.entries(ranges).map(([key, [fallback, min, max]]) => [
      key, Number.isFinite(options?.[key]) ? Math.max(min, Math.min(max, options[key])) : fallback,
    ]));
  }
  getBoundingClientRect() { return this.bounds; }
    prepare(w,h){
      if(this.surface?.w===w&&this.surface?.h===h&&this.surface?.bleed===this.options.bleed)return;
      this.canvas.width=w;
      this.canvas.height=h;
      const output=this.context.createImageData(w,h),field=new Float32Array(w*h);
      const paper=new Float32Array(w*h);
      const random=generator(741);
      const bends=noise(7,6,random),pools=noise(13,10,random),ripples=noise(31,18,random);
      const strands=noise(49,117,random),fibers=noise(253,141,random);
      const bleed=this.options.bleed,spread=bleed/100;
      let maximum=0;
      for(let y=0,index=0;y<h;y++)for(let x=0;x<w;x++,index++){
        const u=x/w,v=y/h,bend=bends(u,v),pool=pools(u,v),ripple=ripples(u,v);
        const fiber=strands(u,v),grain=.64*fibers(u,v)+.36*(random()-.5);
        const warpX=(bend*.15+pool*.11+ripple*.063+fiber*.038)*spread;
        const warpY=(pool*.19+bend*.12+ripple*.087+fiber*.028)*spread;
        let earliest=Infinity;
        for(const drop of this.drops){
          const dx=u-drop.x,dy=v-drop.y+.31*dx;
          const strength=clamp((Math.abs(dx)+Math.abs(dy))*10);
          const across=(dy+warpY*strength)/drop.across;
          const along=(dx+warpX*strength)/drop.along;
          const radius=Math.hypot(along,across);
          earliest=Math.min(earliest,drop.delay+radius*(1.30-pool*.56)+ripple*.04*strength);
        }
        field[index]=earliest;
        paper[index]=grain*.24+fiber*.19+pool*.07;
        maximum=Math.max(maximum,earliest);
      }
      this.surface={w,h,output,field,paper,maximum,bleed};
    }

    paint(progress){
      this.progress=progress;
      if(!this.context||!this.source)return;
      const rect=this.getBoundingClientRect();
      if(!rect.width||!rect.height)return;
      this.prepare(this.source.width,this.source.height);
      const {w,h,output,field,paper,maximum}=this.surface;
      const context=this.context;
      if(progress===0||progress===1){
        context.clearRect(0,0,w,h);
        if(progress===0)context.drawImage(this.source,0,0,w,h);
        return;
      }
      const width=.079*(this.options.bleed/100);
      const front=lerp(-width,maximum+width,progress);
      const data=output.data;
      for(let i=0,p=0;i<field.length;i++,p+=4){
        const edge=(front-field[i])/width+paper[i];
        data[p+3]=255*(1-smooth(clamp((edge+.74)/1.4)));
      }
      context.putImageData(output,0,0);
      // The mask controls only the outgoing map's opacity.
      context.globalCompositeOperation='source-in';
      context.drawImage(this.source,0,0,w,h);
      context.globalCompositeOperation='source-over';
    }
    progressAtTime(time){
      const {coverMs,revealMs}=this.options;
      // Match speeds at the boundary while easing the first and last moments.
      const p=clamp(time/(coverMs+revealMs));
      const split=coverMs/(coverMs+revealMs);
      const speed=Math.min(firstPhase/split,(1-firstPhase)/(1-split));
      if(p<split){
        const t=p/split;
        return firstPhase*smooth(t)-speed*split*t*t*(1-t);
      }
      const t=(p-split)/(1-split);
      return lerp(firstPhase,1,smooth(t))+speed*(1-split)*t*(1-t)*(1-t);
    }
}
painters.ink = InkPainter;
}

{
  const clamp=value=>Math.max(0,Math.min(1,value));
  const mix=(a,b,t)=>a+(b-a)*t;
  const ease=value=>value*value*(3-2*value);
  const firstGust=.025, erosionTime=.84;

  function gustField(columns,rows,random){
    const stride=columns+1;
    const grid=Float32Array.from({length:stride*(rows+1)},random);
    return (u,v)=>{
      const x=u*columns,y=v*rows,i=Math.floor(x),j=Math.floor(y);
      const offset=j*stride+i;
      const t=ease(x-i),s=ease(y-j);
      return mix(mix(grid[offset],grid[offset+1],t),mix(grid[offset+stride],grid[offset+stride+1],t),s)-.5;
    };
  }

  function dustStamp(){
    const canvas=new OffscreenCanvas(64,64);
    canvas.width=canvas.height=64;
    const context=canvas.getContext('2d');
    const haze=context.createRadialGradient(32,32,0,32,32,32);
    haze.addColorStop(0,'rgba(241,218,178,.88)');
    haze.addColorStop(.42,'rgba(225,186,129,.51)');
    haze.addColorStop(1,'rgba(211,161,102,0)');
    context.fillStyle=haze;
    context.fillRect(0,0,64,64);
    return canvas;
  }
class SandPainter {
  constructor(canvas, source, bounds, options, origin) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { willReadFrequently: true });
    this.source = source;
    this.bounds = bounds;
    this.origin = origin;
    const ranges = {duration:[1950,500,4500],density:[100,20,160],roughness:[100,20,180]};
    this.options = Object.fromEntries(Object.entries(ranges).map(([key, [fallback, min, max]]) => [
      key, Number.isFinite(options?.[key]) ? Math.max(min, Math.min(max, options[key])) : fallback,
    ]));
  }
  getBoundingClientRect() { return this.bounds; }
    prepareSurface(image){
      const bounds=this.getBoundingClientRect();
      if(!this.context||!bounds.width||!bounds.height||!image)return false;
      const key=[bounds.width,bounds.height,this.options.roughness].join(':');
      if(this.surface?.key===key)return true;
      const w=this.canvas.width=image.width;
      const h=this.canvas.height=image.height;
      const context=this.context;
      context.drawImage(image,0,0,w,h);
      const source=context.getImageData(0,0,w,h),output=context.createImageData(w,h);
      const scores=new Float32Array(w*h),grains=[],plumes=[];
      const roughness=this.options.roughness/100;
      let seed=301;
      function random(){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        return seed/4294967296;
      }
      const broad=gustField(6,4,random),eddies=gustField(19,11,random);
      const spread=.075+.027*roughness;
      const origin = this.origin;
      const scoreAt = origin ? (u, v, bend) => {
        const dx = u - origin.x, dy = v - origin.y;
        const distance = Math.hypot(dx, dy * 1.45);
        return -distance + (.23 * dx + .12 * dy) + Math.min(1, distance * 6) * roughness
          * (bend + broad(u, v) * .15 + eddies(u, v) * .09 + (random() - .5) * .10);
      } : (u, v, bend) => .69 * u + .41 * v + roughness
        * (bend + broad(u, v) * .23 + eddies(u, v) * .115 + (random() - .5) * .135);
      let min=Infinity,max=-Infinity;
      for(let y=0,i=0;y<h;y++){
        const v=y/h;
        for(let x=0;x<w;x++,i++){
          const u=x/w;
          const bend=Math.sin(u*13+v*4)*.061+Math.sin(u*31-v*11)*.024;
          const score=scoreAt(u,v,bend);
          scores[i]=score;
          min=Math.min(min,score);
          max=Math.max(max,score);
          const pick=random();
          if(pick<.972)continue;
          const tint=.18+random()*.53,a=i*4;
          const r=Math.round(mix(source.data[a],232,tint));
          const g=Math.round(mix(source.data[a+1],192,tint));
          const b=Math.round(mix(source.data[a+2],139,tint));
          grains.push({x,y,index:i,color:'rgb('+r+','+g+','+b+')',
            speed:.10+random()*.35,lift:.47+random()*.96,eddy:random()*6.283,
            size:.36+random()*1.6,life:.14+random()*.27});
          if(pick>.9994)plumes.push({x,y,index:i,speed:.10+random()*.33,
            life:.21+random()*.2,width:.028+random()*.075,height:.066+random()*.135,lift:.38+random()*.5});
        }
      }
      const initial=max+spread,range=max-min+spread*2;
      for(const particle of [...grains,...plumes]){
        particle.birth=firstGust+erosionTime*clamp((initial-scores[particle.index]-spread*.38)/range);
      }
      this.surface={key,w,h,source,output,scores,grains,plumes,spread,
        initial,range,dust:this.surface?.dust??dustStamp()};
      return true;
    }

    paint(progress){
      this.progress=progress;
      const {w,h,source,output,scores,grains,plumes,spread,initial,range,dust}=this.surface;
      const context=this.context;
      if(progress<=0){context.putImageData(source,0,0);return;}
      if(progress>=1){context.clearRect(0,0,w,h);return;}
      const threshold=initial-clamp((progress-firstGust)/erosionTime)*range,trail=spread*.82;
      const pixels=output.data,original=source.data;
      for(let i=0,p=0;i<scores.length;i++,p+=4){
        const delta=scores[i]-threshold;
        if(delta<-spread){
          pixels[p]=original[p];pixels[p+1]=original[p+1];pixels[p+2]=original[p+2];pixels[p+3]=255;
        }else if(delta>=trail){
          pixels[p+3]=0;
        }else{
          const blend=(delta+spread)/(spread+trail);
          pixels[p]=mix(original[p],233,blend*.38);
          pixels[p+1]=mix(original[p+1],206,blend*.38);
          pixels[p+2]=mix(original[p+2],161,blend*.38);
          pixels[p+3]=255*(1-ease(blend));
        }
      }
      context.putImageData(output,0,0);
      const amount=Math.round(grains.length*this.options.density/160);
      const fade=1-ease(clamp((progress-.84)/.16));
      for(const plume of plumes){
        const age=progress-plume.birth;
        if(age<=0||age>=plume.life)continue;
        const ratio=age/plume.life;
        const width=w*plume.width*(.45+ratio),height=h*plume.height*(.4+ratio*1.6);
        const x=plume.x-w*age*(plume.speed+age*.3),y=plume.y-h*age*(plume.lift+age*1.45);
        context.save();
        context.translate(x,y);
        context.rotate(-.23);
        context.globalAlpha=fade*Math.sin(Math.PI*ratio)*.115*this.options.density/100;
        context.drawImage(dust,-width/2,-height*.57,width,height);
        context.restore();
      }
      for(let i=0;i<amount;i++){
        const grain=grains[i];
        const age=progress-grain.birth;
        if(age<0||age>=grain.life)continue;
        const ratio=age/grain.life;
        const eddy=Math.sin(grain.eddy+age*10);
        const x=grain.x+w*age*(eddy*.16-grain.speed-age*.32);
        const y=grain.y-h*age*(grain.lift+age*1.95-eddy*.11);
        context.globalAlpha=Math.min(1,age*34)*Math.pow(1-ratio,.9)*.88*fade;
        context.fillStyle=grain.color;
        context.fillRect(x,y,grain.size*(1-ratio*.45),grain.size*(1.04+ratio*.9));
      }
      context.globalAlpha=1;
    }
}
painters.sand = SandPainter;
}

{
  const clamp=value=>Math.min(1,Math.max(0,value));
  const smooth=(a,b,value)=>{const t=clamp((value-a)/(b-a));return t*t*(3-2*t);};
  const mix=(a,b,t)=>a+(b-a)*t;

  function randomGenerator(seed){
    return ()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    };
  }

  function noiseGrid(size,random,width,height){
    const values=Array.from({length:(size+1)*(size+1)},random);
    function axis(count,stride){
      const offsets=new Uint32Array(count),weights=new Float64Array(count);
      for(let pixel=0;pixel<count;pixel++){
        const position=Math.min(size-.000001,pixel/count*size);
        const cell=Math.floor(position);
        offsets[pixel]=cell*stride;
        weights[pixel]=smooth(0,1,position-cell);
      }
      return {offsets,weights};
    }
    const columns=axis(width,1),rows=axis(height,size+1);
    return (x,y)=>{
      const a=columns.offsets[x]+rows.offsets[y],b=a+size+1;
      const weight=columns.weights[x];
      return mix(mix(values[a],values[a+1],weight),
        mix(values[b],values[b+1],weight),rows.weights[y]);
    };
  }
class FlamePainter {
  constructor(canvas, source, bounds, options, origin) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { willReadFrequently: true });
    this.source = source;
    this.bounds = bounds;
    this.origin = origin;
    const ranges = {duration:[2350,500,6000],holes:[9,3,20],edge:[100,30,175],seed:[42,1,999]};
    this.options = Object.fromEntries(Object.entries(ranges).map(([key, [fallback, min, max]]) => [
      key, Number.isFinite(options?.[key]) ? Math.max(min, Math.min(max, options[key])) : fallback,
    ]));
  }
  getBoundingClientRect() { return this.bounds; }
    prepareSurface(image){
      const {width,height}=this.getBoundingClientRect();
      if(!this.context||!width||!height||!image)return false;
      const key=[width,height,this.options.holes,this.options.seed].join(':');
      if(this.surface?.key===key)return true;
      const w=image.width,h=image.height;
      this.canvas.width=w;
      this.canvas.height=h;
      this.context.drawImage(image,0,0,w,h);
      const source=this.context.getImageData(0,0,w,h);
      const output=this.context.createImageData(w,h);
      const random=randomGenerator(this.options.seed);
       const broad=noiseGrid(8,random,w,h),detail=noiseGrid(23,random,w,h),fray=noiseGrid(64,random,w,h);
      const field=new Float32Array(w*h),speckle=new Float32Array(w*h);
      const sparks=[];
      const aspect=w/h;
      const origin = this.origin;
      const seeds = Array.from({ length: Math.round(this.options.holes) - Number(!!origin) }, () => ({
        x: random(), y: random(), lag: (origin ? .35 : 0) + random() * .63,
      }));
      if (origin) seeds.unshift({ ...origin, lag: 0 });
      const holes = seeds.map(point => ({ ...point, delay: (point.lag - .36) * .42 }));
      const unit=Math.min(1,aspect);
      let low=Infinity,high=-Infinity;
      for(let y=0,index=0;y<h;y++){
        const v=y/h;
        for(let x=0;x<w;x++,index++){
          const u=x/w;
          let score=Infinity;
           const shift=(broad(x,y)-.5)*.105;
          for(const point of holes){
             const sway=origin ? shift*point.lag : shift;
             const distance=Math.hypot((u+sway-point.x)*aspect,(v-sway-point.y));
             score=Math.min(score,distance/unit+point.delay);
          }
           const noise=(detail(x,y)-.5)*.105+(fray(x,y)-.5)*.055;
          field[index]=score+noise;
          low=Math.min(low,field[index]); high=Math.max(high,field[index]);
          speckle[index]=random();
          if(speckle[index]>.996&&random()>.12)sparks.push({index,x,y,lift:4+random()*24});
        }
      }
      this.surface={key,w,h,source,output,field,speckle,sparks,low,high};
      return true;
    }

    paint(progress){
      const {w,h,source,output,field,speckle,sparks,low,high}=this.surface;
      const context=this.context;
      if(progress<=0){context.putImageData(source,0,0);return;}
      if(progress>=1){context.clearRect(0,0,w,h);return;}
      const edge=this.options.edge/100;
      const pace=progress**1.13;
      const threshold=mix(low-.05,high+.09,pace);
      const burnWidth=.085*edge;
      const halo=.025*edge;
       const heatStart=.004*edge,heatEnd=.028*edge,intactStart=.032*edge;
      const pixels=output.data,original=source.data;
      for(let index=0,p=0;index<field.length;index++,p+=4){
        const d=field[index]-threshold;
        if(d>burnWidth){
          pixels[p]=original[p];pixels[p+1]=original[p+1];pixels[p+2]=original[p+2];pixels[p+3]=255;
        }else if(d<-halo){
          pixels[p+3]=0;
        }else if(d<0){
          const heat=1+d/halo;
          pixels[p]=255;pixels[p+1]=Math.round(127+101*heat);pixels[p+2]=Math.round(27+143*heat);
          pixels[p+3]=Math.round(215*heat*heat);
        }else{
          const flicker=.83+.17*Math.sin(progress*48+speckle[index]*6.28);
           const heat=1-smooth(heatStart,heatEnd,d);
           const intact=smooth(intactStart,burnWidth,d);
          pixels[p]=mix(17+238*heat*flicker,original[p],intact);
          pixels[p+1]=mix(7+226*heat*heat*flicker,original[p+1],intact);
          pixels[p+2]=mix(5+148*heat**3*flicker,original[p+2],intact);
          pixels[p+3]=255;
        }
      }
      context.putImageData(output,0,0);
      for(const spark of sparks){
        const crossed=threshold-field[spark.index];
        if(crossed<=.01||crossed>.115)continue;
        const life=1-(crossed-.01)/.105;
        context.globalAlpha=life*.75;
        context.fillStyle=life>.65?'#ffed9b':'#ee8126';
        context.fillRect(spark.x+(1-life)*5,spark.y-(1-life)*spark.lift,life>.8?2:1,life>.7?2:1);
      }
      context.globalAlpha=1;
    }
}
painters.flame = FlamePainter;
}

let painter, duration;
self.onmessage = ({ data }) => {
  try {
    if (data.type === 'init') {
      const { canvas, kind, width, height, options, origin } = data;
      const source = new OffscreenCanvas(width, height);
      const context = source.getContext('2d');
      context.fillStyle = '#000';
      context.fillRect(0, 0, width, height);
      painter = new painters[kind](canvas, source, { width, height }, options, origin);
      const ink = 'progressAtTime' in painter;
      if (!ink && !painter.prepareSurface(source)) throw new Error('无法生成临港换层遮罩');
      duration = ink ? painter.options.coverMs + painter.options.revealMs : painter.options.duration;
      painter.paint(0);
      self.postMessage({ type: 'ready', duration });
    } else {
      const phase = painter.progressAtTime
        ? painter.progressAtTime(data.progress * duration)
        : data.progress;
      painter.paint(phase);
      self.postMessage({ type: 'painted' });
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error) });
  }
};
