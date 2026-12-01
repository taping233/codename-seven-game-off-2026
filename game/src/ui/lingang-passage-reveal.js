export function createLingangPassageReveal(canvas, { kind, origin, options, signal }) {
  if (signal?.aborted || typeof canvas.transferControlToOffscreen !== 'function' ||
      typeof Worker !== 'function') return Promise.resolve(null);

  return new Promise(resolve => {
    let worker;
    let stopped = false;
    let busy = false;
    let queued = null;
    let lastSent = null;
    let completeFrame;
    const finalFrame = new Promise(resolveFrame => { completeFrame = resolveFrame; });
    const dispose = () => {
      if (stopped) return;
      stopped = true;
      signal?.removeEventListener('abort', dispose);
      worker?.terminate();
      resolve(null);
      completeFrame();
    };
    const send = () => {
      if (busy || queued === null || stopped) return;
      busy = true;
      lastSent = queued;
      queued = null;
      worker.postMessage({ type: 'paint', progress: lastSent });
    };
    const draw = progress => {
      if (stopped) return false;
      queued = progress;
      send();
      return true;
    };
    try {
      worker = new Worker(new URL('./lingang-passage-reveal.worker.js', import.meta.url), { type: 'module' });
      const { width, height } = canvas;
      const surface = canvas.transferControlToOffscreen();
      signal?.addEventListener('abort', dispose, { once: true });
      worker.onerror = event => {
        console.warn('临港换层绘制线程中断。', event.message);
        dispose();
      };
      worker.onmessage = ({ data }) => {
        if (data.type === 'ready') {
          resolve({ duration: data.duration, draw, finalFrame, dispose });
        } else if (data.type === 'painted') {
          busy = false;
          if (lastSent === 1) completeFrame();
          send();
        } else if (data.type === 'error') {
          console.warn('临港换层遮罩绘制失败。', data.message);
          dispose();
        }
      };
      worker.postMessage({ type: 'init', canvas: surface, width, height, kind, origin, options }, [surface]);
    } catch {
      dispose();
    }
  });
}
