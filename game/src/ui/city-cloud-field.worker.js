// Lingang's original screen-space field: staggered rows, three speeds and a shared gust.
const cloudLayers = [
  { scale: .21, speed: 8, gust: .8, opacity: .32 },
  { scale: .30, speed: 14, gust: 1, opacity: .48 },
  { scale: .40, speed: 23, gust: 1.2, opacity: .72 },
];

const wrap = (value, span) => (value % span + span) % span;

/** @param {ImageBitmap} image @param {number} width */
function bakeCloud(image, width) {
  const height = width * image.height / image.width;
  const pad = 64;
  const tile = new OffscreenCanvas(Math.ceil(width + pad * 2), Math.ceil(height + pad * 2));
  const ink = tile.getContext('2d');
  if (!ink) return null;
  ink.shadowColor = 'rgba(68,88,112,.25)';
  ink.shadowBlur = 14;
  ink.shadowOffsetX = 9;
  ink.shadowOffsetY = 19;
  ink.drawImage(image, pad, pad, width, height);
  return { tile, pad, height };
}

/** @param {number} width @param {number} height @param {ImageBitmap[]} images */
function bakeField(width, height, images) {
  return cloudLayers.flatMap((layer, index) => {
    const strip = new OffscreenCanvas(width, height);
    const ink = strip.getContext('2d');
    if (!ink) return [];

    const size = width * layer.scale;
    const depth = size * 374 / 724;
    const columns = Math.ceil(width / (size * 1.18));
    const rows = Math.ceil(height / (depth * 1.25)) + 1;
    const tiles = images.map(image => bakeCloud(image, size));

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const cached = tiles[(row + column + index) % tiles.length];
        if (!cached) continue;
        const jitter = Math.sin(row * 127.1 + column * 311.7 + index * 74.7);
        const x = wrap(column * width / columns + (row % 2) * size * .48 + jitter * size * .14, width) - cached.pad;
        const y = (row - .3 + index * .28) * depth * 1.25 + jitter * depth * .18 - cached.height / 2 - cached.pad;
        ink.drawImage(cached.tile, x, y);
        if (x < 0) ink.drawImage(cached.tile, x + width, y);
        if (x + cached.tile.width > width) ink.drawImage(cached.tile, x - width, y);
      }
    }
    const repeated = new OffscreenCanvas(width * 2, height);
    const output = repeated.getContext('2d');
    if (!output) return [];
    output.drawImage(strip, 0, 0);
    output.drawImage(strip, width, 0);
    return [{ bitmap: repeated.transferToImageBitmap(), layer }];
  });
}

self.onmessage = async ({ data: { width, height, urls } }) => {
  try {
    const images = await Promise.all(urls.map(async url => {
      const source = await fetch(url);
      if (!source.ok) throw new Error('Cloud image unavailable');
      return createImageBitmap(await source.blob());
    }));
    const layers = bakeField(width, height, images);
    self.postMessage(layers, layers.map(({ bitmap }) => bitmap));
  } catch {
    self.postMessage([]);
  }
};
