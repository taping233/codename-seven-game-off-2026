export function routeMetrics(points){
  const lengths=[0];
  for(let i=1;i<points.length;i++)lengths.push(lengths[i-1]+Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y));
  return {lengths,total:lengths.at(-1)||0};
}
export function routePosition(points,metrics,progress){
  if(!points.length)return null;if(points.length===1||!metrics.total)return {...points[0]};
  const at=Math.max(0,Math.min(1,progress))*metrics.total;let i=1;
  while(i<points.length-1&&metrics.lengths[i]<at)i++;
  const t=(at-metrics.lengths[i-1])/(metrics.lengths[i]-metrics.lengths[i-1]||1),a=points[i-1],b=points[i];
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
}
// A solid ribbon occupies the existing street's whole interior. Every vertex
// carries its distance along that street so the surface changes colour in order.
export function roadSurfaceMesh(points,width=19){
  const data=[],metrics=routeMetrics(points),r=width/2;
  const vertex=(p,d)=>data.push(p.x,p.y,d);
  const triangle=(a,b,c,da,db,dc)=>{vertex(a,da);vertex(b,db);vertex(c,dc);};
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],length=Math.hypot(b.x-a.x,b.y-a.y);if(length<.00001)continue;
    const nx=-(b.y-a.y)/length*r,ny=(b.x-a.x)/length*r;
    const al={x:a.x+nx,y:a.y+ny},ar={x:a.x-nx,y:a.y-ny},bl={x:b.x+nx,y:b.y+ny},br={x:b.x-nx,y:b.y-ny};
    const da=metrics.lengths[i-1],db=metrics.lengths[i];
    triangle(al,ar,bl,da,da,db);triangle(bl,ar,br,db,da,db);
  }
  // Round joins and caps match the underlying road surface's round SVG joins.
  for(const [i,p] of points.entries())for(let j=0;j<16;j++){
    const a=j*Math.PI/8,b=(j+1)*Math.PI/8,d=metrics.lengths[i];
    triangle(p,{x:p.x+Math.cos(a)*r,y:p.y+Math.sin(a)*r},{x:p.x+Math.cos(b)*r,y:p.y+Math.sin(b)*r},d,d,d);
  }
  return {vertices:new Float32Array(data),total:metrics.total,width};
}

export class RoadSurface {
  constructor(owner, program){
    this.owner=owner;this.program=program;this.buffer=owner.makeBuffer([]);this.points=null;
  }
  draw(journey, opacity=1){
    if(this.owner.scene.routeStyle?.kind==='klein-dots')return false;
    if(!opacity||!journey||journey.points.length<2||journey.mode==='idle')return false;
    const owner=this.owner,gl=owner.gl,config=owner.scene.road.surface;
    if(this.points!==journey.points){
      const mesh=roadSurfaceMesh(journey.points,config.width);this.points=journey.points;this.count=mesh.vertices.length/3;this.total=mesh.total;
      gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.DYNAMIC_DRAW);
    }
    const {program,uniforms:u}=this.program;
    gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.disableVertexAttribArray(1);
    owner.attribute(program,'aPosition',2,12,0);owner.attribute(program,'aDistance',1,12,8);
    gl.uniform2f(u.uCamera,owner.camera.x,owner.camera.y);gl.uniform2f(u.uViewport,owner.canvas.width,owner.canvas.height);
    gl.uniform1f(u.uPixelsPerWorld,owner.canvas.height/(2*owner.camera.halfHeight));
    gl.uniform1f(u.uPreview,journey.mode==='preview'?1:0);gl.uniform1f(u.uTravelDistance,journey.progress*this.total);
    gl.uniform1f(u.uRoadOpacity,opacity);
    gl.drawArrays(gl.TRIANGLES,0,this.count);gl.disableVertexAttribArray(2);
    return true;
  }
}
