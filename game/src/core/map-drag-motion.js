import { inertia } from 'motion';
import { getLingangMapLayout, lingangArtworkBounds, lingangScenes } from './lingang-map-data.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function artworkPanBounds(camera) {
  const game = camera.layerGame;
  const art = game && getLingangMapLayout(game) && lingangArtworkBounds[game.layerIdx];
  if (!art) return null;
  const halfW = camera.viewW / (2 * camera.zoom);
  const halfH = camera.viewH / (2 * camera.zoom);
  const midX = (art.minX + art.maxX) / 2, midY = (art.minY + art.maxY) / 2;
  return {
    minX: Math.min(midX, art.minX + halfW), maxX: Math.max(midX, art.maxX - halfW),
    minY: Math.min(midY, art.minY + halfH), maxY: Math.max(midY, art.maxY - halfH),
  };
}

export function clampLingangArtworkPan(camera) {
  const art = artworkPanBounds(camera);
  if (!art) return;
  camera.cx = clamp(camera.cx, art.minX, art.maxX);
  camera.cy = clamp(camera.cy, art.minY, art.maxY);
}

export function cameraPanBounds(map, camera = {}) {
  const points = camera.layerGame?.nodePos?.[camera.layerGame.layerIdx];
  const sceneBounds = camera.layerGame && getLingangMapLayout(camera.layerGame)?.layerBounds[camera.layerGame.layerIdx];
  let minX = 0, minY = 0, maxX = map.cols * map.tile, maxY = map.rows * map.tile;
  if (sceneBounds) {
    ({ minX, minY, maxX, maxY } = sceneBounds);
    if (points?.length) {
      minX = Math.max(minX, Math.min(...points.map(point => point.x)) - 90);
      maxX = Math.min(maxX, Math.max(...points.map(point => point.x)) + 90);
      minY = Math.max(minY, Math.min(...points.map(point => point.y)) - 90);
      maxY = Math.min(maxY, Math.max(...points.map(point => point.y)) + 90);
    }
  } else if (points?.length) {
    minX = minY = Infinity; maxX = maxY = -Infinity;
    for (const point of points) {
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
    }
    if (!Number.isFinite(minX)) return { minX:camera.cx, maxX:camera.cx, minY:camera.cy, maxY:camera.cy };
  }
  const zoom = camera.zoom || 1, width = camera.viewW || 0, height = camera.viewH || 0;
  const inset = camera.detailInset || 0, available = Math.max(0, width - inset);
  const unit = width / 1280;
  if (!sceneBounds && points?.length && camera.frameMode !== 'overview' && camera.panFrameMode !== 'overview') {
    // Edge nodes can occupy the centre too; retain surrounding space instead
    // of pushing an entry back inside the full layer's bounding box.
    const margin = 160 * unit / zoom, shift = inset / (2 * zoom);
    return { minX:minX + shift - margin, maxX:maxX + shift + margin,
      minY:minY - margin, maxY:maxY + margin };
  }
  const side = sceneBounds ? 0 : Math.min(available * .16, 120 * unit);
  const top = sceneBounds ? 0 : Math.min(height * .23, 105 * unit);
  const bottom = sceneBounds ? 0 : Math.min(height * .30, 190 * unit);
  // Keep the padded node envelope inside the usable viewport. If it fits on an
  // axis, allow only a small margin around its centre for comfortable dragging.
  const axis = (min, max, size, before, after, offset = 0) => {
    const low = min + (size / 2 - before + offset) / zoom;
    const high = max - (size / 2 - after - offset) / zoom;
    const slack = Math.min(size * (sceneBounds ? .03 : .12), (sceneBounds ? 16 : 80) * unit) / zoom;
    return low <= high ? [low - slack, high + slack] : [(low + high) / 2 - slack, (low + high) / 2 + slack];
  };
  const x = axis(minX, maxX, available, side, side, inset / 2);
  const y = axis(minY, maxY, height, top, bottom);
  const arrival = camera.lingangArrival, game = camera.layerGame;
  if (sceneBounds && points?.length && camera.frameMode !== 'overview' && arrival?.map === game.layerData &&
      arrival.layer === game.layerIdx && arrival.node === game.trackPos) {
    // A gate near the edge still needs room for a centred arrival and the first pan.
    const gate = points[arrival.node];
    const cx = gate.x + inset / (2 * zoom);
    x[0] = Math.min(x[0], cx); x[1] = Math.max(x[1], cx);
    y[0] = Math.min(y[0], gate.y); y[1] = Math.max(y[1], gate.y);
  }
  const art = artworkPanBounds(camera);
  return art ? {
    minX: clamp(x[0], art.minX, art.maxX), maxX: clamp(x[1], art.minX, art.maxX),
    minY: clamp(y[0], art.minY, art.maxY), maxY: clamp(y[1], art.minY, art.maxY),
  } : { minX:x[0], maxX:x[1], minY:y[0], maxY:y[1] };
}

