import { mapTravelPoint } from '../run/map-travel-path.js';
import { hash2 } from './renderer.primitives.js';

// Cool stone, hillside dirt, fired ash and pale night paving use the ground colors of each plate.
const palettes = [
  { cut:'#31425d', shoulder:'#9aa3a6', bed:'#78898e', trail:'#879099', stone:'#d9ded6', seam:'#4a626e', focus:'#fff1bf' },
  { cut:'#776b50', shoulder:'#c5b48c', bed:'#aa916a', trail:'#b7a687', dirt:'#b49a6e',
    stone:'#f3e3b7', seam:'#786449', focus:'#fff1bd' },
  { cut:'#2f161c', shoulder:'#a0654a', bed:'#76513f', trail:'#7e5546', stone:'#e1b58a', seam:'#4b2a26', focus:'#f9d6a1' },
  { cut:'#222441', shoulder:'#82839e', bed:'#605f7f', trail:'#5d5e7e', stone:'#c8c8da', seam:'#373b63', focus:'#fff0cb' },
];

export function lingangRoadPalette(layer) { return palettes[layer] || palettes[0]; }

const streetPaths = new WeakMap();
const lerp = (a, b, t) => a + (b - a) * t;

export function createLingangRoadBrush(curve, edgeKey, length, surface) {
  const seed = [...edgeKey].reduce((acc, char) => Math.imul(acc ^ char.charCodeAt(0), 16777619), 2166136261);
  const count = Math.max(20, Math.min(76, Math.ceil(length / 22)));
  const points = Array.from({ length: count + 1 }, (_, index) => ({
    ...mapTravelPoint(curve.from, curve.to, index / count, curve), time:index / count,
  }));
  let distance = 0;
  const samples = points.map((point, index) => {
    const before = points[Math.max(0, index - 1)], after = points[Math.min(count, index + 1)];
    const direction = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    distance += Math.hypot(point.x - before.x, point.y - before.y);
    const pressure = 1 + .14 * Math.sin(point.time * (12 + 6 * hash2(seed, 52)) + 6 * hash2(seed, 15))
      + .10 * (hash2(seed, index) - .44);
    const drift = .54 * Math.sin(point.time * 21 + 6 * hash2(seed, 44));
    return { ...point, distance, nx:(before.y - after.y) / direction,
      ny:(after.x - before.x) / direction, pressure, drift };
  });
  return { samples, distance, seed, surface };
}

function sampleAt(brush, distance) {
  const index = brush.samples.findIndex(point => point.distance >= distance);
  if (index <= 0) return brush.samples[index === 0 ? 0 : brush.samples.length - 1];
  const a = brush.samples[index - 1], b = brush.samples[index];
  const t = (distance - a.distance) / (b.distance - a.distance || 1);
  return { distance, x:lerp(a.x,b.x,t), y:lerp(a.y,b.y,t), nx:lerp(a.nx,b.nx,t),
    ny:lerp(a.ny,b.ny,t), pressure:lerp(a.pressure,b.pressure,t), drift:lerp(a.drift,b.drift,t),
    time:lerp(a.time,b.time,t) };
}

// Tuck the grade beneath the emblem so the next leg meets it at the same junction.
function clearance(brush, scale) { return Math.min(15 * scale, brush.distance * .22); }

function ribbon(points, scale, halfWidth, drop = 0) {
  const path = new Path2D();
  const start = points[0].distance, end = points.at(-1).distance;
  for (const side of [1, -1]) {
    const ordered = side === 1 ? points : [...points].reverse();
    ordered.forEach((point, index) => {
      const taper = .74 + .26 * Math.min(1, (point.distance - start) / (9 * scale),
        (end - point.distance) / (11 * scale));
      const width = (halfWidth * side * taper * point.pressure + point.drift) * scale;
      const x = point.x + point.nx * width, y = point.y + point.ny * width;
      if (index === 0 && side === 1) path.moveTo(x, y + drop * scale);
      else path.lineTo(x, y + drop * scale);
    });
  }
  path.closePath();
  return path;
}

