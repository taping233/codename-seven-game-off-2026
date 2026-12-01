/// <reference types="vite/client" />
import floor1 from '../../data/lingang-map/floor1.json';
import floor2 from '../../data/lingang-map/floor2.json';
import floor3 from '../../data/lingang-map/floor3.json';
import floor4 from '../../data/lingang-map/floor4.json';
import { createLingangMapLayout } from './lingang-map-layout.js';
import { CURRENT_LAYOUT_VERSION } from '../run/map-generation-rules.js';

const imageUrls = /** @type {Record<string, string>} */ (import.meta.glob('../../assets/scenes/lingang-map/*/*.webp', {
  eager: true, query: '?url', import: 'default',
}));
const layouts = new WeakMap();
// These full-plate textures belong to the paper stock. Discrete scenery stays in front of the road.
const paperGrainIds = new Set(['floor2-1', 'psd-cdbe2557cd5b-1']);
const assetUrlsByFloor = [0, 1, 2, 3].map(layerIndex => {
  const prefix = `../../assets/scenes/lingang-map/floor${layerIndex + 1}/`;
  const assets = Object.create(null);
  for (const [file, url] of Object.entries(imageUrls)) {
    if (!file.startsWith(prefix)) continue;
    const key = `assets/${file.slice(prefix.length)}`;
    assets[key] = url;
    // Scene and shader rules use the original names as stable layer keys.
    assets[key.replace(/\.webp$/, '.png')] = url;
  }
  return assets;
});

/** @type {Array<Record<string, any>>} Imported scene documents include PSD metadata. */
export const lingangScenes = [floor1, floor2, floor3, floor4];

export const lingangArtworkBounds = lingangScenes.map(scene => {
  const { camera, panoramaFrame: frame } = scene;
  const background = scene.sprites.find(sprite => sprite.psdSource?.kind === 'background');
  const bounds = {
    minX: camera.x - frame.width / 2, maxX: camera.x + frame.width / 2,
    minY: camera.y - frame.height / 2, maxY: camera.y + frame.height / 2,
  };
  if (!background) return bounds;
  // Keep the feathered edges outside the viewport.
  const halfW = background.width * Math.abs(background.scaleX) * (.5 - .018);
  const halfH = background.height * Math.abs(background.scaleY) * (.5 - .018);
  return {
    minX: Math.max(bounds.minX, background.x - halfW), maxX: Math.min(bounds.maxX, background.x + halfW),
    minY: Math.max(bounds.minY, background.y - halfH), maxY: Math.min(bounds.maxY, background.y + halfH),
  };
});

export function lingangAssetUrl(layerIndex, relativeUrl) {
  // The floor plaque appears in the HUD and the arrival notice. Both use the
  // same authored aspect ratio and can share a smaller runtime image.
  if (relativeUrl === 'assets/floor-arrival-panel.png') {
    const plaque = assetUrlsByFloor[0]['assets/rt-floor-arrival-panel.webp'];
    if (plaque) return plaque;
  }
  return assetUrlsByFloor[layerIndex]?.[relativeUrl] || assetUrlsByFloor[0][relativeUrl];
}

export function installLingangMapLayout(layerData, generatorVersion = layerData?.[0]?.generatorVersion,
  layoutVersion = layerData?.[0]?.layoutVersion) {
  const layout = createLingangMapLayout(layerData, lingangScenes,
    layoutVersion === CURRENT_LAYOUT_VERSION ? generatorVersion : false);
  if (layout) layouts.set(layerData, layout);
  return layout;
}

export function getLingangMapLayout(game) {
  return game.nestActive ? null : layouts.get(game.layerData);
}

export function lingangSceneForRender(layerIndex) {
  const source = lingangScenes[layerIndex];
  const assetUrls = assetUrlsByFloor[layerIndex];
  const sprites = source.sprites.filter(sprite => !['floor4-gold-cloud-left', 'floor4-gold-cloud-right'].includes(sprite.id));
  const background = sprites.find(sprite => sprite.psdSource?.kind === 'background');
  const roadGroundOrder = Math.max(background?.order ?? 0,
    ...sprites.filter(sprite => paperGrainIds.has(sprite.id)).map(sprite => sprite.order));
  const frame = source.panoramaFrame;
  const hasExtendedBackground = source.floor === 2;
  if (background && frame && !hasExtendedBackground) {
    sprites.unshift({
      ...background, id: 'panorama-paper', url: source.nodePanel?.paperUrl || 'assets/panorama-paper.png',
      x: source.camera.x, y: source.camera.y, width: frame.width * 3, height: frame.height * 3,
      scaleX: 1, scaleY: 1, rotation: 0, order: background.order - 1, paperRepeat: true,
    });
  }
  return {
    ...source, assetUrls,
    roadGroundOrder,
    sprites: sprites.map(sprite => sprite === background
      ? { ...sprite, featherPaper: true, entrancePaper: hasExtendedBackground }
      : sprite),
  };
}
