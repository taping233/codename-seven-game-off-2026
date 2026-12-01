// Use Pixi's renderer directly so auto-detection does not allocate and discard
// a WebGL context before initializing the actual battle frame canvas.
const WEBGL_UNAVAILABLE = 'This browser does not support WebGL. Try using the canvas renderer';

export async function loadFrameRenderer() {
  const { Renderer, Container, Ticker, Sprite, Texture, RENDERER_TYPE } = await import('pixi.js');
  function createApplication(options) {
    let renderer;
    try {
      renderer = new Renderer(options);
    } catch (error) {
      // Preserve real initialization failures for the caller's cleanup/retry.
      // Pixi 7's ContextSystem uses this error when no actual WebGL context opens.
      if (error?.message !== WEBGL_UNAVAILABLE) throw error;
      return import('pixi.js-legacy').then(({ Application }) => {
        const app = new Application({ ...options, forceCanvas: true });
        app.ticker.remove(app.render, app);
        return app;
      });
    }
    const stage = new Container();
    const ticker = new Ticker();
    return { renderer, stage, ticker, view: renderer.view,
      start: () => ticker.start(), stop: () => ticker.stop(),
      destroy(removeView, stageOptions) {
        ticker.destroy();
        stage.destroy(stageOptions);
        renderer.destroy(removeView);
      },
    };
  }
  return { createApplication, Sprite, Texture, RENDERER_TYPE };
}