function traceGroundMark(path, point, scale, offsets) {
  offsets.forEach(([across, along], index) => {
    const x = point.x + (point.nx * (across + point.drift) + point.ny * along) * scale;
    const y = point.y + (point.ny * (across + point.drift) - point.nx * along) * scale;
    if (index === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
  path.closePath();
}

function groundMarks(brush, scale, first, last, main) {
  const stones = new Path2D(), joints = new Path2D();
  const { seed, surface } = brush;
  const step = (surface === 'stone' ? 8.5 : main ? 11.5 : 14) * scale;
  for (let slot = Math.ceil(first / step), distance = slot * step; distance < last; slot++, distance += step) {
    const position = distance + (.30 + .6 * hash2(seed, slot * 5)) * step;
    if (position >= last - 3 * scale || position <= first + 3 * scale) continue;
    const point = sampleAt(brush, position);
    const side = (hash2(seed, slot * 5 + 1) - .5) * (main ? 7.2 : 3.5);
    const size = .8 + 1.56 * hash2(seed, slot * 5 + 2);
    traceGroundMark(stones, point, scale,
      [[side - .59, -size], [side + .7, -size * .45], [side + .46, size], [side - .58, size * .48]]);
    if (main && surface !== 'dirt' && hash2(seed, slot * 5 + 3) > .32) {
      const edge = Math.sign(side) || 1;
      traceGroundMark(joints, point, scale, [[edge * 4.0, -.6], [side * .39, .28], [-edge * .85, 1.44],
        [side * .38, 1.08], [edge * 4.0, .1]]);
    }
    if (surface === 'dirt') {
      traceGroundMark(joints, point, scale,
        [[side - .67, -size * .65], [side + .36, -.65], [side + .62, size * 1.45], [side - .2, size * .6]]);
    }
  }
  if (surface === 'steps') {
    const span = Math.min(39 * scale, brush.distance * .24);
    const center = (.37 + .22 * hash2(seed, 112)) * brush.distance;
    const pace = Math.max(4.7 * scale, span / 7);
    for (let position = center - span / 2; position < center + span / 2; position += pace) {
      if (position <= first + 4 * scale || position >= last - 4 * scale) continue;
      const point = sampleAt(brush, position);
      const width = 4.85 * point.pressure;
      traceGroundMark(joints, point, scale, [[-width, -.55], [width, .2], [width, 1.45], [-width, .8]]);
      traceGroundMark(stones, point, scale, [[-width, -.94], [width, -.2], [width, .28], [-width, -.46]]);
    }
  }
  return { stones, joints };
}

function roadSection(brush, first, last) {
  return [sampleAt(brush, first), ...brush.samples.filter(point => point.distance > first && point.distance < last),
    sampleAt(brush, last)];
}

function pathsFor(brush, scale, main, progress, forward) {
  const cached = streetPaths.get(brush);
  if (progress === 1 && cached?.scale === scale && cached.main === main) return cached;
  const inset = clearance(brush, scale);
  const length = brush.distance - 2 * inset;
  const first = forward ? inset : inset + (1 - progress) * length;
  const last = forward ? inset + progress * length : brush.distance - inset;
  const points = roadSection(brush, first, last);
  const paths = { scale, main,
    cut:ribbon(points, scale, main ? 7.25 : 4.5, main ? 1.95 : 1.05),
    shoulder:ribbon(points, scale, main ? 6.95 : 4.26),
    bed:ribbon(points, scale, main ? 5.35 : 3.2),
    ...groundMarks(brush, scale, first, last, main),
  };
  if (progress === 1) streetPaths.set(brush, paths);
  return paths;
}

export function drawLingangRoadSurface(ctx, brush, { palette, scale, main, nearby, progress, forward }) {
  if (progress <= 0) return;
  const { cut, shoulder, bed, stones, joints } = pathsFor(brush, scale, main, progress, forward);
  const opacity = progress * (nearby || main ? 1 : .84);
  ctx.globalAlpha = opacity * (main ? .74 : .55);
  ctx.fillStyle = palette.cut;
  ctx.fill(cut);
  ctx.globalAlpha = opacity * .94;
  ctx.fillStyle = palette.shoulder;
  ctx.fill(shoulder);
  ctx.globalAlpha = opacity;
  ctx.fillStyle = brush.surface === 'dirt' && palette.dirt ? palette.dirt : main ? palette.bed : palette.trail;
  ctx.fill(bed);
  ctx.globalAlpha = opacity * .64;
  ctx.fillStyle = palette.seam;
  ctx.fill(joints);
  ctx.globalAlpha = opacity * (main ? .64 : .54);
  ctx.fillStyle = palette.stone;
  ctx.fill(stones);
}

export function drawLingangRoadRoute(ctx, brush, { palette, scale, main, progress, forward, alpha }) {
  if (progress <= 0 || alpha <= 0) return;
  const inset = clearance(brush, scale);
  const end = brush.distance - inset;
  const at = (forward ? progress : 1 - progress) * (brush.samples.length - 1);
  const i = Math.floor(at);
  const distance = lerp(brush.samples[i].distance, (brush.samples[i + 1] || brush.samples[i]).distance, at - i);
  const first = forward ? inset : Math.max(inset, distance);
  const last = forward ? Math.min(end, distance) : end;
  if (last <= first) return;
  const full = first === inset && last === end;
  const path = full ? pathsFor(brush, scale, main, 1, true).bed
    : ribbon(roadSection(brush, first, last), scale, main ? 5.35 : 3.2);
  ctx.fillStyle = palette.focus;
  ctx.globalAlpha = alpha * .72;
  ctx.fill(path);
}
