import renditions from '../../../data/lingang-map/texture-renditions.json';

function visibleIn(rect, sprite) {
  const [, , width, height] = sprite.uvRect ?? [0, 0, 1, 1];
  if (!(width > 0 && height > 0) || !Number.isFinite(sprite.x) || !Number.isFinite(sprite.y)) return true;
  const w = Math.abs(sprite.width * sprite.scaleX) / 2;
  const h = Math.abs(sprite.height * sprite.scaleY) / 2;
  if (!Number.isFinite(w + h)) return true;
  const rotation = sprite.rotation || 0;
  const cosine = Math.abs(Math.cos(rotation)), sine = Math.abs(Math.sin(rotation));
  const x = w * cosine + h * sine, y = w * sine + h * cosine;
  return sprite.x + x >= rect.left && sprite.x - x <= rect.right &&
    sprite.y + y >= rect.top && sprite.y - y <= rect.bottom;
}

/** Plan against the actual opening camera, preserving author order and blend inputs. */
export function planFloorTextures(layers, camera, viewport) {
  const halfHeight = camera.halfHeight;
  const halfWidth = halfHeight * viewport.width / viewport.height;
  // Padding avoids a visible seam from filtering, feathering or a small camera adjustment.
  const pad = Math.max(32, halfHeight * .08);
  const rect = { left: camera.x - halfWidth - pad, right: camera.x + halfWidth + pad,
    top: camera.y - halfHeight - pad, bottom: camera.y + halfHeight + pad };
  const all = new Map(), required = new Set();
  for (const { sprite, always, dependencies = [] } of layers) {
    const [, , uWidth, vHeight] = sprite.uvRect ?? [0, 0, 1, 1];
    const repeat = sprite.paperRepeat ? 3 : 1;
    const scale = Math.max(Math.abs(sprite.scaleX || 1) / Math.max(.01, Math.abs(uWidth)),
      Math.abs(sprite.scaleY || 1) / Math.max(.01, Math.abs(vHeight))) / repeat;
    for (const url of [sprite.url, ...dependencies]) {
      all.set(url, Math.max(scale, all.get(url) || 0));
      if (always || !Number.isFinite(rect.left + rect.top + rect.right + rect.bottom) || visibleIn(rect, sprite)) required.add(url);
    }
  }
  return { all, required, deferred: [...all.keys()].filter(url => !required.has(url)) };
}

export function textureDimensions(width, height, { displayScale, maxTextureSize }) {
  // Stable per-floor texture classes. Hardware limits still take precedence over the class.
  const tier = displayScale <= .25 ? .25 : displayScale <= .5 ? .5 : displayScale <= .75 ? .75 : 1;
  const scale = Math.min(tier, maxTextureSize / Math.max(width, height));
  return { width: Math.min(maxTextureSize, Math.max(1, Math.round(width * scale))),
    height: Math.min(maxTextureSize, Math.max(1, Math.round(height * scale))) };
}

// Preserve the authored URL as the sprite key. Only the decoded pixels use
// the smaller source, so layer positions, masks and normalized UVs stay put.
export function runtimeTextureSource(scene, url, qualityScale) {
  const tier = qualityScale >= 2 ? 'detail' : 'balanced';
  const variant = renditions[scene.floor]?.[url]?.[tier];
  if (variant && scene.assetUrls?.[variant.url]) return variant;
  return { url, scale: 1 };
}

