// The outline and cut lines are drawn as two layers of ink. Narrow breaks in
// the cuts keep the gold face intact at the map's fixed screen-space size.
export const LINGANG_NODE_SYMBOL_SCALE = 1.16;
export const LINGANG_NODE_SYMBOL_EDGE = 3.2;

export const lingangNodeGlyphs = Object.freeze({
  entrance: {
    outline: 'M-19 -7 L-15 -10 L-8 -13 L0 -18 L7 -14 L15 -11 L19 -7 L15 -4 H12 V12 L17 13 V17 L-17 18 V13 L-12 12 V-4 H-15 Z M-6 12 H6 V4 Q6 -2 0 -3 Q-6 -2 -6 4 Z',
    cut: 'M-12 -8 L0 -13 L12 -8 L0 -10 Z M-12 14 L6 13 L12 15 L-8 16 Z',
  },
  door: {
    outline: 'M-14 -15 L-9 -19 L10 -18 L14 -15 V-12 L17 -11 V15 L14 18 L-14 18 L-17 15 V-12 L-14 -13 Z',
    cut: 'M-11 -10 L11 -11 L12 -8 L-12 -8 Z M-1 -6 H1 V2 H5 L0 8 L-5 2 H-1 Z M-11 12 L11 11 L10 14 H-11 Z',
  },
  battle: {
    outline: 'M-19 -16 L-9 -14 L0 -5 L10 -14 L18 -16 L15 -7 L6 2 L11 7 L15 5 L18 8 L10 17 L6 14 L7 11 L0 5 L-7 11 L-6 15 L-10 18 L-18 9 L-15 6 L-11 7 L-6 2 L-15 -7 Z',
    cut: 'M-13 -10 L-2 -2 L-3 0 Z M13 -10 L6 -2 L3 0 Z M-14 10 L-9 13 L-10 15 Z M9 12 L13 8 L11 13 Z',
  },
  boss: {
    outline: 'M-18 -15 L-10 -11 L-7 -14 L0 -19 L7 -14 L10 -11 L18 -16 L15 -6 L17 3 L11 13 L0 18 L-11 13 L-17 3 L-15 -6 Z',
    cut: 'M0 -14 L3 -10 L0 -6 L-3 -10 Z M-13 -4 L-4 0 L-4 4 L-10 3 Z M13 -4 L4 0 L4 4 L10 3 Z M-7 9 H7 L4 13 H-4 Z',
  },
  event: {
    outline: 'M-16 -15 L5 -18 L16 -8 L15 10 Q20 13 16 17 L-11 18 Q-18 17 -17 12 L-15 9 Z',
    cut: 'M5 -14 L13 -7 H5 Z M-1 -9 Q1 -2 8 0 Q1 2 -1 9 Q-3 2 -10 0 Q-3 -2 -1 -9 Z M-11 13 L11 12 L13 14 L-10 15 Z',
  },
  fire: {
    outline: 'M-8 -4 C-7 -9 -1 -12 1 -19 C3 -15 7 -12 6 -7 C9 -8 10 -11 10 -12 C16 -7 18 1 13 6 C7 12 -5 11 -11 6 C-15 3 -15 -2 -12 -6 Z M-16 11 L9 13 L15 11 L18 16 L10 18 L0 16 L-10 18 L-18 15 Z',
    cut: 'M1 -8 C1 -3 8 0 5 5 C2 8 -3 7 -4 4 C-5 0 -1 -2 1 -8 Z M-13 13 L-3 14 L-6 16 Z M9 15 L14 13 L12 16 Z',
  },
  chest: {
    outline: 'M-19 -4 L-16 -10 L-9 -14 L9 -15 L16 -11 L19 -4 V11 L16 15 L-15 16 L-19 12 Z',
    cut: 'M-16 -2 L-4 -2 V-4 H4 V-2 H16 V1 H4 V6 L0 8 L-4 6 V1 L-16 2 Z M-14 10 L13 9 L11 12 L-12 13 Z',
  },
  shop: {
    outline: 'M-14 -14 L-8 -17 L8 -18 L14 -14 L19 -6 L16 -2 H13 V12 L17 13 V16 L-17 17 V13 L-13 12 V-2 H-16 L-19 -6 Z M-9 1 V9 H9 V1 Z',
    cut: 'M-13 -12 L-9 -13 L-11 -5 L-15 -5 Z M-2 -14 H2 L3 -5 H-3 Z M9 -13 L13 -12 L15 -5 H11 Z M-12 13 L12 12 L10 15 L-11 15 Z',
  },
  altar: {
    outline: 'M0 -19 L12 -10 L0 2 L-12 -10 Z M-17 5 L16 4 L13 10 H9 V13 L17 13 V17 L-17 18 V13 H-9 V10 L-13 10 Z',
    cut: 'M0 -15 L5 -10 L0 -5 L-5 -10 Z M-12 7 L11 6 L8 8 L-9 9 Z M-11 15 L10 14 L8 16 L-9 16 Z',
  },
  emergencyExit: {
    outline: 'M0 -19 L15 -10 L17 7 L11 15 L0 19 L-11 15 L-17 7 L-15 -9 Z',
    cut: 'M0 -12 L10 -2 H4 V5 H-4 V-2 H-10 Z M-10 7 L0 11 L10 7 L7 12 L0 15 L-7 12 Z',
  },
  extraction: {
    outline: 'M-11 -10 L0 -18 L11 -10 V-6 H7 L10 11 L16 13 V17 L-16 18 V13 L-10 11 L-7 -6 H-11 Z M-13 -7 V0 L-19 3 V-10 Z M13 -7 L19 -10 V3 L13 0 Z',
    cut: 'M-5 -9 L0 -13 L5 -9 Z M-3 -4 L3 -4 V4 H-3 Z M-8 11 L8 10 L10 13 H-10 Z',
  },
  resource: {
    outline: 'M-16 -8 L-11 -12 L-7 -17 L3 -18 L8 -14 L16 -13 L19 -6 V10 L13 16 L-10 18 L-17 12 L-19 2 Z',
    cut: 'M-8 -12 L-4 -15 L2 -15 L6 -12 Z M-15 -3 L-11 -11 L-9 -10 L-12 -3 L-9 11 L-12 13 Z M13 -9 L17 -3 L15 8 L12 10 L14 -3 Z M-6 1 L8 0 V7 L5 10 H-4 L-6 8 Z',
  },
  blank: {
    outline: 'M0 -8 L8 -3 L6 5 L0 9 L-6 5 L-8 -3 Z',
    cut: 'M0 -4 L4 -1 L0 4 L-4 -1 Z',
  },
  coin: {
    outline: 'M-7 -16 L8 -17 L16 -9 L18 0 L14 10 L5 17 H-6 L-15 10 L-18 0 L-14 -9 Z',
    cut: 'M-12 -6 L-8 -12 L5 -13 L8 -10 L-6 -9 Z M0 -8 L7 -1 L0 8 L-7 -1 Z M-11 8 L-4 12 L7 11 L5 14 L-5 15 Z',
  },
  wood: {
    outline: 'M-17 11 L-18 3 L-13 -2 L-11 -11 L-5 -14 L1 -10 L9 -16 L16 -13 L18 -7 L12 -2 L15 4 L12 11 L2 17 L-4 15 L-9 17 Z',
    cut: 'M-14 2 L9 -13 L13 -12 L-11 4 Z M-7 9 L12 -3 L13 0 L-4 12 Z M-15 7 L-11 9 L-12 13 L-15 11 Z M-2 11 L2 10 L3 13 L0 15 Z',
  },
  rations: {
    outline: 'M-13 -16 L12 -17 L16 -11 L13 -7 L16 -1 L18 12 L14 17 L-14 18 L-18 12 L-15 -1 L-12 -7 L-16 -12 Z',
    cut: 'M-10 -11 L12 -12 L10 -8 H-10 Z M0 -4 L5 -1 L3 2 L6 4 L0 10 L-6 4 L-3 2 L-5 -1 Z M-10 13 H11 L8 15 L-9 16 Z',
  },
  key: {
    outline: 'M-12 -16 L-4 -16 L3 -10 L3 -4 L-1 0 L14 8 L18 8 L18 12 L14 17 L10 16 L11 12 L7 10 L4 13 L1 11 L2 7 L-6 2 L-13 1 L-18 -5 L-18 -11 Z M-12 -11 L-14 -8 L-12 -4 H-7 L-4 -7 L-7 -11 Z',
    cut: 'M-3 1 L11 8 L9 9 L-3 3 Z',
  },
});

