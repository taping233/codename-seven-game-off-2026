import { lingangAssetUrl, lingangScenes } from '../core/lingang-map-data.js';
import { isTurbo } from '../core/turbo.js';
import { LINGANG_NODE_CLICK_SPEED } from '../core/lingang-map-markers.js';
import { Art } from '../core/art.js';
import { characterFor } from '../core/characters.js';
import { translateGameText, uiText } from './game-language.js';

import '../../css/lingang-map-hud.css';
import '../../css/lingang-map-hud-light.css';

/**
 * @typedef {import('../hub/game.store.types.js').RuntimeNode} MapNode
 * @typedef {Pick<import('../hub/game.store.types.js').GameState,
 * 'runActive'|'nestActive'|'battleActive'|'state'|'layerIdx'|'trackPos'|'hp'|'maxHp'|'coins'|'cam'|'visited'|'characterId'|'myClass'|'devMode'|'layerData'>} HudGame
 * @typedef {{preview?:MapNode|null, name?:string, notes?:string[], actionLabel?:string, canEnter?:boolean, endedLabel?:string}} HudPreview
 * @typedef {{li:number,idx:number}} HudTarget
 */

const ART_WIDTH = 5760;
const ART_HEIGHT = 572;
// Bounds of the red paint inside the gold border in psd-fixed-hud.png.
const HEALTH_PAINT = [[604, 194], [1891, 194], [1593, 270], [681, 270]];
const HEALTH_LEFT = HEALTH_PAINT[0][0];
const HEALTH_RIGHT = HEALTH_PAINT[1][0];
const PRINTED_HP = { left: 832, top: 72, right: 992, bottom: 169 };
// Inner and outer edges of the original frame in packaged artwork pixels.
const AVATAR_WINDOW = { x: 157, y: 27, width: 523, height: 523 };
const AVATAR_FRAME = { x: 135, y: 6, width: 566, height: 566 };
const AVATAR_DIAMOND = [[.503, 0], [1, .503], [.499, 1], [0, .497]];
const AVATAR_CLIP = `polygon(${AVATAR_DIAMOND.map(([x, y]) => `${x * 100}% ${y * 100}%`).join(', ')})`;
function traceAvatarDiamond(ctx, { x, y, width, height }) {
  for (const [index, [dx, dy]] of AVATAR_DIAMOND.entries()) {
    if (index === 0) ctx.moveTo(x + dx * width, y + dy * height);
    else ctx.lineTo(x + dx * width, y + dy * height);
  }
  ctx.closePath();
}
const PORTRAIT_ART_END = 12.2;
const HEALTH_ART_END = 40;
const TOOLS_ART_START = 72;
const PANEL_CLOSE_MS = 1200;
const HOVER_LEAVE_MS = 80;
const ICONS = [
  { asset: 'star', action: null, label: '金币', x: 4403, y: 95, width: 516, height: 208 },
  { asset: 'emblem', action: 'bag', label: '打开背包', x: 5037, y: 58, width: 259, height: 245 },
  { asset: 'gear', action: 'menu', label: '打开菜单', x: 5456, y: 70, width: 233, height: 233 },
];
const PANEL_DESIGNS = [
  { width: 800, height: 186 },
  { width: 642, height: 150 },
  { width: 680, height: 158 },
  { width: 672, height: 157 },
];
const floorPositionText = floor => uiText(`当前位置：第${floor}层`, `Current Location: Floor ${floor}`);

/** @param {Element} element @param {string} name @param {string} value */
function updateAttribute(element, name, value) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** @param {HTMLElement} element @param {string} name @param {string|null} value */
function updateStyle(element, name, value) {
  if (element.style.getPropertyValue(name) === (value ?? '')) return;
  if (value === null) element.style.removeProperty(name);
  else element.style.setProperty(name, value);
}

/** @param {HTMLElement} element @param {{x:number,y:number,width:number,height:number}} box */
function artworkPosition(element, box) {
  Object.assign(element.style, {
    left: `${box.x / ART_WIDTH * 100}%`, top: `${box.y / ART_HEIGHT * 100}%`,
    width: `${box.width / ART_WIDTH * 100}%`, height: `${box.height / ART_HEIGHT * 100}%`,
  });
}

/** Composite the live map HUD into the paper surface used by floor transitions.
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLElement} viewport
 * @param {{left:number,top:number}} canvasBounds
 * @param {{floor:number,includeFloorMarker?:boolean}} options
 */
