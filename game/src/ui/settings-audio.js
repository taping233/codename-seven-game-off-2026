import { uiText } from './game-language.js';
import '../../css/settings-audio.css';

// Live feedback belongs to this settings page only; no polling or automatic download retries.
export function bindSettingsAudio(root, overlay, sound) {
  const status = /** @type {HTMLElement} */ (root.querySelector('#setMusicStatus'));
  const retry = /** @type {HTMLButtonElement} */ (root.querySelector('#setMusicRetry'));
  const sfxStatus = /** @type {HTMLElement | null} */ (root.querySelector('#setSfxStatus'));
  const master = /** @type {HTMLInputElement | null} */ (root.querySelector('#setMasterMute'));
  const sfxRetry = /** @type {HTMLButtonElement | null} */ (root.querySelector('#setSfxRetry'));
  const events = new AbortController();
  const current = () => root.isConnected && !overlay.hidden && overlay.contains(root);
  const stop = () => { events.abort(); observer.disconnect(); };
  /** @param {HTMLElement} element @param {string} message @param {string} tone */
  const showStatus = (element, message, tone) => {
    if (element.textContent !== message) element.textContent = message;
    if (element.dataset.feedbackState !== tone) element.dataset.feedbackState = tone;
  };
  const update = () => {
    if (!current()) { stop(); return; }
    if (master) master.checked = !!sound.muted;
    const state = sound.musicPlayback;
    retry.hidden = !state?.canRetry;
    retry.disabled = !state?.canRetry;
    if (sound.muted && !sound.musicMuted) showStatus(status, '', 'neutral');
    else if (state?.muted) showStatus(status, uiText('音乐已静音。', 'Music is muted.'), 'neutral');
    else if (state?.error?.stage === 'load') showStatus(status, state.current && state.playing
      ? uiText('当前场景音乐加载失败，仍在播放上一首。可手动重试。', 'Could not load music for this scene. The previous track is still playing. You can retry.')
      : uiText('音乐加载失败，请检查网络后重试。', 'Could not load music. Check your connection and retry.'), 'failure');
    else if (state?.error?.stage === 'play') showStatus(status, uiText('音乐播放等待浏览器授权，请点击页面或按键后重试。', 'Click the page or press a key to allow playback, then retry.'), 'waiting');
    else if (state?.enabled && state.requested && (!state.playing || state.current !== state.requested)) showStatus(status, uiText('正在加载音乐…', 'Loading music…'), 'waiting');
    else if (state?.playing) showStatus(status, uiText('音乐播放正常。', 'Music is playing.'), 'success');
    else showStatus(status, '', 'neutral');
    if (sfxStatus && sfxRetry) {
      const state = sound.sfxPlayback;
      const canRetry = !!state?.canRetry && !state?.muted && !state?.hidden;
      sfxRetry.hidden = !canRetry; sfxRetry.disabled = !canRetry;
      if (sound.muted && !sound.sfxMuted) showStatus(sfxStatus, '', 'neutral');
      else if (state?.muted) showStatus(sfxStatus, uiText('音效已静音。', 'Sound effects are muted.'), 'neutral');
      else if (state?.hidden) showStatus(sfxStatus, uiText('页面隐藏时暂停音效。', 'Sound effects pause while the page is hidden.'), 'neutral');
      else if (state?.loading) showStatus(sfxStatus, uiText(`正在加载音效（${state.loaded || 0} 项已就绪）…`, `Loading sound effects (${state.loaded || 0} ready)…`), 'waiting');
      else if (state?.failed) showStatus(sfxStatus, uiText(`${state.failed} 项音效加载失败，可手动重试。`, `Sound effects that failed to load: ${state.failed}. You can retry.`), 'failure');
      else if (state?.loaded) showStatus(sfxStatus, uiText('音效已就绪。', 'Sound effects are ready.'), 'success');
      else showStatus(sfxStatus, uiText('首次点击或按键后加载音效。', 'Click or press a key to load sound effects.'), 'waiting');
    }
  };
  const observer = new MutationObserver(() => { if (!current()) stop(); });
  observer.observe(overlay, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
  document.addEventListener('sdt-sfx-state', update, { signal: events.signal });
  document.addEventListener('sdt-music-state', update, { signal: events.signal });
  document.addEventListener('sdt-master-mute-change', update, { signal: events.signal });
  document.addEventListener('sdt-overlay-close', stop, { signal: events.signal });
  retry.addEventListener('click', () => {
    if (!current()) { stop(); return; }
    if (!sound.musicPlayback?.canRetry) { update(); return; }
    sound.retryMusic();
    update();
  }, { signal: events.signal });
  sfxRetry?.addEventListener('click', () => {
    if (!current()) { stop(); return; }
    if (sound.sfxPlayback?.canRetry) sound.retrySamples?.();
    update();
  }, { signal: events.signal });
  update();
  return stop;
}
