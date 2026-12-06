import { spriteVertex, spriteFragment, screenVertex, screenFragment, groundRoadFragment, roadVertex, roadFragment } from './shaders.js';

import {RoadSurface} from './road-surface.js';



// World coordinates and rotation use the recovered map's downward-positive Y axis.

import {floor3Feather,floor3Motion} from './floor3-motion.js';
import {cityRefraction,floor4Motion} from './floor4-motion.js';
import {firstFloorBirdMotion,hasFirstFloorBirds,restoredBirds,restoredBirdSprite} from './first-floor-birds.js';
import {floor2Motion} from './floor2-motion.js';
import {extendBuilding5,floor2Feather,isFloor2Building5} from './floor2-edges.js';
import {hasPlanetOrbit,planetOrbitSprites} from './planet-orbit.js';
import {filterNodes,hasGlowFilter} from './floor2-filter.js';
import {isFloor3RedTexture,textureExtent} from './texture-extent.js';
import { lingangEntryAt, lingangEntryDistance, LINGANG_ENTRY_DARK } from '../lingang-map-entrance.js';
import { planFloorTextures, runtimeTextureSource, textureDimensions } from './texture-plan.js';

const entranceInks = [[.17,.23,.34], [.32,.24,.16], [.74,.44,.27], [.67,.64,.80]];
const blendModes = ['subtract', 'exclusion', 'pin light', 'lighten', 'linear dodge', 'overlay', 'hard light',
  'color dodge', 'hard mix', 'linear burn', 'color', 'saturation', 'luminosity', 'divide', 'linear light', 'vivid light', 'dissolve'];
const white = [1, 1, 1, 1];
const black = [0, 0, 0, 1];
const fullUV = [0, 0, 1, 1];
const revealDirection = [1, 0];
const bitmapColorOptions = Object.freeze(/** @type {const} */ ({
  premultiplyAlpha: 'none', colorSpaceConversion: 'none',
}));

/** @typedef {{canvas:HTMLCanvasElement,x:number,y:number,width:number,height:number}} LingangGroundFrame */

// Only decorative light, orbit and texture layers receive the HUD-local treatment.
const hudSceneryAccents = new Set([
  'map-nov14-f6ea50acbd-1', 'map-nov14-f6ea50acbd-3',
  'floor2-8', 'floor2-11', 'floor2-13', 'floor2-23',
  'psd-bdf24b26483e-3', 'psd-bdf24b26483e-4', 'psd-bdf24b26483e-7', 'psd-bdf24b26483e-11',
  'psd-cdbe2557cd5b-8', 'psd-cdbe2557cd5b-9', 'psd-cdbe2557cd5b-10',
  'psd-cdbe2557cd5b-11', 'psd-cdbe2557cd5b-12', 'psd-cdbe2557cd5b-13',
]);

function buildingInkGroups(sprites) {
  const groups = new Map();
  for (const sprite of sprites) {
    if (sprite.editorLocationId == null) continue;
    const halfWidth = Math.abs(sprite.width * sprite.scaleX) / 2;
    const halfHeight = Math.abs(sprite.height * sprite.scaleY) / 2;
    const sin = Math.abs(Math.sin(sprite.rotation || 0)), cos = Math.abs(Math.cos(sprite.rotation || 0));
    const x = halfWidth * cos + halfHeight * sin, y = halfHeight * cos + halfWidth * sin;
    const old = groups.get(sprite.editorLocationId);
    groups.set(sprite.editorLocationId, {
      left: Math.min(old?.left ?? Infinity, sprite.x - x), top: Math.min(old?.top ?? Infinity, sprite.y - y),
      right: Math.max(old?.right ?? -Infinity, sprite.x + x), bottom: Math.max(old?.bottom ?? -Infinity, sprite.y + y),
    });
  }
  return groups;
}

function expandSprite(scene, sprite, seconds) {
  if (isFloor2Building5(scene, sprite)) return extendBuilding5(sprite);
  if (hasPlanetOrbit(sprite)) return planetOrbitSprites(sprite, seconds);
  if (hasFirstFloorBirds(sprite)) return [restoredBirdSprite(sprite)];
  return [sprite];
}

function sceneTextureLayers(scene, sprites) {
  return sprites.flatMap(original => {
    const moving = original.motion || hasPlanetOrbit(original) || hasFirstFloorBirds(original) ||
      floor2Motion(scene, original, 0) || floor3Motion(scene, original, 0) || floor4Motion(scene, original, 0);
    return expandSprite(scene, original, 0).map(sprite => {
      const filtered = hasGlowFilter(scene, sprite);
      return { sprite, always: !!(moving || sprite.paperRepeat || sprite.featherPaper || filtered ||
        isFloor3RedTexture(scene, sprite)) };
    });
  });
}

function drawableSprites(scene) {
  return scene.sprites.filter(sprite => sprite.visible !== false && !sprite.cloud).sort((a, b) => a.order - b.order);
}

