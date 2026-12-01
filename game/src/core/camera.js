import { renderScheduler } from './render-scheduler.js';
import { ease } from './motion-primitives.js';
import { cameraPanBounds, clampLingangArtworkPan, createMapDragMotion } from './map-drag-motion.js';
import { getLingangMapLayout, lingangArtworkBounds, lingangScenes } from './lingang-map-data.js';

  const SDT = window.SDT;

  function lingangOverviewZoom(camera, game = camera.layerGame) {
    const art = game && getLingangMapLayout(game) && lingangArtworkBounds[game.layerIdx];
    return art ? Math.max(.08, camera.viewW / (art.maxX - art.minX),
      camera.viewH / (art.maxY - art.minY)) : .08;
  }

  function clampLingangZoom(camera, zoom) {
    return Math.max(lingangOverviewZoom(camera), Math.min(2.45, zoom));
  }

  /** @constructor */
  function Camera(map, viewW, viewH) {
    this.map = map;
    this.viewW = viewW;
    this.viewH = viewH;
    this.cx = map.cols * map.tile / 2; // 视野中心（世界坐标）
    this.cy = map.rows * map.tile / 2;
    this.zoom = 1;
    this.frameMode = 'routes';
    this.panFrameMode = 'routes';
    this.detailInset = 0;
    this._lingangViews = new Map();
    this._pan = createMapDragMotion(this, {
      invalidate: active => {
        this._saveLingangManualView();
        if (active) renderScheduler.invalidateAnimation();
        else renderScheduler.invalidate();
      },
      reduced: () => SDT.Motion?.reduceMotion?.() || false,
    });
  }

  Camera.prototype.resize = function (w, h) {
    this._stopManualZoom();
    this._pan.cancel();
    this.viewW = w; this.viewH = h;
    this.clamp();
  };

  Camera.prototype.screenToWorld = function (sx, sy) {
    return {
      x: (sx - this.viewW / 2) / this.zoom + this.cx,
      y: (sy - this.viewH / 2) / this.zoom + this.cy,
    };
  };

  Camera.prototype.worldToScreen = function (wx, wy) {
    return {
      x: (wx - this.cx) * this.zoom + this.viewW / 2,
      y: (wy - this.cy) * this.zoom + this.viewH / 2,
    };
  };

  Camera.prototype.panBy = function (dx, dy) { // 屏幕像素位移
    if (this._pan.dragging) { this._pan.move(dx, dy); return; }
    this._stopGlide();
    this.frameMode = 'manual';
    this.cx -= dx / this.zoom;
    this.cy -= dy / this.zoom;
    this.clamp();
    this._saveLingangManualView();
  };

  Camera.prototype.zoomAt = function (sx, sy, factor, allowed = () => true, origin = null) { // 以屏幕点 (sx,sy) 为锚缩放
    if (!Number.isFinite(factor) || factor <= 0) return;
    if (this.layerGame && getLingangMapLayout(this.layerGame)) {
      this._zoomLingangAt(sx, sy, factor, allowed, origin);
      return;
    }
    this._stopGlide();
    this.frameMode = 'manual';
    const before = this.screenToWorld(sx, sy);
    this.zoom = Math.min(2.45, Math.max(0.08, this.zoom * factor));
    const after = this.screenToWorld(sx, sy);
    this.cx += before.x - after.x;
    this.cy += before.y - after.y;
    this.clamp();
  };

  // Panorama input keeps a target scale and eases only the displayed zoom.
  Camera.prototype._zoomLingangAt = function (sx, sy, factor, allowed, origin) {
    const previous = this._manualZoom;
    const old = origin ? this.zoom : previous?.target ?? this.zoom;
    const anchor = this.screenToWorld(origin?.x ?? sx, origin?.y ?? sy);
    this._stopGlide();
    this.frameMode = 'manual';
    const target = clampLingangZoom(this, old * factor);
    const positionAnchor = () => {
      this.cx = anchor.x - (sx - this.viewW / 2) / this.zoom;
      this.cy = anchor.y - (sy - this.viewH / 2) / this.zoom;
      this.clamp();
    };
    // Touch transforms follow the fingers directly, including midpoint movement.
    if (origin || typeof requestAnimationFrame !== 'function' || SDT.Motion?.reduceMotion?.()) {
      this.zoom = target; positionAnchor(); this._saveLingangManualView(); return;
    }
    if (target === this.zoom) return;
    const motion = { target, last:performance.now(), frame:null, game:this.layerGame,
      layer:this.layerGame.layerIdx };
    this._manualZoom = motion;
    const tick = now => {
      if (this._manualZoom !== motion) return;
      const game = motion.game;
      if (this.layerGame !== game || game.layerIdx !== motion.layer || !getLingangMapLayout(game) ||
          game.state !== 'idle' || game.battleActive || document.hidden || !allowed()) {
        this._stopManualZoom(); return;
      }
      const dt = Math.max(0, Math.min(.032, (now - motion.last) / 1000));
      motion.last = now;
      this.zoom += (target - this.zoom) * (1 - Math.exp(-15 * dt));
      const active = Math.abs(target - this.zoom) > .00001;
      if (!active) { this.zoom = target; this._manualZoom = null; }
      positionAnchor();
      this._saveLingangManualView();
      if (active) { renderScheduler.invalidateAnimation(); motion.frame = requestAnimationFrame(tick); }
      else renderScheduler.invalidate();
    };
    motion.frame = requestAnimationFrame(tick);
  };

  Camera.prototype._stopManualZoom = function () {
    if (this._manualZoom?.frame != null) cancelAnimationFrame(this._manualZoom.frame);
    this._manualZoom = null;
  };

  Camera.prototype.clamp = function () {
    if (this.layerGame && getLingangMapLayout(this.layerGame)) this.zoom = clampLingangZoom(this, this.zoom);
    const { minX, minY, maxX, maxY } = cameraPanBounds(this.map, this);
    this.cx = Math.min(maxX, Math.max(minX, this.cx));
    this.cy = Math.min(maxY, Math.max(minY, this.cy));
  };

  Camera.prototype.beginPan = function () {
    this._stopGlide(); this.frameMode = 'manual'; this._pan.begin(); this._saveLingangManualView();
  };
  Camera.prototype.endPan = function (allowed) { this._pan.release(allowed); };
  Camera.prototype.cancelPan = function (clamp = false) { this._pan.cancel(clamp); };

  Camera.prototype.focus = function (x, y) {
    this._stopGlide();
    this.cx = Number.isFinite(x) ? x : this.cx;
    this.cy = Number.isFinite(y) ? y : this.cy;
    this.clamp();
  };

  Camera.prototype._stopGlide = function (keepManualZoom = false) {
    if (!keepManualZoom) this._stopManualZoom();
    this._pan.cancel();
    if (this._glide?.frame != null) cancelAnimationFrame(this._glide.frame);
    this._glide = null;
  };

  const poseAxes = ['cx', 'cy', 'zoom'];
  const cameraPose = camera => ({ cx: camera.cx, cy: camera.cy, zoom: camera.zoom });

  /** Retarget a Lingang glide from the displayed pose and measured velocity. */
  Camera.prototype.glideTo = function (tx, ty, { zoom, dur = 460 } = {}) {
    const previous = this._glide;
    this._stopGlide();
    const from = cameraPose(this), game = this.layerGame, layer = game?.layerIdx;
    const layout = game && getLingangMapLayout(game), map = game?.layerData;
    const continued = layout && previous?.game === game && previous?.layer === layer && previous?.map === map;
    const velocity = continued ? previous.velocity : null;
    const targetZoom = Number.isFinite(zoom) ? Math.min(3.4, Math.max(.08, zoom)) : from.zoom;
    const to = {
      cx: Number.isFinite(tx) ? tx : from.cx,
      cy: Number.isFinite(ty) ? ty : from.cy,
      zoom: layout ? clampLingangZoom(this, targetZoom) : targetZoom,
    };
    const applyPose = (pose) => {
      Object.assign(this, pose);
      this.clamp();
    };
    if (!(dur > 0) || typeof requestAnimationFrame !== 'function' || SDT.Motion?.reduceMotion?.()) {
      applyPose(to);
      renderScheduler.invalidate();
      return;
    }
    const t0 = performance.now();
    const token = { game, layer, map, velocity: { cx: 0, cy: 0, zoom: 0, ...velocity }, lastAt: t0, frame: null };
    this._glide = token;
    const tick = (now) => {
      if (this._glide !== token) return;
      if (layout && (this.layerGame !== game || game.layerIdx !== layer || game.layerData !== map)) {
        this._glide = null;
        return;
      }
      const elapsed = Math.max(0, now - t0);
      const t = Math.min(1, elapsed / dur);
      const previousPose = cameraPose(this);
      const k = ease.cubicInOut(t);
      const tangent = t * (1 - t) ** 2;
      const pose = {};
      for (const axis of poseAxes) {
        pose[axis] = from[axis] + (to[axis] - from[axis]) * k + (velocity?.[axis] || 0) * dur * tangent;
      }
      pose.zoom = Math.min(3.4, Math.max(.08, pose.zoom));
      applyPose(pose);
      const delta = now - token.lastAt;
      if (delta > 0) {
        for (const axis of poseAxes) token.velocity[axis] = (this[axis] - previousPose[axis]) / delta;
      }
      token.lastAt = now;
      if (t < 1) {
        renderScheduler.invalidateAnimation();
        token.frame = requestAnimationFrame(tick);
      } else {
        this._glide = null;
        renderScheduler.invalidate();
      }
    };
    token.frame = requestAnimationFrame(tick);
  };

  Camera.prototype._syncLingangViews = function (game) {
    const map = getLingangMapLayout(game) ? game.layerData : null;
    const layer = map ? game.layerIdx : null;
    const changed = this._lingangLayer !== layer;
    if (this._lingangMap !== map) this._lingangViews.clear();
    if (changed || this._lingangMap !== map) {
      this._stopGlide();
      this._lingangOverviewReturn = null;
      if (map) this.frameMode = this.panFrameMode = 'routes';
    }
    this._lingangMap = map;
    this._lingangLayer = layer;
    return changed && map !== null;
  };

  Camera.prototype._saveLingangManualView = function () {
    const game = this.layerGame;
    if (this.frameMode === 'manual' && this._lingangMap && game?.layerData === this._lingangMap &&
        game.layerIdx === this._lingangLayer) {
      this._lingangViews.set(game.layerIdx, cameraPose(this));
    }
  };

  Camera.prototype.restoreLingangView = function (game) {
    if (!getLingangMapLayout(game) || this._lingangMap !== game.layerData) return false;
    const pose = this._lingangViews.get(game.layerIdx);
    if (!pose) return false;
    this._syncLingangViews(game);
    this.layerGame = game;
    this._stopGlide();
    Object.assign(this, pose);
    this.zoom = clampLingangZoom(this, this.zoom);
    clampLingangArtworkPan(this);
    this.frameMode = this.panFrameMode = 'manual';
    this._lingangOverviewReturn = null;
    renderScheduler.invalidate();
    return true;
  };

  Camera.prototype.toggleLingangOverview = function (game) {
    if (!getLingangMapLayout(game)) return this.frameExploration(game, true);
    this._syncLingangViews(game);
    if (this.frameMode === 'overview') {
      const prior = this._lingangOverviewReturn;
      if (!prior) return this.restoreLingangView(game) || this.frameExploration(game);
      this._lingangOverviewReturn = null;
      this._stopGlide();
      Object.assign(this, prior.pose);
      this.zoom = clampLingangZoom(this, this.zoom);
      clampLingangArtworkPan(this);
      this.frameMode = this.panFrameMode = prior.mode;
      return true;
    }
    this._saveLingangManualView();
    this._lingangOverviewReturn = { pose: cameraPose(this), mode: this.frameMode };
    return this.frameExploration(game, true);
  };

  Camera.prototype.fitBounds = function (bounds, padding = 96) {
    if (!bounds || !Number.isFinite(bounds.minX) || !Number.isFinite(bounds.maxX) ||
        !Number.isFinite(bounds.minY) || !Number.isFinite(bounds.maxY)) return false;
    const pad = Math.max(0, padding);
    const w = Math.max(1, bounds.maxX - bounds.minX + pad * 2);
    const h = Math.max(1, bounds.maxY - bounds.minY + pad * 2);
    this.zoom = Math.min(2.45, Math.max(0.4, Math.min(this.viewW / w, this.viewH / h)));
    this.focus((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2);
    return true;
  };

  Camera.prototype.fitLayer = function (game, padding = 96) {
    this.layerGame = game;
    const points = game && game.nodePos && game.nodePos[game.layerIdx];
    if (!points || !points.length) return false;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      if (!p) continue;
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    return this.fitBounds({ minX, minY, maxX, maxY }, padding);
  };

  // Reserve a side panel without changing world coordinates, hit testing or legal nodes.
  Camera.prototype.setDetailInset = function (width, { deferFrame = false } = {}) {
    const next = Math.min(this.viewW * .38, Math.max(0, Number(width) || 0));
    const old = this.detailInset || 0;
    if (next === old) return;
    this.detailInset = next;
    // Detail preview reserves space for the next explicit frame.
    if (deferFrame) return;
    this._stopGlide();
    this.cx += (next - old) / (2 * this.zoom);
    this.clamp();
    renderScheduler.invalidate();
  };

  Camera.prototype.frameExploration = function (game, overview = false, opts = null) {
    const changed = game && this._syncLingangViews(game);
    this.layerGame = game;
    if (changed && !overview && !opts?.centerArrival && this.restoreLingangView(game)) return true;
    if (!overview) this._saveLingangManualView();
    const li = game?.layerIdx;
    const points = game?.nodePos?.[li];
    const current = game?.layerData?.[li]?.logical?.[game.trackPos];
    if (!points?.length || !current) return false;
    if (!overview && !points[game.trackPos]) return false;
    const scene = getLingangMapLayout(game) && lingangScenes[li];
    if (scene && !overview && opts?.centerArrival) {
      this.lingangArrival = { map: game.layerData, layer: li, node: game.trackPos };
    }
    if (overview && scene) {
      const zoom = lingangOverviewZoom(this);
      if (opts?.glide) this.glideTo(scene.camera.x, scene.camera.y, { zoom, dur: opts.dur });
      else {
        this._stopGlide();
        this.zoom = zoom; this.cx = scene.camera.x; this.cy = scene.camera.y;
        clampLingangArtworkPan(this);
      }
      this.frameMode = 'overview'; this.panFrameMode = 'overview';
      return true;
    }
    const indices = new Set([game.trackPos]);
    for (const [nl, idx] of current.next || []) if (nl === li) indices.add(idx);
    // Full-layer framing changes only the camera: the renderer retains fog silhouettes
    // and the input path still rejects unknown nodes. Never mutate seen/visited here.
    if (overview) points.forEach((p, idx) => { if (p) indices.add(idx); });
    const visible = [...indices].map(idx => points[idx]).filter(Boolean);
    if (!visible.length) return false;
    const minX = Math.min(...visible.map(p => p.x)), maxX = Math.max(...visible.map(p => p.x));
    const minY = Math.min(...visible.map(p => p.y)), maxY = Math.max(...visible.map(p => p.y));
    // Badges and HUD use screen-space size, so world-space padding alone clips
    // names/statuses at the bottom. Reserve their envelope before fitting centres.
    const availableW = this.viewW - (this.detailInset || 0);
    const unit = this.viewW / 1280;
    const side = Math.min(availableW * .16, 120 * unit);
    const top = Math.min(this.viewH * .23, 105 * unit);
    const bottom = Math.min(this.viewH * .30, 190 * unit);
    const safeW = Math.max(1, availableW - side * 2);
    const safeH = Math.max(1, this.viewH - top - bottom);
    let zoom = Math.min(overview ? 2.45 : 3.4, Math.max(.08, Math.min(
      safeW / Math.max(1, maxX - minX), safeH / Math.max(1, maxY - minY))));
    let cx = (minX + maxX) / 2 + (this.detailInset || 0) / (2 * zoom);
    let cy = (minY + maxY) / 2 + (bottom - top) / (2 * zoom);
    if (!overview) {
      // Entry/current location stays in the centre, with at least one map step
      // of context on every side; asymmetric branches must not pull it aside.
      const anchor = points[game.trackPos];
      const halfW = Math.max(180, ...visible.map(p => Math.abs(p.x - anchor.x))) + 36;
      const halfH = Math.max(180, ...visible.map(p => Math.abs(p.y - anchor.y))) + 36;
      zoom = Math.min(2.45, Math.max(.08, Math.min(
        safeW / (halfW * 2), Math.max(1, Math.min(this.viewH / 2 - top, this.viewH / 2 - bottom)) / halfH)));
      if (scene) zoom = clampLingangZoom(this, Math.max(zoom * 1.08, lingangOverviewZoom(this) * 1.3));
      cx = anchor.x + (this.detailInset || 0) / (2 * zoom);
      cy = anchor.y;
    }
    // 显式定位默认同步落定；需要过渡的入口传入 glide。
    if (opts?.glide) this.glideTo(cx, cy, { zoom, dur: opts.dur });
    else { this._stopGlide(); this.zoom = zoom; this.cx = cx; this.cy = cy; }
    this.frameMode = overview ? 'overview' : 'routes';
    this.panFrameMode = this.frameMode;
    if (!opts?.glide && getLingangMapLayout(game)) this.clamp();
    return true;
  };

  // Travel owns the camera until arrival; manual input cancels that ownership.
  Camera.prototype.beginTravel = function () {
    this._stopGlide();
    const motion = { mode: this.frameMode, cx: this.cx, cy: this.cy, zoom: this.zoom };
    this.frameMode = 'travel';
    return motion;
  };

  Camera.prototype.updateTravel = function (motion, point, ahead, deltaMs) {
    if (!motion || this.frameMode !== 'travel') return;
    const inset = this.detailInset || 0, w = this.viewW - inset;
    const screen = this.worldToScreen(ahead.x, ahead.y);
    // Keep the player and a short look-ahead in a comfortable area, at fixed zoom.
    const dx = screen.x < w * .22 ? screen.x - w * .22 : screen.x > w * .78 ? screen.x - w * .78 : 0;
    const dy = screen.y < this.viewH * .24 ? screen.y - this.viewH * .24 : screen.y > this.viewH * .74 ? screen.y - this.viewH * .74 : 0;
    const k = 1 - Math.exp(-Math.min(64, Math.max(0, deltaMs)) / 85);
    this.cx += dx / this.zoom * k;
    this.cy += dy / this.zoom * k;
    // Large routes must not let the real position fall beyond the visible margins.
    const actual = this.worldToScreen(point.x, point.y);
    this.cx += (actual.x - Math.max(w * .12, Math.min(w * .88, actual.x))) / this.zoom;
    this.cy += (actual.y - Math.max(this.viewH * .14, Math.min(this.viewH * .86, actual.y))) / this.zoom;
    this.clamp();
  };

  Camera.prototype.endTravel = function (motion, game, animate = true) {
    if (!motion || this.frameMode !== 'travel') return;
    this.frameMode = motion.mode;
    if (motion.mode !== 'routes') return;
    const current = game.layerData?.[game.layerIdx]?.logical?.[game.trackPos];
    const points = [game.trackPos, ...(current?.next || []).filter(([li]) => li === game.layerIdx).map(([, idx]) => idx)]
      .map(idx => game.nodePos?.[game.layerIdx]?.[idx]).filter(Boolean);
    const availableW = this.viewW - (this.detailInset || 0);
    const outside = points.some(p => {
      const screen = this.worldToScreen(p.x, p.y);
      return screen.x < availableW * .1 || screen.x > availableW * .9 ||
        screen.y < this.viewH * .12 || screen.y > this.viewH * .88;
    });
    if (!outside) return;
    // Only an off-screen next decision changes framing; never zoom in at every stop.
    const from = { cx: this.cx, cy: this.cy, zoom: this.zoom };
    this.frameExploration(game);
    const zoom = Math.min(from.zoom, this.zoom);
    // The final zoom may be capped below the fitted zoom; keep the inset anchor
    // consistent with that final scale so arrival does not slide back sideways.
    const cx = this.cx + (this.detailInset || 0) / 2 * (1 / zoom - 1 / this.zoom), cy = this.cy;
    Object.assign(this, from);
    if (animate) this.glideTo(cx, cy, { zoom, dur: 360 });
    else { this.zoom = zoom; this.focus(cx, cy); }
  };

  // 世界空间命中半径：覆盖节点圆盘，同时保证低缩放下至少有稳定的屏幕目标尺寸。
  const nodeHitRadius = (zoom, minScreenPx = 28, minWorldPx = 34) =>
    Math.max(minWorldPx, minScreenPx / Math.max(0.4, Number(zoom) || 1));

  SDT.Camera = Camera;

export { nodeHitRadius, Camera, lingangOverviewZoom };
