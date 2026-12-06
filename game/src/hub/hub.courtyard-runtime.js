import { uiText } from '../ui/game-language.js';
import { getPerformanceSettings, getQualityPreset, onPerformanceSettingsChange } from '../core/performance-settings.js';
import { assetUrl } from '../core/asset-url.js';
import { Random } from '../core/random.js';
import { createRainTableau } from './courtyard.rain-tableau.js';
import { createKoiPond } from './courtyard-vendor/KoiPond.js';
import { watchSurfaceActivity } from '../ui/surface-activity.js';
import { createVisualResourceRecovery } from '../ui/visual-resource-recovery.js';

// 生命周期由基地独立页负责；返回的清理函数可重复调用。
export function mountCourtyardV3(root, preferenceStore) {
  const host = root.matches?.('[data-courtyard]') ? root : root.querySelector('[data-courtyard]');
  if (!host) return () => {};
  const overlay = host.closest('#overlay');
  const departed = () => !host.isConnected || (overlay && (!overlay.contains(host) || overlay.hidden
    || overlay.classList.contains('closing') || overlay.hasAttribute('data-ui-closing')));
  const preferences = preferenceStore.read();
  let rain = preferences.rain;
  const canvas = host.querySelector('.courtyard-v3-canvas');
  const backdrop = host.querySelector('.courtyard-v3-backdrop');
  const rainCanvas = host.querySelector('.courtyard-v3-rain-layer');
  const scene = host.querySelector('.courtyard-v3-scene');
  const status = host.querySelector('.courtyard-v3-status');
  const controls = host.querySelector('.courtyard-v3-controls');
  const pauseButton = controls.querySelector('[data-courtyard-control="pause"]');
  const soundButton = controls.querySelector('[data-courtyard-control="sound"]');
  const rainButton = controls.querySelector('[data-courtyard-control="rain"]');
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reducedMotion = () => !!media?.matches || document.body.classList.contains('reduce-motion');
  if (!canvas.getContext('2d')) {
    status.textContent = uiText('当前浏览器无法显示庭院', 'The courtyard cannot be displayed in this browser.');
    controls.querySelectorAll('button').forEach(button => { button.disabled = true; });
    return () => {};
  }
  const settings = { intensity:preferences.intensity };
  let disposed = false, paused = false, frame = 0, previous = null, nextDraw = 0, image = null, feedbackTimer = 0;
  let soundEnabled = false, audio = null, noise = null, rainGain = null, rainFilter = null;
  let engine = null, koi = null;
  let activity = null, surfaceActive = false, lastReduced = null;
  let pointerBounds = null, hoverFrame = 0, hoverPoint = null;
  const measurePointerBounds = () => { if (!disposed) pointerBounds = canvas.getBoundingClientRect(); };
  const clearHover = () => {
    if (hoverFrame) cancelAnimationFrame(hoverFrame);
    hoverFrame = 0; hoverPoint = null;
  };
  const running = () => !disposed && !paused && surfaceActive && !reducedMotion();
  const draw = (dt = 0, animate = false) => {
    if (!engine || disposed) return;
    koi?.render(dt, animate);
    if (rain) engine.render(dt, animate);
  };
  const drawBackdrop = () => {
    if (disposed || !backdrop) return;
    const context = backdrop.getContext('2d');
    context.fillStyle = '#547980'; context.fillRect(0, 0, backdrop.width, backdrop.height);
    if (image?.complete && image.naturalWidth) {
      const scale = Math.max(backdrop.width / image.naturalWidth, backdrop.height / image.naturalHeight);
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
      context.drawImage(image, (backdrop.width - width) / 2, (backdrop.height - height) / 2, width, height);
      // 静态岸边只随底图/尺寸重绘；克制的苔色与落叶留出中央水域。
      const shore = [[.025,.18,-.5], [.045,.84,.4], [.955,.13,.7], [.975,.77,-.3]];
      const detail = Math.min(backdrop.width, backdrop.height);
      for (const [x, y, angle] of shore) {
        context.save(); context.translate(backdrop.width * x, backdrop.height * y); context.rotate(angle);
        const size = detail * .025;
        context.fillStyle = 'rgba(44,67,49,.24)'; context.beginPath();
        context.moveTo(-size, 0);
        context.bezierCurveTo(-size, -size * .7, size * .2, -size * .8, size, -size * .3);
        context.bezierCurveTo(size * 1.3, size * .4, -size * .5, size * .8, -size, 0); context.fill();
        context.translate(size * .7, size * 1.4);
        context.fillStyle = 'rgba(21,43,43,.22)'; context.beginPath();
        context.ellipse(1, 2, size * .55, size * .22, 0, 0, Math.PI * 2); context.fill();
        context.fillStyle = 'rgba(163,151,96,.58)'; context.beginPath();
        context.moveTo(-size * .6, 0);
        context.quadraticCurveTo(0, -size * .5, size * .6, 0);
        context.quadraticCurveTo(0, size * .35, -size * .6, 0); context.fill();
        context.restore();
      }
      host.classList.add('scene-ready');
    }
  };
  const resize = () => {
    if (disposed) return;
    const bounds = scene.getBoundingClientRect();
    measurePointerBounds();
    // 受控像素预算；仅绘制当前窗口，不启动隐藏副场景。
    const scale = Math.min(getQualityPreset().courtyardScale, window.devicePixelRatio || 1, 1500 / Math.max(1, bounds.width));
    const width = Math.max(1, Math.round(bounds.width * scale));
    const height = Math.max(1, Math.round(bounds.height * scale));
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width; canvas.height = height;
    rainCanvas.width = width; rainCanvas.height = height;
    backdrop.width = width; backdrop.height = height; drawBackdrop();
    engine?.resize(width, height);
    koi?.resize(width, height);
    draw();
  };
  resize();
  engine = createRainTableau(rainCanvas, { sceneBackdrop:true });
  engine.setIntensity(settings.intensity);
  engine.setPalette(preferences.palette);
  const syncRainControls = () => {
    rainCanvas.hidden = !rain;
    rainButton.textContent = rain ? uiText('关闭雨', 'Turn Rain Off') : uiText('开启雨', 'Turn Rain On'); rainButton.setAttribute('aria-pressed', String(rain));
    soundButton.disabled = !rain;
    const intensityButton = controls.querySelector('[data-courtyard-control="interact"]');
    intensityButton.disabled = !rain;
    intensityButton.textContent = settings.intensity === 80 ? uiText('雨势：大雨', 'Rain: Heavy') : uiText('雨势：细雨', 'Rain: Drizzle');
    controls.querySelectorAll('[data-palette]').forEach(button => {
      button.disabled = !rain;
      button.setAttribute('aria-pressed', String(button.dataset.palette === preferences.palette));
    });
  };
  const savePreferences = () => {
    preferences.rain = rain; preferences.intensity = settings.intensity;
    if (!preferenceStore.write(preferences)) status.textContent = uiText('环境设置本次生效，暂未保存到本机', 'Environment settings applied for this visit. Could not save them locally.');
  };
  syncRainControls();
  koi = createKoiPond(canvas, { onProgress: ({ found, total, eaten }) => {
    controls.querySelector('[data-pond-found]').textContent = found === total ? uiText(`已找到全部 ${total} 条锦鲤`, `Found all ${total} koi`) : uiText(`发现锦鲤 ${found} / ${total}`, `Koi discovered ${found} / ${total}`);
    controls.querySelector('[data-pond-eaten]').textContent = uiText(`吃食 ${eaten} 次`, `Feedings ${eaten}`);
  } });
  engine.resize(canvas.width, canvas.height);
  const backdropRecovery = createVisualResourceRecovery({ host:scene, floating:true,
    source:assetUrl('assets/scenes/courtyard-pond-v4.webp'), label:uiText('庭院背景暂未加载', 'Courtyard background is still loading'),
    isCurrent:() => !disposed && !departed(),
    apply:loaded => { image = loaded; drawBackdrop(); draw(); },
  });
  backdropRecovery.load();
  drawBackdrop();
  draw();
  const stopSound = () => {
    try { noise?.stop(); } catch { /* 尚未启动的音源也须继续释放上下文。 */ }
    noise?.disconnect(); noise = null;
    rainGain?.disconnect(); rainFilter?.disconnect(); rainGain = rainFilter = null;
    const oldAudio = audio; audio = null;
    oldAudio?.close().catch(() => {});
    soundEnabled = false; soundButton.textContent = uiText('声音：关', 'Sound: Off'); soundButton.setAttribute('aria-pressed', 'false');
  };
  const soundState = () => {
    if (!audio) return;
    const operation = !surfaceActive || paused ? audio.suspend() : audio.resume();
    operation.catch(() => {});
  };
  const syncRainSound = () => {
    if (!audio || !rainGain || !rainFilter) return;
    const heavy = settings.intensity === 80;
    for (const [param, value] of [[rainGain.gain, heavy ? .095 : .035], [rainFilter.frequency, heavy ? 2200 : 1100]]) {
      if (param.setTargetAtTime) param.setTargetAtTime(value, audio.currentTime, .15);
      else param.value = value;
    }
  };
  const toggleSound = (remember = true) => {
    if (!rain) return;
    if (audio) { stopSound(); preferences.sound = false; if (remember) savePreferences(); return; }
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) { soundButton.textContent = uiText('声音不可用', 'Sound unavailable'); soundButton.disabled = true; return; }
    try {
      audio = new Audio();
      const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      const samples = buffer.getChannelData(0);
      let smooth = 0;
      for (let i = 0; i < samples.length; i++) { smooth = .97 * smooth + .03 * (Random.random('audio') * 2 - 1); samples[i] = rain ? smooth * 4 : smooth * 2.5; }
      noise = audio.createBufferSource(); noise.buffer = buffer; noise.loop = true;
      rainFilter = audio.createBiquadFilter(); rainFilter.type = 'lowpass';
      rainGain = audio.createGain(); rainGain.gain.value = 0;
      syncRainSound();
      noise.connect(rainFilter); rainFilter.connect(rainGain); rainGain.connect(audio.destination); noise.start();
      soundEnabled = true; soundButton.textContent = uiText('声音：开', 'Sound: On'); soundButton.setAttribute('aria-pressed', 'true');
      status.textContent = '';
      soundState();
      if (remember) { preferences.sound = true; savePreferences(); }
    } catch { stopSound(); status.textContent = uiText('声音暂不可用', 'Sound is temporarily unavailable.'); }
  };
  const loop = time => {
    frame = 0;
    if (departed()) { dispose(); return; }
    if (!running()) return;
    const interval = 1000 / Math.min(30, getPerformanceSettings().fps);
    if (previous === null || time >= nextDraw - .5) {
      draw(previous === null ? 1 / 30 : Math.min(.05, (time - previous) / 1000), true);
      nextDraw = previous === null ? time + interval
        : nextDraw + Math.max(1, Math.floor((time - nextDraw) / interval) + 1) * interval;
      previous = time;
    }
    frame = requestAnimationFrame(loop);
  };
  const sync = () => {
    if (disposed) return;
    if (departed()) { dispose(); return; }
    if (frame) cancelAnimationFrame(frame);
    frame = 0; previous = null; nextDraw = 0;
    const reduced = reducedMotion();
    lastReduced = reduced;
    host.classList.toggle('is-still', reduced || paused || !surfaceActive);
    pauseButton.textContent = reduced ? uiText('静态', 'Still') : paused ? uiText('继续', 'Resume') : uiText('暂停', 'Pause');
    pauseButton.disabled = reduced; pauseButton.setAttribute('aria-pressed', String(paused));
    if (running()) frame = requestAnimationFrame(loop);
    else draw();
    if (soundEnabled) soundState();
  };
  const interact = (x, y) => {
    if (disposed) return;
    const accepted = rain ? engine.tap(x, y) : true;
    koi.tap(x, y);
    koi.pointer(x, y);
    status.textContent = accepted === false ? uiText('轻点水面投喂', 'Tap the pond to feed the koi.') : rain ? uiText('已投喂 · 雨圈散开', 'Fed · Watch the Ripples') : uiText('已投喂 · 等锦鲤来吃', 'Fed · Wait for the Koi');
    clearTimeout(feedbackTimer); feedbackTimer = setTimeout(() => { if (!disposed) status.textContent = ''; }, 1400);
    draw();
  };
  const pointer = event => {
    if (!surfaceActive) return;
    // A tap is committed at its own event coordinates, including after a viewport change.
    clearHover();
    const bounds = canvas.getBoundingClientRect();
    pointerBounds = bounds;
    interact((event.clientX - bounds.left) / Math.max(1, bounds.width) * canvas.width,
      (event.clientY - bounds.top) / Math.max(1, bounds.height) * canvas.height);
  };
  const flushHover = () => {
    hoverFrame = 0;
    const point = hoverPoint; hoverPoint = null;
    if (disposed || !surfaceActive || !point || !pointerBounds) return;
    const bounds = pointerBounds;
    koi.pointer((point.x - bounds.left) / Math.max(1, bounds.width) * canvas.width,
      (point.y - bounds.top) / Math.max(1, bounds.height) * canvas.height);
    if (!running()) draw();
  };
  const hover = event => {
    if (!surfaceActive) return;
    hoverPoint = { x:event.clientX, y:event.clientY };
    if (!hoverFrame) hoverFrame = requestAnimationFrame(flushHover);
  };
  const leave = () => { clearHover(); koi.pointer(null, null); };
  const key = event => {
    if (!surfaceActive) return;
    if (!['Enter', ' '].includes(event.key)) return;
    event.preventDefault(); interact(canvas.width / 2, canvas.height / 2);
  };
  const control = event => {
    if (!surfaceActive) return;
    const action = event.target.closest('[data-courtyard-control]')?.dataset.courtyardControl;
    if (action === 'rain') {
      rain = !rain;
      syncRainControls();
      if (!rain) { stopSound(); preferences.sound = false; }
      status.textContent = rain ? uiText('雨落池塘', 'Rain is falling on the pond.') : uiText('雨已停 · 仍可投喂和寻找锦鲤', 'Rain has stopped. You can still feed and discover koi.');
      savePreferences(); draw();
    }
    if (action === 'sound') void toggleSound();
    if (action === 'feed') interact(canvas.width / 2, canvas.height / 2);
    if (action === 'pause') { paused = !paused; sync(); }
    if (action === 'palette' && rain) {
      preferences.palette = event.target.closest('button').dataset.palette;
      engine.setPalette(preferences.palette); syncRainControls(); savePreferences(); draw();
    }
    if (action === 'interact' && rain) {
      settings.intensity = settings.intensity === 40 ? 80 : 40;
      event.target.closest('button').textContent = settings.intensity === 40 ? uiText('雨势：细雨', 'Rain: Drizzle') : uiText('雨势：大雨', 'Rain: Heavy');
      engine.setIntensity(settings.intensity); syncRainSound(); savePreferences(); draw();
    }
  };
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  observer?.observe(scene);
  if (!observer) window.addEventListener('resize', resize);
  canvas.addEventListener('pointerdown', pointer); canvas.addEventListener('keydown', key);
  canvas.addEventListener('pointerenter', measurePointerBounds);
  canvas.addEventListener('pointermove', hover, { passive:true }); canvas.addEventListener('pointerleave', leave);
  window.addEventListener('scroll', measurePointerBounds, true);
  window.addEventListener('resize', measurePointerBounds);
  host.addEventListener('animationend', measurePointerBounds);
  host.addEventListener('transitionend', measurePointerBounds);
  controls.addEventListener('click', control);
  const unsubscribePerformance = onPerformanceSettingsChange(() => { resize(); sync(); });
  function dispose() {
    if (disposed) return;
    disposed = true;
    backdropRecovery.dispose();
    activity?.dispose(); activity = null;
    unsubscribePerformance();
    clearTimeout(feedbackTimer);
    clearHover();
    if (frame) cancelAnimationFrame(frame); frame = 0;
    observer?.disconnect(); window.removeEventListener('resize', resize);
    canvas.removeEventListener('pointerdown', pointer); canvas.removeEventListener('keydown', key);
    canvas.removeEventListener('pointermove', hover); canvas.removeEventListener('pointerleave', leave);
    canvas.removeEventListener('pointerenter', measurePointerBounds);
    window.removeEventListener('scroll', measurePointerBounds, true);
    window.removeEventListener('resize', measurePointerBounds);
    host.removeEventListener('animationend', measurePointerBounds);
    host.removeEventListener('transitionend', measurePointerBounds);
    controls.removeEventListener('click', control);
    if (image) { image.onload = null; image = null; }
    stopSound();
    engine.dispose();
    koi.dispose(); rainCanvas.width = rainCanvas.height = 1;
    canvas.width = canvas.height = 1;
    if (backdrop) backdrop.width = backdrop.height = 1;
  }
  activity = watchSurfaceActivity(host, {
    onChange:value => {
      surfaceActive = value;
      if (value) measurePointerBounds();
      else leave();
      sync();
    },
    onRefresh:() => {
      if (disposed) return;
      if (departed()) dispose();
      else if (lastReduced !== reducedMotion()) sync();
    },
  });
  if (disposed) activity.dispose();
  else if (rain && preferences.sound) toggleSound(false);
  return dispose;
}