// Match the sprite vertex transform, including WebGL's bottom-left framebuffer origin.
function spritePixelRect(x, y, spriteWidth, spriteHeight, rotation, camera, width, height, pixelsPerWorld) {
  const sine = Math.abs(Math.sin(rotation)), cosine = Math.abs(Math.cos(rotation));
  const halfWidth = Math.abs(spriteWidth) * pixelsPerWorld / 2;
  const halfHeight = Math.abs(spriteHeight) * pixelsPerWorld / 2;
  const extentX = halfWidth * cosine + halfHeight * sine;
  const extentY = halfHeight * cosine + halfWidth * sine;
  const centerX = width / 2 + (x - camera.x) * pixelsPerWorld;
  const centerY = height / 2 - (y - camera.y) * pixelsPerWorld;
  // Include border pixels when the CPU and vertex shader round a corner differently.
  const left = Math.max(0, Math.floor(centerX - extentX) - 1);
  const bottom = Math.max(0, Math.floor(centerY - extentY) - 1);
  const right = Math.min(width, Math.ceil(centerX + extentX) + 1);
  const top = Math.min(height, Math.ceil(centerY + extentY) + 1);
  if (!(right > left && top > bottom)) return null;
  return { x:left, y:bottom, width:right - left, height:top - bottom };
}

export function sceneTextureUrls(scene) {
  return new Set(sceneTextureLayers(scene, drawableSprites(scene)).map(({ sprite }) => sprite.url));
}

export function sceneTextureUrl(scene, url) {
  return scene.assetUrls?.[url] || new URL(url, scene.assetBase || document.baseURI).href;
}

export class MapRenderer {

  constructor(canvas, scene, textureSources = new Map()) {

    this.canvas = canvas;

    this.scene = scene;
    this.textureSources = textureSources;
    this.loading = null;
    /** @type {((signal: AbortSignal, visible: () => string | undefined) => Promise<void>) | null} */
    this.waitForBackgroundTexture = null;
    /** @type {((signal: AbortSignal) => Promise<void> | null) | null} */
    this.waitForTextureUpload = null;
    this.allTexturesReady = null;
    this.onTextureStage = null;
    this.onPrefetchHit = null;
    this.qualityScale = 2;
    this.textureRevision = 0;
    this.textureBytes = 0;
    this.failedTextures = new Set();
    this.tryBackdropCache = true;

    this.camera = { ...scene.camera };
    /** @type {{width:number, height:number} | null} */
    this.viewport = null;
    /** @type {Set<string> | null} */
    this.nodeUnlocks = null;
    this.journey = null;
    this.transit = null;
    /** @type {HTMLCanvasElement | null} */
    this.fogCanvas = null;

    this.textures = new Map();

    this.programs = [];

    this.buffers = [];

    this.ready = false;

    this.dead = false;

    this.lost = false;

    this.onLost = event => {

      event.preventDefault();

      this.ready = false;

      this.lost = true;

      this.loading?.abort();

      this.reportError('地图绘图连接暂时中断，正在等待浏览器恢复。');

    };

    this.onRestored = () => {

      this.lost = false;

      this.init(this.onProgress).then(() => {

        this.canvas.dispatchEvent(new CustomEvent('map-render-restored', { bubbles: true }));

      }).catch(error => { if (!this.dead && !this.lost) this.reportError(`地图恢复失败：${error.message}`); });

    };

    canvas.addEventListener('webglcontextlost', this.onLost);

    canvas.addEventListener('webglcontextrestored', this.onRestored);

  }



  reportError(message) {

    this.lastError = message;

    this.canvas.dispatchEvent(new CustomEvent('map-render-error', {

      bubbles: true, detail: { message },

    }));

  }