const aliases = Object.freeze({ elite:'battle', battleElite:'battle', empty:'blank' });
const floorInk = ['#283655', '#59442c', '#411a20', '#32213f'];
const paths = new Map();

export function lingangNodeTheme(layerIndex, hovered = false) {
  return {
    ink: floorInk[layerIndex] || floorInk[0],
    gold: hovered ? '#ffdb87' : '#efbd57',
  };
}

const glyphKinds = Object.keys(lingangNodeGlyphs);
const glyphTileSize = 56;
const glyphRasterScale = 2;
const glyphColumns = 12;
const fogBlur = .65;
export const LINGANG_NODE_FOG_FILTER = `grayscale(1) blur(${fogBlur}px)`;
const glyphAtlases = [undefined, undefined];

function createGlyphAtlas(variants) {
  const tile = glyphTileSize * glyphRasterScale;
  const width = glyphColumns * tile;
  const height = Math.ceil(glyphKinds.length * floorInk.length * variants / glyphColumns) * tile;
  const candidates = [
    () => typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : null,
    () => {
      const canvas = globalThis.document?.createElement('canvas');
      if (canvas) { canvas.width = width; canvas.height = height; }
      return canvas;
    },
  ];
  for (const create of candidates) {
    try {
      const canvas = create();
      const context = canvas?.getContext('2d');
      if (context) {
        const ready = new Set();
        canvas.addEventListener?.('contextrestored', () => ready.clear());
        return { canvas, context, tile, width, height, ready };
      }
    } catch { /* Try the other canvas implementation. */ }
  }
  return null;
}

