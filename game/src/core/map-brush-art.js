import { mapImageReady } from './map-image-ready.js';

const trailUrls = [
  new URL('../../assets/scenes/map-brush-1015/trail-a.webp', import.meta.url).href,
  new URL('../../assets/scenes/map-brush-1015/trail-b.webp', import.meta.url).href,
  new URL('../../assets/scenes/map-brush-1015/trail-c.webp', import.meta.url).href,
];
const images = new Map();
const roadPaint = new WeakMap();
function imageFor(url) {
  if (!images.has(url)) {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => window.SDT?.RenderScheduler?.invalidate();
    image.src = url;
    images.set(url, image);
  }
  return images.get(url);
}
export function prepareMapBrushArt() {
  return Promise.all(trailUrls.map(url => mapImageReady(imageFor(url))));
}
// A canonical edge key gives both directions the same painted trail.
export function mapBrushVariant(key) {
  const canonical = key.split('|').sort().join('|');
  let hash = 2166136261;
  for (const char of canonical) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % trailUrls.length;
}
function point(c, t) {
  const u = 1 - t;
  return {x:u*u*u*c.from.x+3*u*u*t*c.c1.x+3*u*t*t*c.c2.x+t*t*t*c.to.x,
    y:u*u*u*c.from.y+3*u*u*t*c.c1.y+3*u*t*t*c.c2.y+t*t*t*c.to.y};
}

// A cubic stays inside its control-point bounds. Include the widest ribbon's
// transparent fringe so a trail crossing the viewport is never dropped.
export function mapBrushRoadBounds(curve) {
  const { from, c1, c2, to } = curve;
  return { left: Math.min(from.x, c1.x, c2.x, to.x), right: Math.max(from.x, c1.x, c2.x, to.x),
    top: Math.min(from.y, c1.y, c2.y, to.y), bottom: Math.max(from.y, c1.y, c2.y, to.y) };
}

export function mapBrushBoundsInView(bounds, scale, view) {
  const pad = 9.6 * scale / (193 / 1024) + 2 * scale;
  return bounds.right + pad >= view.left && bounds.left - pad <= view.right
    && bounds.bottom + pad >= view.top && bounds.top - pad <= view.bottom;
}

export function mapBrushRoadInView(curve, scale, view) {
  return mapBrushBoundsInView(mapBrushRoadBounds(curve), scale, view);
}

// Linear chord error is bounded by max(|B''|)/(8*n*n). Short/gentle
// sections need fewer strips for <= 1/8 cache pixel error; retain the old
// 40-strip ceiling for curves whose previous approximation was coarser.
export function mapBrushSteps(c, density) {
  const acceleration = Math.max(
    Math.hypot(c.c2.x - 2*c.c1.x + c.from.x, c.c2.y - 2*c.c1.y + c.from.y),
    Math.hypot(c.to.x - 2*c.c2.x + c.c1.x, c.to.y - 2*c.c2.y + c.c1.y)) * 6;
  return Math.min(40, Math.max(8, Math.ceil(Math.sqrt(acceleration * density))));
}

// Warp the painted ribbon onto the movement curve once, then reuse one image per road.
export function drawMapBrushRoad(ctx, road, scale, {alpha = .65, view = null} = {}) {
  if (view && !mapBrushRoadInView(road.section, scale, view)) return false;
  let stamp = roadPaint.get(road);
  const variant = stamp?.edgeKey === road.edgeKey ? stamp.variant : mapBrushVariant(road.edgeKey);
  const image = imageFor(trailUrls[variant]);
  if (!image.complete || !image.naturalWidth) return false;
  if (!stamp || stamp.variant !== variant || stamp.scale !== scale || stamp.section !== road.section) {
    const c = road.section;
    // Normalize to the visible pigment band; retain the original soft alpha outside it.
    const pigmentRatio = [193/1024,237/1024,216/1024][variant];
    const ribbonHeight = 19.2 * scale / pigmentRatio;
    const pad = ribbonHeight / 2 + 2 * scale;
    const bounds = mapBrushRoadBounds(c);
    const x = bounds.left - pad, y = bounds.top - pad;
    const width = bounds.right - x + pad, height = bounds.bottom - y + pad;
    const canvas = stamp?.canvas || document.createElement('canvas');
    // Keep the stamp at screen resolution, including while zoomed out.
    const density = 1 / scale;
    canvas.width = Math.max(1,Math.ceil(width*density));
    canvas.height = Math.max(1,Math.ceil(height*density));
    const paint = canvas.getContext('2d');
    if (!paint) return false;
    paint.scale(density,density); paint.translate(-x,-y);
    const steps = mapBrushSteps(c, density), sourceWidth = image.naturalWidth/steps;
    for (let i=0; i<steps; i++) {
      const a=point(c,i/steps), b=point(c,(i+1)/steps);
      paint.save(); paint.translate(a.x,a.y); paint.rotate(Math.atan2(b.y-a.y,b.x-a.x));
      paint.drawImage(image,i*sourceWidth,0,sourceWidth,image.naturalHeight,
        0,-ribbonHeight/2,Math.hypot(b.x-a.x,b.y-a.y)+.5*scale,ribbonHeight);
      paint.restore();
    }
    stamp={canvas,x,y,width,height,scale,section:c,edgeKey:road.edgeKey,variant}; roadPaint.set(road,stamp);
  }
  ctx.save(); ctx.globalAlpha*=alpha;
  ctx.drawImage(stamp.canvas,stamp.x,stamp.y,stamp.width,stamp.height);
  ctx.restore();
  return true;
}
