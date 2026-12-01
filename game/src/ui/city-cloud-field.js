import { motionReduced } from './motion-presets.js';

const cloudUrls = [
  new URL('../../assets/ui/settings/paper-cloud-small.png', import.meta.url).href,
  new URL('../../assets/ui/settings/paper-cloud-large.png', import.meta.url).href,
];

let cachedField;

/** Prepare the most recent viewport once. The worker only returns completed textures. */
function prepareField() {
  if (motionReduced() || typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') return null;
  const scale = Math.min(.7, 900 / Math.max(1, innerWidth), 600 / Math.max(1, innerHeight));
  const width = Math.max(1, Math.round(innerWidth * scale));
  const height = Math.max(1, Math.round(innerHeight * scale));
  if (cachedField?.width === width && cachedField.height === height) return cachedField.promise;
  cachedField?.dispose();

  let worker;
  try { worker = new Worker(new URL('./city-cloud-field.worker.js', import.meta.url), { type: 'module' }); }
  catch { return null; }

  const entry = { width, height, promise: null, dispose: () => {} };
  cachedField = entry;
  entry.promise = new Promise(resolve => {
    const finish = (layers = []) => {
      worker.terminate();
      if (!layers.length && cachedField === entry) cachedField = null;
      resolve(layers);
    };
    entry.dispose = () => finish();
    worker.onerror = () => finish();
    worker.onmessage = ({ data }) => {
      const textures = [];
      for (const { bitmap, layer } of data) {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('bitmaprenderer');
        if (context) {
          context.transferFromImageBitmap(bitmap);
          canvas.style.opacity = String(layer.opacity);
          textures.push({ canvas, layer });
        } else {
          bitmap.close();
        }
      }
      finish(textures);
    };
    worker.postMessage({ width, height, urls: cloudUrls });
  });
  return entry.promise;
}

export function prepareCityCloudField() {
  void prepareField();
}

/** @param {HTMLElement} cover @param {number} duration @param {AbortSignal} signal */
export async function mountCityCloudField(cover, duration, signal) {
  if (signal.aborted) return;
  const textures = await prepareField();
  if (!textures?.length || signal.aborted || !cover.isConnected || cover.classList.contains('black-transition-covered')) return;
  const field = document.createElement('div');
  field.className = 'city-cloud-field';
  field.setAttribute('aria-hidden', 'true');
  cover.append(field);
  const animations = [];
  for (const { canvas, layer } of textures) {
    field.append(canvas);
    // Sample the original sinusoidal gust once into compositor transform keyframes.
    const seconds = duration / 1000;
    const viewportWidth = Math.max(1, innerWidth);
    const frames = Array.from({ length: 9 }, (_, index) => {
      const t = index / 8;
      const drift = seconds * (layer.speed * t + 260 / Math.PI * (1 - Math.cos(Math.PI * t)) * layer.gust);
      return { transform: `translateX(${(Math.min(1, drift / viewportWidth) - 1) * 50}%)` };
    });
    animations.push(canvas.animate(frames, { duration, fill: 'forwards' }));
  }
  signal.addEventListener('abort', () => animations.forEach(animation => animation.cancel()), { once: true });
}