function drawFromAtlas(ctx, kind, floor, hovered, fogged) {
  if (typeof ctx.drawImage !== 'function' || (ctx.filter && ctx.filter !== 'none')) return false;
  const bank = Number(fogged), variants = fogged ? 1 : 2;
  if (glyphAtlases[bank] === undefined) glyphAtlases[bank] = createGlyphAtlas(variants);
  const atlas = glyphAtlases[bank];
  if (!atlas) return false;
  try {
    if (atlas.canvas.width !== atlas.width || atlas.canvas.height !== atlas.height) {
      glyphAtlases[bank] = null;
      return false;
    }
    if (atlas.context.isContextLost?.()) {
      atlas.ready.clear();
      return false;
    }
    const highlight = !fogged && hovered;
    const index = (glyphKinds.indexOf(kind) * floorInk.length + floor) * variants + Number(highlight);
    const x = (index % glyphColumns) * atlas.tile;
    const y = Math.floor(index / glyphColumns) * atlas.tile;
    if (!atlas.ready.has(index)) {
      const { context } = atlas;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(x, y, atlas.tile, atlas.tile);
      context.setTransform(glyphRasterScale, 0, 0, glyphRasterScale, x + atlas.tile / 2, y + atlas.tile / 2);
      if (fogged) context.filter = `grayscale(1) blur(${fogBlur * glyphRasterScale}px)`;
      drawGlyphInk(context, kind, floor, highlight);
      atlas.ready.add(index);
    }
    ctx.drawImage(atlas.canvas, x, y, atlas.tile, atlas.tile,
      -glyphTileSize / 2, -glyphTileSize / 2, glyphTileSize, glyphTileSize);
    return true;
  } catch {
    // Disable a broken backing bitmap for subsequent markers as well.
    glyphAtlases[bank] = null;
    return false;
  }
}

export function drawLingangNodeSymbol(ctx, type, layerIndex, hovered, fogged = false) {
  const alias = Object.hasOwn(aliases, type) ? aliases[type] : type;
  const kind = Object.hasOwn(lingangNodeGlyphs, alias) ? alias : 'blank';
  const floor = Number.isInteger(layerIndex) && floorInk[layerIndex] ? layerIndex : 0;
  if (drawFromAtlas(ctx, kind, floor, Boolean(hovered), fogged)) return;
  if (fogged) {
    ctx.save();
    ctx.filter = LINGANG_NODE_FOG_FILTER;
  }
  drawGlyphInk(ctx, kind, floor, !fogged && hovered);
  if (fogged) ctx.restore();
}

function drawGlyphInk(ctx, kind, layerIndex, hovered) {
  let glyph = paths.get(kind);
  if (!glyph) {
    const shape = lingangNodeGlyphs[kind];
    glyph = { outline:new Path2D(shape.outline), cut:new Path2D(shape.cut) };
    paths.set(kind, glyph);
  }
  const theme = lingangNodeTheme(layerIndex, hovered);
  ctx.save();
  ctx.scale(LINGANG_NODE_SYMBOL_SCALE, LINGANG_NODE_SYMBOL_SCALE);
  ctx.lineJoin = 'round';
  ctx.lineWidth = LINGANG_NODE_SYMBOL_EDGE;
  ctx.strokeStyle = theme.ink;
  ctx.stroke(glyph.outline);
  ctx.fillStyle = theme.gold;
  ctx.fill(glyph.outline, 'evenodd');
  ctx.fillStyle = theme.ink;
  ctx.fill(glyph.cut);
  ctx.restore();
}