  async compile(vertex, fragment, signal, completionStatus) {
    const gl = this.gl;
    const shaders = [];
    const program = gl.createProgram();
    try {
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.bindAttribLocation(program, 0, 'aPosition');
      gl.bindAttribLocation(program, 1, 'aUV');
      gl.bindAttribLocation(program, 2, 'aDistance');
      gl.linkProgram(program);

      // Submit all programs before checking completion. Checking the individual
      // shaders on the successful path would synchronously flush the GPU process.
      await Promise.resolve();
      signal.throwIfAborted();
      while (completionStatus && !gl.getProgramParameter(program, completionStatus)) {
        await new Promise(resolve => setTimeout(resolve, 8));
        signal.throwIfAborted();
      }
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const details = [gl.getProgramInfoLog(program), ...shaders.map(shader => gl.getShaderInfoLog(shader))];
        throw new Error(`地图着色器连接失败：${details.filter(Boolean).join('；')}`);
      }
      const uniforms = {};
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) {
        const { name } = gl.getActiveUniform(program, i);
        uniforms[name.replace('[0]', '')] = gl.getUniformLocation(program, name);
      }
      this.programs.push(program);
      return { program, uniforms };
    } catch (error) {
      gl.deleteProgram(program);
      throw error;
    } finally {
      for (const shader of shaders) gl.deleteShader(shader);
    }
  }



  /** @param {(complete:number, total:number) => void} [onProgress] */
  async init(onProgress = () => {}) {

    if (this.dead) throw new Error('地图渲染器已关闭。');
    this.loading?.abort();
    this.loading = new AbortController();
    this.allTexturesReady = null;
    const { signal } = this.loading;

    this.onProgress = onProgress;

    this.ready = false;

    this.gl = this.canvas.getContext('webgl', {

      alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false,

    });

    if (!this.gl) throw new Error('当前浏览器未提供 WebGL，请启用硬件加速后重试。');

    const gl = this.gl;

    this.blending = null;
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.programs = []; this.buffers = []; this.textures = new Map();
    this.attributeLocations = new WeakMap();

    this.target = null; this.baseTexture = null; this.picture = null; this.basePicture = null;
    this.previousBackdrop = null; this.blendBackdrop = null; this.tryBackdropCache = true;
    this.textureRevision = 0; this.textureBytes = 0; this.failedTextures.clear();

    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);

    const completionStatus = gl.getExtension?.('KHR_parallel_shader_compile')?.COMPLETION_STATUS_KHR;
    let roadProgram;
    try {
      [this.spriteProgram, this.screenProgram, this.groundRoadProgram, roadProgram] = await Promise.all([
        this.compile(spriteVertex, spriteFragment, signal, completionStatus),
        this.compile(screenVertex, screenFragment, signal, completionStatus),
        this.compile(spriteVertex, groundRoadFragment, signal, completionStatus),
        this.compile(roadVertex, roadFragment, signal, completionStatus),
      ]);
    } catch (error) {
      if (this.loading?.signal === signal) this.loading.abort();
      throw error;
    }
    signal.throwIfAborted();

    this.groundRoad = null;

    this.roadSurface = new RoadSurface(this, roadProgram);

    this.fogTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.fogTexture);this.textureParameters(gl.LINEAR);

    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));

    this.quad = this.makeBuffer([-.5, -.5, 0, 0, .5, -.5, 1, 0, -.5, .5, 0, 1, .5, .5, 1, 1]);

    this.screenQuad = this.makeBuffer([-1, -1, 1, -1, -1, 1, 1, 1]);

    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);

    const startedAt = performance.now();
    this.sprites = drawableSprites(this.scene);
    this.entranceGroups = buildingInkGroups(this.sprites);
    this.textureLayers = sceneTextureLayers(this.scene, this.sprites);
    const plan = planFloorTextures(this.textureLayers, this.camera, this.viewportRect());
    this.pendingTextures = new Set(plan.deferred);
    this.visibleTextures = plan.required;
    const viewport = this.viewportRect();
    this.plannedView = [this.camera.x, this.camera.y, this.camera.halfHeight, viewport.width, viewport.height];
    // Keep headroom for the next manual zoom step without uploading every native plate at full size.
    const initialZoom = viewport.height / (2 * this.camera.halfHeight);
    const viewDensity = Math.min(2.45, Math.max(1, initialZoom * 1.75)) * this.pixelRatio();
    const report = stage => this.onTextureStage?.(stage, { durationMs: performance.now() - startedAt,
      textures: this.textures.size, total: plan.all.size, failed: this.failedTextures.size,
      textureBytes: this.textureBytes });
    const upload = async url => {
      await this.uploadTexture(url, viewDensity * plan.all.get(url), signal);
      onProgress(this.textures.size, plan.all.size);
    };

    // Large authored layers have a serial lane even when they use a smaller rendition.
    const plates = [...plan.required].filter(url => runtimeTextureSource(this.scene, url, this.qualityScale).scale !== 1);
    const required = [...plan.required].filter(url => !plates.includes(url));
    const loadRequired = async urls => {
      for (const url of urls) await upload(url);
    };
    const loading = this.loading;
    try {
      const remaining = required.values();
      await Promise.all([
        loadRequired(plates),
        ...Array.from({ length: Math.min(plates.length ? 3 : 4, required.length) }, () => loadRequired(remaining)),
      ]);
    } catch (error) {
      loading.abort();
      throw error;
    }
    signal.throwIfAborted();

    this.resize();

    this.ready = true;
    report('required-ready');
    this.allTexturesReady = (async () => {
      while (!signal.aborted && this.pendingTextures.size) {
        const visible = () => [...this.visibleTextures].find(url => this.pendingTextures.has(url));
        let needed = visible();
        if (!needed && this.waitForBackgroundTexture) {
          await this.waitForBackgroundTexture(signal, visible);
          if (signal.aborted) return;
          needed = visible();
        }
        const url = needed ?? this.pendingTextures.values().next().value;
        try { await upload(url); }
        catch { if (!signal.aborted) this.failedTextures.add(url); }
        if (signal.aborted) return;
        this.pendingTextures.delete(url);
        if (this.visibleTextures.has(url)) this.onTextureStage?.('deferred-visible', { failed: this.failedTextures.has(url) });
      }
      if (!signal.aborted) report('all-ready');
    })();

  }

  pixelRatio() {
    const { width, height } = this.viewportRect();
    return Math.min(window.devicePixelRatio || 1, this.qualityScale, this.maxTextureSize / Math.max(width, height));
  }

  isFrameReady() {
    if (!this.ready) return false;
    if (!this.pendingTextures.size) return true;
    const { width, height } = this.viewportRect();
    const view = [this.camera.x, this.camera.y, this.camera.halfHeight, width, height];
    if (view.some((value, index) => value !== this.plannedView[index])) {
      this.plannedView = view;
      this.visibleTextures = planFloorTextures(this.textureLayers, this.camera, { width, height }).required;
    }
    return ![...this.visibleTextures].some(url => this.pendingTextures.has(url));
  }

  async uploadTexture(url, displayScale, signal) {
    signal.throwIfAborted();
    let selected = runtimeTextureSource(this.scene, url, this.qualityScale);
    let source;
    try {
      const runtimeUrl = this.scene.assetUrls?.[selected.url] || '';
      const usesWebP = /\.webp(?:[?#]|$)|^data:image\/webp;/.test(runtimeUrl);
      if ((selected.url !== url || usesWebP) && typeof createImageBitmap === 'function') {
        try { source = await this.decodeTextureBytes(selected.url, signal); }
        catch { signal.throwIfAborted(); }
      }
      source ??= await this.loadImage(selected.url, signal);
    }
    catch (error) {
      signal.throwIfAborted();
      if (selected.url === url) throw error;
      selected = { url, scale: 1 };
      source = await this.loadImage(url, signal);
    }
    let image = source;
    try {
      signal.throwIfAborted();
      const beforeResize = this.waitForTextureUpload?.(signal);
      if (beforeResize) await beforeResize;
      signal.throwIfAborted();
      const dimensions = textureDimensions(source.width, source.height, {
        displayScale: displayScale / selected.scale, maxTextureSize: this.maxTextureSize,
      });
      // If byte decoding fell back to an HTML image, decode before WebGL upload.
      if ((selected.url !== url && !('close' in source)) || dimensions.width !== source.width || dimensions.height !== source.height) {
        if (typeof createImageBitmap === 'function') {
          try { image = await createImageBitmap(source, { resizeWidth: dimensions.width, resizeHeight: dimensions.height,
            resizeQuality: 'high', ...bitmapColorOptions }); }
          catch { signal.throwIfAborted(); }
        }
        if (image.width > this.maxTextureSize || image.height > this.maxTextureSize) {
          const canvas = document.createElement('canvas');
          canvas.width = dimensions.width; canvas.height = dimensions.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error(`图层 ${url} 超出当前设备纹理上限 ${this.maxTextureSize}。`);
          ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
          if (image !== source && 'close' in image) image.close();
          image = canvas;
        }
      }
      const beforeUpload = this.waitForTextureUpload?.(signal);
      if (beforeUpload) await beforeUpload;
      signal.throwIfAborted();
      const gl = this.gl, texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      this.textureParameters(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      const error = gl.getError();
      if (error !== gl.NO_ERROR) {
        gl.deleteTexture(texture);
        throw new Error(`图层 ${url} 上传失败 (${error})。`);
      }
      this.textures.set(url, texture);
      this.textureRevision++;
      this.textureBytes += image.width * image.height * 4;
    } finally {
      if ('close' in image) image.close();
      if (source !== image && 'close' in source) source.close();
    }
  }

  // Passing an HTMLImageElement to createImageBitmap can decode and copy on
  // the calling thread. Decode the runtime WebP from bytes instead.
  async decodeTextureBytes(url, signal) {
    const source = sceneTextureUrl(this.scene, url);
    const cached = this.textureSources.get(source);
    let bytes = cached;
    if (!bytes) {
      const response = await fetch(source, { signal });
      if (!response.ok) throw new Error(`地图图层读取失败：${url}`);
      bytes = await response.blob();
    }
    signal.throwIfAborted();
    const bitmap = await createImageBitmap(bytes, bitmapColorOptions);
    if (signal.aborted) {
      bitmap.close();
      signal.throwIfAborted();
    }
    if (cached) {
      this.textureSources.delete(source);
      this.onPrefetchHit?.(cached.size);
    }
    return bitmap;
  }



  async loadImage(url, signal) {
    const source = sceneTextureUrl(this.scene, url);
    const load = src => new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const image = new Image();
      const settle = () => {
        image.onload = image.onerror = null;
        signal.removeEventListener('abort', stop);
      };
      const stop = () => { settle(); image.removeAttribute('src'); reject(signal.reason); };
      image.onload = () => { settle(); resolve(image); };
      image.onerror = () => { settle(); reject(new Error(`地图图层读取失败：${url}`)); };
      signal.addEventListener('abort', stop, { once: true });
      image.src = src;
    });
    const cached = this.textureSources.get(source);
    if (cached && typeof URL.createObjectURL === 'function') {
      const temporaryUrl = URL.createObjectURL(cached);
      try {
        const image = await load(temporaryUrl);
        signal.throwIfAborted();
        this.textureSources.delete(source);
        this.onPrefetchHit?.(cached.size);
        return image;
      }
      catch { signal.throwIfAborted(); }
      finally { URL.revokeObjectURL(temporaryUrl); }
    }
    return load(source);

  }



  makeBuffer(values) {

    const gl = this.gl, buffer = gl.createBuffer();

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);

    this.buffers.push(buffer);

    return buffer;

  }



  textureParameters(filter) {

    const gl = this.gl;

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  }



  viewportRect() {
    return this.viewport || this.canvas.getBoundingClientRect();
  }

  resize() {

    const gl = this.gl;

    if (!gl || this.lost || this.dead) return;

    const rect = this.viewportRect(), dpr = this.pixelRatio();

    const w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr));

    if (w > this.maxTextureSize || h > this.maxTextureSize) throw new Error('地图窗口超过当前设备绘图尺寸上限。');

    if (this.target && w === this.canvas.width && h === this.canvas.height) return;

    this.canvas.width = w; this.canvas.height = h;
    this.picture = null; this.basePicture = null; this.previousBackdrop = null;
    if (this.baseTexture) { gl.deleteTexture(this.baseTexture); this.baseTexture = null; }
    if (this.blendBackdrop) { gl.deleteTexture(this.blendBackdrop); this.blendBackdrop = null; }

    if (this.target) { gl.deleteTexture(this.target.texture); gl.deleteFramebuffer(this.target.framebuffer); }

    const texture = gl.createTexture(), framebuffer = gl.createFramebuffer();

    gl.bindTexture(gl.TEXTURE_2D, texture); this.textureParameters(gl.NEAREST);

    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);

    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('地图合成画布创建失败。');

    this.target = { texture, framebuffer };

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  }



  worldToScreen({ x, y }) {

    const { width, height } = this.viewportRect();

    const k = height / (2 * this.camera.halfHeight);

    return { x: (x - this.camera.x) * k + width / 2, y: (y - this.camera.y) * k + height / 2 };

  }



  screenToWorld({ x, y }) {

    const { width, height } = this.viewportRect();

    const k = 2 * this.camera.halfHeight / Math.max(height, 1);

    return { x: (x - width / 2) * k + this.camera.x, y: (y - height / 2) * k + this.camera.y };

  }



  cloudX(sprite, time) {

    if (!sprite.cloud) return sprite.x;

    // Preserve source rightward wrap, normalising its per-frame width term to 60 Hz.

    const speed = (this.scene.cloudsSpeed ?? 10) + sprite.width * .0001 * 60;

    const threshold = 1820 + sprite.width / 1.45, span = 1920 + sprite.width * 1.45;

    const x = sprite.x + Math.max(0, time) * speed;

    return x > threshold ? x - Math.ceil((x - threshold) / span) * span : x;

  }



  setBlend(enabled) {
    if (this.blending === enabled) return;
    const gl = this.gl;
    if (enabled) gl.enable(gl.BLEND);
    else gl.disable(gl.BLEND);
    this.blending = enabled;
  }

  /** @param {LingangGroundFrame} frame */
  drawGroundRoad(frame) {
    const gl = this.gl;
    const surface = this.groundRoad ||= { texture:gl.createTexture(), frame:null, width:0, height:0 };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, surface.texture);
    if (surface.frame !== frame) {
      const { width, height } = frame.canvas;
      if (surface.width === width && surface.height === height) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame.canvas);
      } else {
        this.textureParameters(gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame.canvas);
        surface.width = width;
        surface.height = height;
      }
      surface.frame = frame;
    }

    const { program, uniforms } = this.groundRoadProgram;
    this.setBlend(true);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    this.attribute(program, 'aPosition', 2, 16, 0);
    this.attribute(program, 'aUV', 2, 16, 8);
    gl.uniform1i(uniforms.uTexture, 0);
    gl.uniform2f(uniforms.uCamera, this.camera.x, this.camera.y);
    gl.uniform2f(uniforms.uViewport, this.canvas.width, this.canvas.height);
    gl.uniform1f(uniforms.uPixelsPerWorld, this.canvas.height / (2 * this.camera.halfHeight));
    gl.uniform2f(uniforms.uCenter, frame.x, frame.y);
    gl.uniform2f(uniforms.uSize, frame.width, frame.height);
    gl.uniform1f(uniforms.uRotation, 0);
    gl.uniform4f(uniforms.uUVRect, 0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  drawScreen(texture, entrance = null, applyFog = true) {
    const gl = this.gl, final = this.screenProgram;
    this.setBlend(false);
    gl.useProgram(final.program); gl.bindBuffer(gl.ARRAY_BUFFER, this.screenQuad);
    gl.disableVertexAttribArray(1);
    this.attribute(final.program, 'aPosition', 2, 8, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.fogTexture);
    if (applyFog && this.fogCanvas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.fogCanvas);
    gl.uniform1i(final.uniforms.uFog, 1);
    gl.uniform1f(final.uniforms.uEntryFogOpacity, applyFog ? entrance?.scenery ?? 1 : 0);
    gl.uniform2f(final.uniforms.uEntryLight, entrance?.paperLightPosition ?? 0, entrance?.paperLightStrength ?? 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(final.uniforms.uTexture, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  captureBackdrop(width, height) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    if (this.baseTexture) {
      gl.bindTexture(gl.TEXTURE_2D, this.baseTexture);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    } else {
      this.baseTexture = gl.createTexture();
      if (!this.baseTexture) { this.tryBackdropCache = false; return false; }
      gl.bindTexture(gl.TEXTURE_2D, this.baseTexture);
      this.textureParameters(gl.NEAREST);
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, width, height, 0);
    }
    if (gl.getError() === gl.NO_ERROR) return true;
    gl.deleteTexture(this.baseTexture);
    this.baseTexture = null;
    this.tryBackdropCache = false;
    return false;
  }

  copyBlendRegion(bounds, width, height) {
    const gl = this.gl;
    const allocate = !this.blendBackdrop;
    if (allocate) this.blendBackdrop = gl.createTexture();
    if (!this.blendBackdrop) return false;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.blendBackdrop);
    if (allocate) {
      this.textureParameters(gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    // Keep the copy at its original framebuffer coordinates for the fragment shader.
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, bounds.x, bounds.y, bounds.x, bounds.y, bounds.width, bounds.height);
    gl.activeTexture(gl.TEXTURE0);
    return true;
  }

  /**
   * @param {number} [timeSeconds]
   * @param {ReturnType<typeof import('../lingang-map-entrance.js').lingangEntryFrame>|null} [entrance]
   * @param {LingangGroundFrame|null} [groundRoadFrame]
   */
  render(timeSeconds = 0, entrance = null, groundRoadFrame = null) {

    if (!this.ready || this.dead || this.lost) return;

    this.resize();

    const gl = this.gl, { width, height } = this.canvas;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pictureKey = entrance || this.journey || this.transit ? null : [width, height, this.camera.x, this.camera.y,
      this.camera.halfHeight, timeSeconds, reduced,
      this.textureRevision, ...(this.nodeUnlocks || [])].join('|');
    if (pictureKey !== null && this.picture?.key === pictureKey && this.picture.road === groundRoadFrame) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      this.drawScreen(this.target.texture);
      return { backgroundReused: true, sceneRedrawn: false };
    }
    const reuseBackdrop = pictureKey !== null && this.basePicture === pictureKey && !!this.baseTexture;
    // An extra GPU copy pays off when the same environmental sample is used for another UI/route frame.
    const capture = this.tryBackdropCache && pictureKey !== null && !reuseBackdrop && (reduced || this.previousBackdrop === pictureKey);
    this.previousBackdrop = pictureKey;
    this.picture = null;
    if(this.animationStart===undefined)this.animationStart=timeSeconds;
    const animationSeconds=Math.max(0,timeSeconds-this.animationStart);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target.framebuffer);

    gl.viewport(0, 0, width, height);

    const paper = entrance ? entrance.paper : 1;
    const [r, g, b] = LINGANG_ENTRY_DARK;
    gl.clearColor((r + (245 - r) * paper) / 255, (g + (245 - g) * paper) / 255, (b + (240 - b) * paper) / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (reuseBackdrop) this.drawScreen(this.baseTexture, null, false);

    const p = this.spriteProgram, u = p.uniforms;

    gl.useProgram(p.program); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);

    this.attribute(p.program, 'aPosition', 2, 16, 0); this.attribute(p.program, 'aUV', 2, 16, 8);

    gl.uniform2f(u.uCamera, this.camera.x, this.camera.y); gl.uniform2f(u.uViewport, width, height);

    const pixelsPerWorld = height / (2 * this.camera.halfHeight);
    gl.uniform1f(u.uPixelsPerWorld, pixelsPerWorld);
    gl.uniform1i(u.uTexture, 0);
    gl.uniform1i(u.uBackdrop, 2);

    gl.activeTexture(gl.TEXTURE0);

    let roadDrawn=false, groundDrawn=false;

    const nodes=this.nodeUnlocks ? filterNodes(this.scene.regions,this.nodeUnlocks) : null;
    gl.uniform1i(u.uFilterCount,0);
    if(nodes?.length)gl.uniform3fv(u.uFilterNodes,nodes);
    const entryInk = entranceInks[this.scene.floor - 1] || entranceInks[0];
    const layers=this.sprites.flatMap(sprite=>expandSprite(this.scene, sprite, reduced ? 0 : animationSeconds));
    const backdropOrder = Math.min(this.scene.roadGroundOrder ?? 0, this.scene.road.surface.order);
    let backdropComplete = false;
    for (const s of layers) {

      if (!backdropComplete && s.order > backdropOrder) {
        backdropComplete = true;
        if (capture && this.captureBackdrop(width, height)) this.basePicture = pictureKey;
      }
      if (reuseBackdrop && !backdropComplete) continue;

      if (groundRoadFrame && !groundDrawn && s.order > (this.scene.roadGroundOrder ?? 0)) {
        this.drawGroundRoad(groundRoadFrame);
        gl.useProgram(p.program);
        groundDrawn = true;
      }

      if(!roadDrawn&&s.order>this.scene.road.surface.order){

        if(this.roadSurface.draw(this.journey, entrance?.roads ?? 1)){

          this.blending = true;
          gl.useProgram(p.program);gl.bindBuffer(gl.ARRAY_BUFFER,this.quad);

          this.attribute(p.program,'aPosition',2,16,0);this.attribute(p.program,'aUV',2,16,8);

        }

        roadDrawn=true;

      }

      // Offscreen deferred art has no part in the current blend or occlusion stack.
      const texture = this.textures.get(s.url);
      if (!texture) continue;
      const isBuilding = s.editorLocationId != null;
      const blendMode = blendModes.indexOf(s.blendMode) + 1;
      let entryOpacity = 1, spread = 1, ink = 0;
      const group = entrance && isBuilding ? this.entranceGroups.get(s.editorLocationId) : null;
      if (group) {
        const current = s.editorLocationId === this.currentRegionId;
        const distance = current ? 0 : lingangEntryDistance(
          entrance.focus, (group.left + group.right) / 2, (group.top + group.bottom) / 2,
        );
        spread = lingangEntryAt(entrance, 'buildings', distance);
        if (!spread) continue;
        const detail = lingangEntryAt(entrance, 'detail', distance);
        // Blend layers contain lighting and texture, including their neutral backing pixels.
        entryOpacity = blendMode ? spread * detail : spread;
        if (!blendMode) ink = 1 - detail;
      } else if (entrance) {
        // Form the first frame from paper stock; the printed chapter art follows.
        const birdLayer = s.url === restoredBirds || s.id === 'floor2-24' || s.psdSource?.path?.at(-1) === '飞鸟';
        entryOpacity = s.paperRepeat || s.entrancePaper ? entrance.paper
          : birdLayer ? entrance.birds ?? entrance.scenery : entrance.scenery;
      }
      if (entryOpacity === 0) continue;

      const glow = hasGlowFilter(this.scene, s);
      const board = this.scene.editorArtboard;
      const redTexture = board && isFloor3RedTexture(this.scene, s);
      const refraction = cityRefraction(this.scene, s, reduced ? 0 : animationSeconds);
      const geometry = glow || redTexture ? textureExtent(s, board) : refraction?.geometry;
      const motion = floor3Motion(this.scene, s, animationSeconds) ?? floor4Motion(this.scene, s, reduced ? 0 : animationSeconds)
        ?? floor2Motion(this.scene, s, animationSeconds) ?? firstFloorBirdMotion(this.scene, s, animationSeconds);
      const tide = s.motion === 'tide', phase = timeSeconds * Math.PI * 2 / 7.7;
      const lift = tide && this.transit ? -Math.sin(Math.PI * this.transit.progress) * 7 : 0;
      const x = (geometry?.x ?? motion?.x ?? this.cloudX(s, timeSeconds)) + (tide ? Math.sin(phase) * 4 : 0);
      const y = (geometry?.y ?? motion?.y ?? s.y) + (tide ? Math.sin(phase + .6) * 1.8 + lift : 0);
      const goldCloud = motion?.effect === 5;
      const spriteWidth = (geometry?.width ?? s.width * s.scaleX) * (motion?.widthScale ?? 1) * (goldCloud ? 1.34 : 1);
      const spriteHeight = (geometry?.height ?? s.height * s.scaleY) * (motion?.heightScale ?? 1) * (goldCloud ? 1.34 : 1);
      const spin = s.motion === 'rotate-ccw' ? -Math.PI * 2 * ((animationSeconds % (s.rotationPeriod || 90)) / (s.rotationPeriod || 90)) : 0;
      const rotation = (s.rotation || 0) + spin + (motion?.angle ?? 0);
      const bounds = spritePixelRect(x, y, spriteWidth, spriteHeight, rotation, this.camera, width, height, pixelsPerWorld);
      if (!bounds) continue;

      if (group) gl.uniform4f(u.uEntryBounds, group.left, group.top, group.right - group.left, group.bottom - group.top);

      gl.uniform4f(u.uEntryInk, entryInk[0], entryInk[1], entryInk[2], ink);
      gl.uniform1f(u.uEntrySpread, spread);
      gl.uniform1f(u.uEntryOpacity, entryOpacity);
      const copied = blendMode && this.copyBlendRegion(bounds, width, height);
      this.setBlend(!copied);
      gl.uniform1f(u.uBlendMode, copied ? blendMode : 0);
      gl.uniform1f(u.uPaperRepeat,s.paperRepeat?1:0);
      gl.uniform1f(u.uFeatherPaper,s.featherPaper?1:0);
      gl.uniform2fv(u.uEdgeFeather,this.scene.floor===3?floor3Feather(s):floor2Feather(this.scene,s));
      gl.uniform1f(u.uDiffuseTail,s.diffuseTail??0);
      if(refraction){
        gl.uniform4fv(u.uCityAir,refraction.parameters);
        gl.uniform4fv(u.uCityCrop,refraction.crop);
      }else gl.uniform4f(u.uCityAir,0,0,0,0);
      if(redTexture)gl.uniform4f(u.uArtboardClip,board.left,board.top,board.left+board.width,board.top+board.height);
      else gl.uniform4f(u.uArtboardClip,0,0,0,0);
      const count=glow&&nodes?nodes.length/3:0;
      gl.uniform1i(u.uFilterCount,count);
      gl.bindTexture(gl.TEXTURE_2D, texture);

      gl.uniform2f(u.uCenter, x, y);
      gl.uniform1i(u.uFloorEffect,reduced&&(motion?.effect===3||this.scene.floor===2)?0:motion?.effect??0);
      gl.uniform1f(u.uFloorPhase,motion?.phase??0);
      gl.uniform1f(u.uFloorGain,motion?.gain??1);
      if(motion?.anchors){
        gl.uniform2fv(u.uBirdAnchors,motion.anchors);
        gl.uniform1i(u.uBirdCount,motion.anchors.length/2);
      }

      gl.uniform2f(u.uSize, spriteWidth, spriteHeight);

      gl.uniform4fv(u.uUVRect,goldCloud?[-.17,-.17,1.34,1.34]:geometry?.uv??s.uvRect??fullUV);

      gl.uniform1f(u.uRotation, rotation);

      const color = s.color || white, m = s.material;
      gl.uniform4f(u.uColor, color[0], color[1], color[2], color[3] * (motion?.opacity ?? 1));
      gl.uniform4fv(u.uTint, m?.tint || white);
      gl.uniform1f(u.uUseSwap, m?.useSwap ? 1 : 0);
      if (m?.useSwap) {
        gl.uniform4fv(u.uOriginal1, m.original1 || black);
        gl.uniform4fv(u.uOriginal2, m.original2 || black);
        gl.uniform4fv(u.uReplacement, m.replacement || white);
        gl.uniform1f(u.uPrecision, m.precision ?? .9);
        gl.uniform1f(u.uSwapProgress, m.swapProgress ?? 1);
      }
      const crossing = s.passageInk && this.transit?.gate.id === s.passageId;
      const reveal = crossing || m?.reveal;
      gl.uniform1f(u.uReveal, reveal ? 1 : 0);
      gl.uniform1f(u.uGraphicInk, m?.graphicInk ? 1 : 0);
      gl.uniform1f(u.uHudQuiet, isBuilding ? .36 : hudSceneryAccents.has(s.id) ? .64 : 0);
      if (reveal) {
        gl.uniform1f(u.uProgress, crossing ? Math.max(0, Math.min(1, (this.transit.progress - .08) / .65)) : m?.progress ?? 1);
        gl.uniform1f(u.uSmoothness, crossing ? .035 : m?.smoothness || 0);
        gl.uniform2fv(u.uDirection, m?.direction?.slice(0, 2) || revealDirection);
      }

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    }

    if (capture && !backdropComplete && this.captureBackdrop(width, height)) this.basePicture = pictureKey;
    if (groundRoadFrame && !groundDrawn) this.drawGroundRoad(groundRoadFrame);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.drawScreen(this.target.texture, entrance);
    if (pictureKey !== null) this.picture = { key: pictureKey, road: groundRoadFrame };
    return { backgroundReused: reuseBackdrop, sceneRedrawn: true };

  }



  attribute(program, name, size, stride, offset) {

    const gl = this.gl;
    let locations = this.attributeLocations.get(program);
    if (!locations) {
      locations = new Map();
      this.attributeLocations.set(program, locations);
    }
    if (!locations.has(name)) locations.set(name, gl.getAttribLocation(program, name));
    const location = locations.get(name);

    gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);

  }



  destroy({ keepContext = false } = {}) {

    if (this.dead) return;
    this.dead = true; this.ready = false;
    this.loading?.abort();
    this.textureSources.clear();

    this.canvas.removeEventListener('webglcontextlost', this.onLost);

    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);

    const gl = this.gl;

    if (!gl || this.lost) return;

    for (const texture of this.textures.values()) gl.deleteTexture(texture);

    for (const buffer of this.buffers) gl.deleteBuffer(buffer);

    for (const program of this.programs) gl.deleteProgram(program);

    if(this.fogTexture)gl.deleteTexture(this.fogTexture);
    if (this.groundRoad) gl.deleteTexture(this.groundRoad.texture);
    if(this.blendBackdrop)gl.deleteTexture(this.blendBackdrop);
    if (this.baseTexture) gl.deleteTexture(this.baseTexture);

    if (this.target) { gl.deleteTexture(this.target.texture); gl.deleteFramebuffer(this.target.framebuffer); }

    if (!keepContext) gl.getExtension('WEBGL_lose_context')?.loseContext();

  }

}