export function paintLingangMapHudSnapshot(ctx, viewport, canvasBounds, { floor, includeFloorMarker = true }) {
  const root = /** @type {HTMLElement|null} */ (viewport.querySelector('.lingang-game-ui'));
  if (!root || root.hidden) return;
  const view = viewport.ownerDocument.defaultView;
  const plate = /** @type {HTMLElement} */ (root.querySelector('.lg-hud-plate'));
  const arriving = plate.hasAttribute('data-player-arriving');
  const toolsReveal = arriving ? Number(plate.style.getPropertyValue('--lg-entry-portrait')) : 1;
  const healthReveal = arriving ? Number(plate.style.getPropertyValue('--lg-entry-health')) : 1;
  const healthFillReveal = arriving ? Number(plate.style.getPropertyValue('--lg-entry-health-fill')) : 1;
  const opacityOf = style => style.opacity === '' ? 1 : Number(style.opacity);
  const boxOf = element => {
    const rect = element.getBoundingClientRect();
    return { x: rect.left - canvasBounds.left, y: rect.top - canvasBounds.top, width: rect.width, height: rect.height };
  };
  const toolBacking = () => {
    const element = root.querySelector('.lg-hud-backing');
    if (!element) return;
    const style = view.getComputedStyle(element);
    const ink = style.getPropertyValue('--lg-backing-ink');
    if (!ink) return;
    const box = boxOf(element);
    if (!box.width || !box.height) return;
    const radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius];
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.width, box.height, radii.map(radius => parseFloat(radius) || 0));
    ctx.fillStyle = style.backgroundColor;
    ctx.fill();
    ctx.strokeStyle = style.borderTopColor;
    ctx.lineWidth = parseFloat(style.borderTopWidth) || 1;
    ctx.stroke();
  };
  const image = (selector, span = null, reveal = 1) => {
    const element = /** @type {HTMLImageElement|null} */ (root.querySelector(selector));
    if (!reveal || !element || element.hidden || !element.complete || !element.naturalWidth) return;
    const style = view.getComputedStyle(element);
    if (style.display === 'none') return;
    const box = boxOf(element);
    if (!box.width || !box.height) return;
    ctx.save(); ctx.filter = style.filter || 'none';
    ctx.globalAlpha *= reveal * opacityOf(style) * opacityOf(view.getComputedStyle(element.parentElement));
    if (span) {
      ctx.beginPath();
      ctx.rect(box.x + box.width * span[0] / 100, box.y, box.width * (span[1] - span[0]) / 100, box.height);
      ctx.clip();
    }
    if (element.classList.contains('lg-hud-original')) {
      const { left, top, right, bottom } = PRINTED_HP;
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.width, box.height);
      ctx.rect(box.x + left / ART_WIDTH * box.width, box.y + top / ART_HEIGHT * box.height,
        (right - left) / ART_WIDTH * box.width, (bottom - top) / ART_HEIGHT * box.height);
      traceAvatarDiamond(ctx, {
        x: box.x + box.width * AVATAR_FRAME.x / ART_WIDTH,
        y: box.y + box.height * AVATAR_FRAME.y / ART_HEIGHT,
        width: box.width * AVATAR_FRAME.width / ART_WIDTH,
        height: box.height * AVATAR_FRAME.height / ART_HEIGHT,
      });
      ctx.clip('evenodd');
    }
    ctx.drawImage(element, box.x, box.y, box.width, box.height);
    ctx.restore();
  };
  const text = (selector, value = null, baseline = null) => {
    const element = /** @type {HTMLElement|null} */ (root.querySelector(selector));
    if (!element || element.hidden) return;
    const style = view.getComputedStyle(element);
    if (style.display === 'none') return;
    const box = boxOf(element);
    if (!box.width || !box.height) return;
    ctx.save(); ctx.fillStyle = style.color;
    ctx.globalAlpha *= opacityOf(style) * opacityOf(view.getComputedStyle(element.parentElement));
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.textAlign = style.textAlign === 'left' || style.textAlign === 'start' ? 'left' : 'center';
    ctx.textBaseline = baseline === null ? 'middle' : 'alphabetic';
    const label = value ?? element.textContent;
    const inset = ctx.textAlign === 'left' ? (parseFloat(style.paddingLeft) || 0) : 0;
    const x = box.x + (ctx.textAlign === 'left' ? inset : box.width / 2);
    const y = box.y + box.height * (baseline ?? .5);
    const outline = parseFloat(style.webkitTextStrokeWidth);
    if (outline > 0) {
      ctx.strokeStyle = style.webkitTextStrokeColor;
      ctx.lineWidth = outline;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, x, y, box.width);
    }
    ctx.fillText(label, x, y, Math.max(1, box.width - inset));
    ctx.restore();
  };
  const playerArt = () => {
    const artwork = '.lg-hud-original';
    const right = PORTRAIT_ART_END + (HEALTH_ART_END - PORTRAIT_ART_END) * healthReveal;
    image(artwork, [0, PORTRAIT_ART_END], toolsReveal);
    image(artwork, [PORTRAIT_ART_END, right], healthReveal);
    const empty = root.querySelector('.lg-health-empty');
    const box = boxOf(empty);
    const ratio = Number(plate.style.getPropertyValue('--lg-health-fill')) * healthFillReveal;
    const start = (HEALTH_LEFT + (HEALTH_RIGHT - HEALTH_LEFT) * ratio) / ART_WIDTH;
    const stop = Math.min(right / 100, HEALTH_RIGHT / ART_WIDTH);
    if (stop > start && box.width && box.height && (healthReveal || toolsReveal)) {
      ctx.save(); ctx.beginPath();
      HEALTH_PAINT.forEach(([x, y], index) => {
        const px = box.x + x / ART_WIDTH * box.width, py = box.y + y / ART_HEIGHT * box.height;
        if (index === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.clip();
      ctx.globalAlpha *= healthReveal;
      ctx.fillStyle = view.getComputedStyle(empty).backgroundColor;
      ctx.fillRect(box.x + box.width * start, box.y, box.width * (stop - start), box.height);
      ctx.restore();
    }
    const frame = root.querySelector('.lg-hud-avatar-frame');
    const frameBox = boxOf(frame);
    if (toolsReveal && frameBox.width && frameBox.height) {
      ctx.save();
      ctx.beginPath();
      traceAvatarDiamond(ctx, frameBox);
      ctx.globalAlpha *= toolsReveal;
      ctx.fillStyle = view.getComputedStyle(frame).backgroundColor;
      ctx.fill();
      image('.lg-hud-avatar-frame img');
      ctx.restore();
    }
    const avatar = root.querySelector('.lg-hud-avatar');
    const portrait = boxOf(avatar);
    if (toolsReveal && portrait.width && portrait.height) {
      ctx.save();
      ctx.beginPath();
      traceAvatarDiamond(ctx, portrait);
      ctx.clip();
      ctx.globalAlpha *= toolsReveal;
      ctx.fillStyle = view.getComputedStyle(avatar).backgroundColor;
      ctx.fillRect(portrait.x, portrait.y, portrait.width, portrait.height);
      image('.lg-hud-avatar img');
      ctx.restore();
    }
    if (root.dataset.artwork === 'planar') text('.lg-health-caption', 'HP');
    // The HUD number faces use line-height 1.
    for (const part of ['current', 'separator', 'max']) text(`.lg-health-${part}`, null, .792);
  };
  ctx.save();
  playerArt();
  if (includeFloorMarker) {
    image('.lg-floor-marker img');
    text('.lg-floor-marker span', floorPositionText(floor));
  }
  if (toolsReveal > 0) {
    image('.lg-hud-original', [TOOLS_ART_START, 100], toolsReveal);
    ctx.save(); ctx.globalAlpha *= toolsReveal;
    toolBacking();
    for (const icon of ICONS) image(`.lg-hud-icon[data-asset="${icon.asset}"] img`);
    text('.lg-coins');
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Owns map presentation and local controls. Actions remain in the game command owner.
 * @param {HTMLElement} viewport
 * @param {{onAction:(action:string,target?:HudTarget)=>unknown, artwork?: 'planar'|'original'}} options
 */
export function createLingangMapHud(viewport, { onAction, artwork = 'planar' }) {
  const document = viewport.ownerDocument;
  const view = document.defaultView;
  const abort = new document.defaultView.AbortController();
  const root = document.createElement('div');
  root.className = 'lingang-game-ui';
  root.dataset.artwork = artwork;
  root.style.setProperty('--lg-preview-open-speed', String(LINGANG_NODE_CLICK_SPEED));
  root.hidden = true;
  root.innerHTML = `
    <div class="lg-hud-plate">
      <div class="lg-player-hud">
        <img class="lg-hud-original" alt="" draggable="false">
        <span class="lg-hud-avatar-frame" aria-hidden="true"><img alt="" draggable="false" hidden></span>
        <span class="lg-hud-avatar"><img alt="" draggable="false" hidden></span>
        <div class="lg-health-empty" aria-hidden="true"></div>
        <span class="lg-health-number" role="meter" aria-label="${uiText('生命值', 'Health')}" aria-valuemin="0"><span class="lg-health-caption" aria-hidden="true"></span><span class="lg-health-current"></span><span class="lg-health-separator"> / </span><span class="lg-health-max"></span></span>
      </div>
      <div class="lg-hud-tools">
        <span class="lg-hud-backing" aria-hidden="true"></span>
        <div class="lg-dev-floors" role="group" aria-label="${uiText('开发者楼层跳转', 'Developer Floor Navigation')}" hidden>
          <button type="button" data-action="dev-layer-prev">${uiText('上一层', 'Previous Floor')}</button>
          <button type="button" data-action="dev-layer-next">${uiText('下一层', 'Next Floor')}</button>
        </div>
      </div>
      <div class="lg-floor-marker"><img alt="" draggable="false"><span class="lg-map-plaque-label"></span></div>
    </div>
    <section class="lg-node-preview" aria-labelledby="lingang-node-name" hidden>
      <div class="lg-node-art">
        <img alt="" draggable="false">
        <div class="lg-node-copy">
          <div class="lg-node-heading"><strong class="lg-node-name" id="lingang-node-name"></strong><span class="lg-node-ended" hidden></span></div>
          <button class="lg-node-go" type="button" data-action="enter" hidden></button>
        </div>
      </div>
    </section>`;
  const plate = /** @type {HTMLDivElement} */ (root.querySelector('.lg-hud-plate'));
  const paintPolygon = HEALTH_PAINT.map(([x, y]) => `${x / ART_WIDTH * 100}% ${y / ART_HEIGHT * 100}%`).join(', ');
  const { left, top, right, bottom } = PRINTED_HP;
  const letteringHole = [[left, top], [right, top], [right, bottom], [left, bottom], [left, top]]
    .map(([x, y]) => `${x / ART_WIDTH * 100}% ${y / ART_HEIGHT * 100}%`).join(', ');
  const frameHole = [...AVATAR_DIAMOND, AVATAR_DIAMOND[0]].map(([x, y]) =>
    `${(AVATAR_FRAME.x + x * AVATAR_FRAME.width) / ART_WIDTH * 100}% ${(AVATAR_FRAME.y + y * AVATAR_FRAME.height) / ART_HEIGHT * 100}%`).join(', ');
  plate.style.setProperty('--lg-hud-art-clip',
    `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${letteringHole}, 0 0, ${frameHole}, 0 0)`);
  plate.style.setProperty('--lg-hp-clip', `polygon(${paintPolygon})`);
  plate.style.setProperty('--lg-hp-start', `${HEALTH_LEFT / ART_WIDTH * 100}%`);
  plate.style.setProperty('--lg-hp-span', `${(HEALTH_RIGHT - HEALTH_LEFT) / ART_WIDTH * 100}%`);
  const tools = /** @type {HTMLDivElement} */ (root.querySelector('.lg-hud-tools'));
  const devFloors = /** @type {HTMLDivElement} */ (tools.querySelector('.lg-dev-floors'));
  const previousFloor = /** @type {HTMLButtonElement} */ (devFloors.querySelector('[data-action="dev-layer-prev"]'));
  const nextFloor = /** @type {HTMLButtonElement} */ (devFloors.querySelector('[data-action="dev-layer-next"]'));
  plate.style.setProperty('--lg-portrait-end', `${PORTRAIT_ART_END}%`);
  plate.style.setProperty('--lg-health-span', `${HEALTH_ART_END - PORTRAIT_ART_END}%`);
  plate.style.setProperty('--lg-tools-start', `${TOOLS_ART_START}%`);
  const originalArt = /** @type {HTMLImageElement} */ (root.querySelector('.lg-hud-original'));
  const planarArtwork = artwork === 'planar';
  originalArt.src = lingangAssetUrl(0, planarArtwork ? 'assets/rt-planar-hud.webp' : 'assets/psd-fixed-hud.png');
  const avatarFrame = /** @type {HTMLElement} */ (root.querySelector('.lg-hud-avatar-frame'));
  artworkPosition(avatarFrame, AVATAR_FRAME);
  avatarFrame.style.clipPath = AVATAR_CLIP;
  const frameImage = /** @type {HTMLImageElement} */ (avatarFrame.querySelector('img'));
  if (planarArtwork) frameImage.src = lingangAssetUrl(0, 'assets/rt-planar-avatar-frame.webp');
  const avatar = /** @type {HTMLElement} */ (root.querySelector('.lg-hud-avatar'));
  const avatarImage = /** @type {HTMLImageElement} */ (avatar.querySelector('img'));
  artworkPosition(avatar, AVATAR_WINDOW);
  avatar.style.clipPath = AVATAR_CLIP;
  const floorImage = /** @type {HTMLImageElement} */ (root.querySelector('.lg-floor-marker img'));
  floorImage.src = lingangAssetUrl(0, planarArtwork ? 'assets/rt-planar-floor-plaque.webp' : 'assets/floor-arrival-panel.png');
  for (const icon of ICONS) {
    const button = document.createElement(icon.action ? 'button' : 'span');
    if (icon.action) {
      /** @type {HTMLButtonElement} */ (button).type = 'button';
      button.dataset.action = icon.action;
    }
    button.className = 'lg-hud-icon';
    button.dataset.asset = icon.asset;
    button.setAttribute('aria-label', translateGameText(icon.label));
    button.title = translateGameText(icon.label);
    artworkPosition(button, icon);
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.src = lingangAssetUrl(0, `assets/hud-${icon.asset}.png`);
    if (icon.asset === 'star') {
      const face = document.createElement('span');
      face.className = 'lg-coin-face';
      const coins = document.createElement('span');
      coins.className = 'lg-coins';
      coins.setAttribute('aria-label', uiText('金币', 'Gold'));
      face.append(image, coins);
      button.append(face);
    } else {
      button.append(image);
    }
    tools.append(button);
  }
  const panel = /** @type {HTMLElement} */ (root.querySelector('.lg-node-preview'));
  const panelArt = /** @type {HTMLDivElement} */ (root.querySelector('.lg-node-art'));
  const panelImage = /** @type {HTMLImageElement} */ (panelArt.querySelector('img'));
  const nameText = /** @type {HTMLElement} */ (root.querySelector('.lg-node-name'));
  const endedText = /** @type {HTMLElement} */ (root.querySelector('.lg-node-ended'));
  const enter = /** @type {HTMLButtonElement} */ (root.querySelector('.lg-node-go'));
  const healthText = root.querySelector('.lg-health-number');
  const currentHealth = healthText.querySelector('.lg-health-current');
  const coinsText = root.querySelector('.lg-coins');
  const floorText = root.querySelector('.lg-floor-marker span');
  const floorMarker = /** @type {HTMLElement} */ (floorText.parentElement);
  const backpack = /** @type {HTMLButtonElement} */ (root.querySelector('[data-action="bag"]'));
  let disposed = false;
  let panelKey = '';
  let motionVariant = false;
  let closeTimer = 0;
  /** @type {HudTarget|null} */
  let targetNode = null;
  /** @type {HTMLElement|null} */
  let sourceFocus = null;
  let activeLayer = null;
  /** @type {{rect:DOMRect,topSafe:number,scaleX:number,scaleY:number,cameraWidth:number|undefined,cameraHeight:number|undefined}|null} */
  let viewportGeometry = null;
  let lastPanelPosition = null;
  /** @type {{geometry:NonNullable<typeof viewportGeometry>,point:{x:number,y:number},design:{height:number,width:number}}|null} */
  let paperLayout = null;
  /** @type {Animation|undefined} */
  let panelOpening;
  const outgoingPanels = new Map();
  const reduceMotion = () => isTurbo() || document.body.classList.contains('reduce-motion')
    || document.defaultView.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const numberMotions = new Map();
  /** @param {NonNullable<typeof paperLayout>} layout */
  function positionPanel(layout) {
    const { geometry: { rect, topSafe, scaleX, scaleY }, point, design } = layout;
    if (lastPanelPosition === layout) return;
    lastPanelPosition = layout;
    const width = Math.min(320, Math.max(1, rect.width - 24));
    const height = width * design.height / design.width;
    const placeRight = point.x + 18 + width + 12 <= rect.width || point.x - width - 18 < 12;
    const panelX = placeRight ? point.x + 18 : point.x - width - 18;
    const left = Math.max(12, Math.min(rect.width - width - 12, panelX));
    const top = Math.max(topSafe, Math.min(rect.height - height - 12, point.y - height / 2));
    // Camera output is display pixels, while the HUD lives in a scaled canvas.
    const anchorX = Math.max(0, Math.min(rect.width, point.x));
    const anchorY = Math.max(0, Math.min(rect.height, point.y));
    updateStyle(panel, 'left', `${left * scaleX}px`);
    updateStyle(panel, 'top', `${top * scaleY}px`);
    updateStyle(panel, 'width', `${width * scaleX}px`);
    updateAttribute(panel, 'data-anchor-side', placeRight ? 'left' : 'right');
    updateStyle(panel, '--lg-node-anchor-x', `${(anchorX - left) * scaleX}px`);
    updateStyle(panel, '--lg-node-anchor-y', `${(anchorY - top) * scaleY}px`);
    updateStyle(panel, 'max-height', `${Math.max(1, rect.height - topSafe - 12) * scaleY}px`);
    updateStyle(panelArt, 'height', `${height * scaleY}px`);
  }
  function dismissPreview() {
    if (!targetNode) return;
    const selection = targetNode;
    hidePanel();
    onAction('close-preview', selection);
  }
  function invalidateViewport() {
    viewportGeometry = null;
  }
  const resizeObserver = view.ResizeObserver ? new view.ResizeObserver(invalidateViewport) : null;
  resizeObserver?.observe(viewport);
  view.addEventListener('resize', invalidateViewport, { signal: abort.signal });
  view.visualViewport?.addEventListener('resize', invalidateViewport, { signal: abort.signal });
  /** @param {HudGame['cam']} camera */
  function measureViewport(camera) {
    if (viewportGeometry && viewportGeometry.cameraWidth === camera?.viewW
        && viewportGeometry.cameraHeight === camera?.viewH) return viewportGeometry;
    // Read dimensions together before painting either the plate or the sheet.
    const rect = viewport.getBoundingClientRect();
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    const scaleX = rect.width > 0 && width > 0 ? width / rect.width : 1;
    const scaleY = rect.height > 0 && height > 0 ? height / rect.height : 1;
    const topSafe = (width || rect.width) * ART_HEIGHT / ART_WIDTH / scaleY + 10;
    viewportGeometry = { rect, scaleX, scaleY, topSafe, cameraWidth: camera?.viewW, cameraHeight: camera?.viewH };
    return viewportGeometry;
  }
  function stopNumberMotions() {
    numberMotions.forEach(animation => animation.cancel());
    numberMotions.clear();
  }
  function paintNumber(element, value, animate) {
    const prior = element.textContent;
    const next = String(value);
    if (prior === next) return;
    element.textContent = next;
    numberMotions.get(element)?.cancel();
    numberMotions.delete(element);
    if (!animate || !prior || !element.animate) return;
    const offset = value > Number(prior) ? '.28em' : '-.28em';
    const animation = element.animate([
      { transform: `translateY(${offset})`, opacity: .55 },
      { transform: 'translateY(0)', opacity: 1 },
    ], { duration: 220, easing: 'cubic-bezier(.2,.75,.3,1)' });
    numberMotions.set(element, animation);
  }
  function removeOutgoing(copy) {
    clearTimeout(outgoingPanels.get(copy));
    outgoingPanels.delete(copy);
    copy.remove();
  }
  function retractPanel() {
    outgoingPanels.forEach((_, copy) => removeOutgoing(copy));
    const copy = /** @type {HTMLElement} */ (panel.cloneNode(true));
    copy.dataset.phase = 'switching';
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    copy.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
    copy.querySelectorAll('button').forEach(button => {
      button.disabled = true;
      button.removeAttribute('data-action');
      button.removeAttribute('aria-describedby');
      button.removeAttribute('aria-controls');
    });
    const image = /** @type {HTMLImageElement} */ (copy.querySelector('img'));
    image.style.clipPath = document.defaultView.getComputedStyle(panelImage).clipPath;
    const panelStyle = document.defaultView.getComputedStyle(panel);
    copy.style.setProperty('--lg-retract-start', panelStyle.transform || 'none');
    copy.style.setProperty('--lg-retract-opacity', panelStyle.opacity || '1');
    for (const selector of ['.lg-node-heading', '.lg-node-go']) {
      const part = /** @type {HTMLElement} */ (copy.querySelector(selector));
      const style = document.defaultView.getComputedStyle(panel.querySelector(selector));
      Object.assign(part.style, { visibility: style.visibility, opacity: style.opacity, transform: style.transform });
    }
    panel.after(copy);
    outgoingPanels.set(copy, setTimeout(() => removeOutgoing(copy), PANEL_CLOSE_MS));
  }
  function closePanel() {
    clearTimeout(closeTimer);
    panelOpening?.cancel();
    panelOpening = undefined;
    closeTimer = 0;
    panel.hidden = true;
    panel.dataset.phase = 'closed';
    panelKey = '';
  }
  function animatePanel(open, fromCurrent = false) {
    const style = fromCurrent ? document.defaultView.getComputedStyle(panel) : null;
    const closed = { transform: 'scale(.74)', opacity: .15 };
    const shown = { transform: 'scale(1)', opacity: 1 };
    const start = style ? { transform: style.transform || 'none', opacity: style.opacity || 1 } : open ? closed : shown;
    panelOpening?.cancel();
    panelOpening = undefined;
    if (reduceMotion()) return;
    panelOpening = panel.animate?.([start, open ? shown : closed], {
      duration: open ? 310 / LINGANG_NODE_CLICK_SPEED : PANEL_CLOSE_MS,
      easing: 'cubic-bezier(.2,.78,.26,1)', fill: open ? 'none' : 'forwards',
    });
  }
  function hidePanel(immediate = false) {
    targetNode = null;
    paperLayout = null;
    lastPanelPosition = null;
    if (immediate) outgoingPanels.forEach((_, copy) => removeOutgoing(copy));
    if (panel.hidden) return;
    if (panel.contains(document.activeElement) && sourceFocus?.isConnected) sourceFocus.focus({ preventScroll: true });
    sourceFocus = null;
    if (!panel.inert) panel.inert = true;
    if (!enter.disabled) enter.disabled = true;
    if (immediate || reduceMotion()) {
      closePanel();
      return;
    }
    if (closeTimer || panel.dataset.phase === 'closing') return;
    closeTimer = setTimeout(() => {
      animatePanel(false, true);
      panel.dataset.phase = 'closing';
      closeTimer = setTimeout(closePanel, PANEL_CLOSE_MS);
    }, HOVER_LEAVE_MS);
  }

  root.addEventListener('click', event => {
    const target = /** @type {Element} */ (event.target);
    const button = /** @type {HTMLButtonElement|null} */ (target.closest('button[data-action]'));
    if (!button || button.disabled || root.hidden) return;
    event.stopPropagation();
    const action = button.dataset.action;
    if (!action) return;
    if (!panel.contains(button)) { onAction(action); return; }
    if (!targetNode || panel.inert) return;
    if (action === 'enter') onAction(action, targetNode);
  }, { signal: abort.signal });
  root.addEventListener('pointerdown', event => event.stopPropagation(), { signal: abort.signal });
  root.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    if (event.key !== 'Escape' || event.isComposing || event.repeat || !targetNode || !panel.contains(/** @type {Node} */ (event.target))) return;
    event.preventDefault();
    event.stopPropagation();
    dismissPreview();
  }, { signal: abort.signal });
  view.addEventListener('pagehide', invalidateViewport, { signal: abort.signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) invalidateViewport(); }, { signal: abort.signal });
  viewport.append(root);

  return {
    dismiss(immediate = false) { hidePanel(immediate); },
    /** @param {ReturnType<typeof import('../core/lingang-map-entrance.js').lingangEntryFrame>|null} frame */
    setEntranceFrame(frame, showStamp = true) {
      const stamp = showStamp ? frame : null;
      updateStyle(floorMarker, '--lg-entry-stamp', stamp?.stamp.toFixed(3) ?? null);
      updateStyle(floorMarker, '--lg-entry-stamp-text', stamp?.stampText.toFixed(3) ?? null);
      updateStyle(plate, '--lg-entry-portrait', frame?.portrait.toFixed(3) ?? null);
      updateStyle(plate, '--lg-entry-health', frame?.health.toFixed(3) ?? null);
      updateStyle(plate, '--lg-entry-health-fill', frame?.healthFill.toFixed(3) ?? null);
      updateStyle(plate, '--lg-entry-health-text', frame?.healthText.toFixed(3) ?? null);
      tools.toggleAttribute('inert', !!frame && frame.portrait < 1);
      plate.toggleAttribute('data-player-arriving', !!frame);
    },
    /** @param {HudGame} game @param {HudPreview} [details] */
    update(game, { preview, name = '', notes = [], actionLabel = '前往', canEnter = false, endedLabel = '' } = {}) {
      if (disposed) return;
      const hidden = !game.runActive || !!game.nestActive || !!game.battleActive || ['title', 'boot', 'done'].includes(game.state);
      const reduced = reduceMotion();
      const animateNumbers = !root.hidden && !hidden && !reduced;
      if (root.hidden !== hidden) root.hidden = hidden;
      const devVisible = Boolean(game.devMode && game.layerData?.length > 1);
      if (devFloors.hidden === devVisible) devFloors.hidden = !devVisible;
      if (devVisible) {
        previousFloor.toggleAttribute('disabled', game.state !== 'idle' || game.layerIdx === 0);
        nextFloor.toggleAttribute('disabled', game.state !== 'idle' || game.layerIdx >= game.layerData.length - 1);
      }
      if (!animateNumbers) stopNumberMotions();
      if (reduced) {
        panelOpening?.cancel();
        panelOpening = undefined;
        outgoingPanels.forEach((_, copy) => removeOutgoing(copy));
        if (!panel.hidden) updateAttribute(panel, 'data-motion', 'resume');
      }
      if (root.hidden) { viewportGeometry = null; hidePanel(true); return; }
      const character = characterFor(game.characterId) || characterFor(game.myClass);
      const avatarUrl = character ? Art.classAvatarUrl(character.id) : '';
      updateAttribute(avatar, 'data-character', character?.id ?? null);
      updateStyle(avatarFrame, '--lg-avatar-frame-color', character?.id === 'wu' ? '#829bff' : character?.color ?? null);
      const usePlanarFrame = planarArtwork && character?.id === 'heixiang';
      if (frameImage.hidden === usePlanarFrame) frameImage.hidden = !usePlanarFrame;
      if (avatarUrl) updateAttribute(avatarImage, 'src', avatarUrl);
      if (avatarImage.hidden !== !avatarUrl) avatarImage.hidden = !avatarUrl;
      updateAttribute(avatarImage, 'alt', character ? uiText(`${character.name}的Q版头像`, `Portrait of ${character.id === 'wu' ? 'Wu' : translateGameText(character.name)}`) : '');
      const geometry = measureViewport(game.cam);
      const { scaleX, scaleY } = geometry;
      updateStyle(root, '--lg-screen-unit', String(scaleX));
      updateStyle(root, '--lg-screen-unit-y', String(scaleY));
      updateAttribute(root, 'data-floor', String(game.layerIdx + 1));
      const floorLabel = floorPositionText(game.layerIdx + 1);
      if (floorText.textContent !== floorLabel) floorText.textContent = floorLabel;
      const hp = Math.max(0, game.hp), maximum = Math.max(0, game.maxHp);
      const ratio = maximum > 0 ? Math.min(1, hp / maximum) : 0;
      updateStyle(plate, '--lg-health-fill', String(ratio));
      const healthLabel = `${hp} / ${maximum}`;
      if (healthText.textContent !== healthLabel) {
        paintNumber(currentHealth, hp, animateNumbers);
        healthText.querySelector('.lg-health-max').textContent = String(maximum);
      }
      updateAttribute(healthText, 'aria-valuenow', String(hp));
      updateAttribute(healthText, 'aria-valuemax', String(maximum));
      updateAttribute(healthText, 'aria-valuetext', uiText(`生命 ${hp}，上限 ${maximum}`, `${hp} of ${maximum} HP`));
      paintNumber(coinsText, game.coins, animateNumbers);
      updateAttribute(coinsText, 'aria-label', uiText(`金币 ${game.coins}`, `Gold: ${game.coins}`));
      if (backpack.disabled !== (game.state !== 'idle')) backpack.disabled = game.state !== 'idle';
      if (activeLayer !== game.layerIdx) {
        activeLayer = game.layerIdx;
        if (planarArtwork) {
          updateAttribute(originalArt, 'src', lingangAssetUrl(activeLayer, 'assets/rt-planar-hud.webp'));
          updateAttribute(floorImage, 'src', lingangAssetUrl(activeLayer, 'assets/rt-planar-floor-plaque.webp'));
        }
        hidePanel(true);
      }
      if (!preview || !game.cam || game.state !== 'idle') { hidePanel(); return; }
      const nextKey = `${preview.li},${preview.idx}`;
      const opening = panelKey !== nextKey;
      const reopening = !opening && panel.dataset.phase === 'closing';
      if (panelKey && opening && panel.dataset.phase === 'open' && !panel.inert && !reduceMotion()) {
        retractPanel();
      }
      const layerIndex = preview.li, scene = lingangScenes[layerIndex];
      if (!scene) { hidePanel(); return; }
      if (!targetNode || opening) {
        const focus = document.activeElement;
        if (focus instanceof document.defaultView.HTMLElement && focus !== document.body && !panel.contains(focus)) sourceFocus = focus;
        targetNode = { li: preview.li, idx: preview.idx };
      }
      const design = scene.nodePanel.design || PANEL_DESIGNS[layerIndex];
      const point = game.cam.worldToScreen(preview.x, preview.y);
      const panelUrl = lingangAssetUrl(layerIndex, scene.nodePanel.url);
      if (panelImage.getAttribute('src') !== panelUrl) panelImage.src = panelUrl;
      updateAttribute(panel, 'data-panel-floor', String(layerIndex + 1));
      const nodeName = translateGameText(name || preview.def.name);
      if (nameText.textContent !== nodeName) nameText.textContent = nodeName;
      const end = translateGameText(endedLabel);
      if (endedText.textContent !== end) endedText.textContent = end;
      if (endedText.hidden !== !endedLabel) endedText.hidden = !endedLabel;
      updateAttribute(nameText, 'title', nameText.textContent);
      const action = translateGameText(actionLabel);
      const label = canEnter ? `${action} →` : action;
      if (enter.textContent !== label) enter.textContent = label;
      updateAttribute(enter, 'aria-label', `${action} · ${nodeName}`);
      const note = notes.map(translateGameText).join(' · ');
      updateAttribute(enter, 'title', note);
      updateAttribute(enter, 'aria-description', note);
      if (paperLayout?.geometry !== geometry || paperLayout.design !== design
          || paperLayout.point.x !== point.x || paperLayout.point.y !== point.y) {
        paperLayout = { geometry, point, design };
      }
      positionPanel(paperLayout);
      if (enter.hidden) enter.hidden = false;
      if (enter.disabled !== !canEnter) enter.disabled = !canEnter;
      clearTimeout(closeTimer);
      closeTimer = 0;
      if (panel.hidden) panel.hidden = false;
      if (panel.inert) panel.inert = false;
      updateAttribute(panel, 'data-phase', 'open');
      if (opening) {
        panelKey = nextKey;
        motionVariant = !motionVariant;
        panel.dataset.motion = reduced ? 'resume' : (motionVariant ? 'a' : 'b');
        animatePanel(true);
      } else if (reopening) {
        panel.dataset.motion = 'resume';
        animatePanel(true, true);
      }
    },
    dispose() {
      disposed = true;
      resizeObserver?.disconnect();
      clearTimeout(closeTimer);
      panelOpening?.cancel();
      stopNumberMotions();
      outgoingPanels.forEach((_, copy) => removeOutgoing(copy));
      abort.abort();
      root.remove();
    },
  };
}