const rubber = (value, min, max, limit) => {
  const edge = value < min ? min : value > max ? max : value;
  const distance = value - edge;
  return edge + distance * .35 / (1 + Math.abs(distance) / limit);
};

const panoramaStretch = (value, min, max, limit) => {
  const edge = Math.max(min, Math.min(max, value));
  const distance = value - edge;
  return edge + distance * .55 / (1 + Math.abs(distance) * .55 / limit);
};

const panoramaRawPosition = (value, min, max, limit) => {
  const edge = Math.max(min, Math.min(max, value));
  const distance = value - edge;
  return edge + distance / (.55 * Math.max(.01, 1 - Math.abs(distance) / limit));
};

// Pointer movement stays direct. Only release uses the existing Motion inertia
// generator; the camera owns its rAF and can cancel it with any new input.
export function createMapDragMotion(camera, {
  invalidate = /** @type {(active:boolean)=>void} */ (() => {}), now = () => performance.now(),
  requestFrame = callback => requestAnimationFrame(callback),
  cancelFrame = frame => cancelAnimationFrame(frame), reduced = () => false,
} = {}) {
  let dragging = false, frame = null, version = 0, rawX = 0, rawY = 0, samples = [];
  let scene = null, velocityX = 0, velocityY = 0, lastMove = 0;
  const panoramaLimit = () => Math.max(1, 64 * camera.viewW / 1280) / camera.zoom;
  const sample = () => {
    const time = now();
    samples.push({ time, x:camera.cx, y:camera.cy });
    while (samples.length > 2 && samples[1].time < time - 100) samples.shift();
  };
  function cancel(clamp = false) {
    version++; dragging = false; samples = [];
    if (frame != null) cancelFrame(frame);
    frame = null;
    if (clamp) { camera.clamp(); invalidate(false); }
  }
  return {
    get dragging() { return dragging; },
    get animating() { return frame != null; },
    cancel,
    begin() {
      cancel(); dragging = true; rawX = camera.cx; rawY = camera.cy; sample();
      scene = camera.layerGame && getLingangMapLayout(camera.layerGame) && lingangScenes[camera.layerGame.layerIdx];
      if (scene) {
        const { minX, maxX, minY, maxY } = cameraPanBounds(camera.map, camera);
        const limit = panoramaLimit();
        rawX = panoramaRawPosition(rawX, minX, maxX, limit);
        rawY = panoramaRawPosition(rawY, minY, maxY, limit);
      }
      velocityX = velocityY = 0; lastMove = now();
    },
    move(dx, dy) {
      if (!dragging) return;
      const bounds = cameraPanBounds(camera.map, camera);
      rawX -= dx / camera.zoom; rawY -= dy / camera.zoom;
      if (scene) {
        const time = now(), dt = Math.max(.008, (time - lastMove) / 1000);
        const width = scene.panoramaFrame.width, height = scene.panoramaFrame.height;
        const limit = panoramaLimit();
        const oldX = camera.cx, oldY = camera.cy;
        camera.cx = panoramaStretch(rawX, bounds.minX, bounds.maxX, limit);
        camera.cy = panoramaStretch(rawY, bounds.minY, bounds.maxY, limit);
        clampLingangArtworkPan(camera);
        velocityX = .25 * velocityX + .75 * Math.max(-width, Math.min(width, (camera.cx - oldX) / dt));
        velocityY = .25 * velocityY + .75 * Math.max(-height, Math.min(height, (camera.cy - oldY) / dt));
        lastMove = time; invalidate(true); return;
      }
      const limit = 80 / camera.zoom;
      camera.cx = rubber(rawX, bounds.minX, bounds.maxX, limit);
      camera.cy = rubber(rawY, bounds.minY, bounds.maxY, limit);
      sample(); invalidate(false);
    },
    release(allowed = () => true) {
      if (!dragging) return;
      dragging = false;
      if (reduced() || !allowed()) { cancel(true); return; }
      if (scene) {
        if (now() - lastMove > 90) velocityX = velocityY = 0;
        const token = ++version, game = camera.layerGame, layer = game.layerIdx;
        let last = now();
        const tick = time => {
          if (token !== version) return;
          frame = null;
          if (!allowed() || camera.layerGame !== game || game.layerIdx !== layer || !getLingangMapLayout(game)) { cancel(true); return; }
          const dt = Math.max(0, Math.min(.032, (time - last) / 1000)); last = time;
          const bounds = cameraPanBounds(camera.map, camera);
          const advance = (position, speed, min, max, slack) => {
            const outside = position - Math.max(min, Math.min(max, position));
            speed = (speed - outside * 125 * dt) * Math.exp(-(outside ? 22 : 5) * dt);
            position += speed * dt;
            if (position < min - slack || position > max + slack) {
              position = Math.max(min - slack, Math.min(max + slack, position)); speed *= -.22;
            }
            return [position, speed];
          };
          const limit = panoramaLimit();
          [camera.cx, velocityX] = advance(camera.cx, velocityX, bounds.minX, bounds.maxX, limit);
          [camera.cy, velocityY] = advance(camera.cy, velocityY, bounds.minY, bounds.maxY, limit);
          const nextX = camera.cx, nextY = camera.cy;
          clampLingangArtworkPan(camera);
          if (camera.cx !== nextX) velocityX = 0;
          if (camera.cy !== nextY) velocityY = 0;
          const outside = Math.max(bounds.minX - camera.cx, camera.cx - bounds.maxX, bounds.minY - camera.cy, camera.cy - bounds.maxY, 0);
          const active = Math.max(Math.abs(velocityX), Math.abs(velocityY)) * camera.zoom > 5 || outside * camera.zoom > .25;
          invalidate(active);
          if (active) frame = requestFrame(tick);
          else { camera.clamp(); samples = []; }
        };
        frame = requestFrame(tick); return;
      }
      const start = samples[0], last = samples.at(-1), releasedAt = now();
      const held = !last || releasedAt - last.time > 90;
      const dt = Math.max(8, (last?.time || 0) - (start?.time || 0));
      const cap = 2400 / camera.zoom;
      const speed = axis => held ? 0 : Math.max(-cap, Math.min(cap, ((last?.[axis] || 0) - (start?.[axis] || 0)) / dt * 1000));
      const bounds = cameraPanBounds(camera.map, camera);
      const options = { power:.24, timeConstant:240, bounceStiffness:480, bounceDamping:42,
        restDelta:.25 / camera.zoom, restSpeed:5 / camera.zoom };
      const x = inertia({ ...options, keyframes:[camera.cx], velocity:speed('x'), min:bounds.minX, max:bounds.maxX });
      const y = inertia({ ...options, keyframes:[camera.cy], velocity:speed('y'), min:bounds.minY, max:bounds.maxY });
      const token = ++version;
      const tick = time => {
        if (token !== version) return;
        frame = null;
        if (!allowed()) { cancel(true); return; }
        const elapsed = Math.max(0, time - releasedAt), sx = x.next(elapsed), sy = y.next(elapsed);
        camera.cx = sx.value; camera.cy = sy.value;
        const active = !(sx.done && sy.done);
        invalidate(active);
        if (active) frame = requestFrame(tick);
        else { camera.clamp(); samples = []; }
      };
      frame = requestFrame(tick);
    },
  };
}
