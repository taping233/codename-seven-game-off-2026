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
    else if (state?.muted) showStatus(status, '音乐已静音。', 'neutral');
    else if (state?.error?.stage === 'load') showStatus(status, state.current && state.playing
      ? '当前场景音乐加载失败，仍在播放上一首。可手动重试。'
      : '音乐加载失败，请检查网络后重试。', 'failure');
    else if (state?.error?.stage === 'play') showStatus(status, '音乐播放等待浏览器授权，请点击页面或按键后重试。', 'waiting');
    else if (state?.enabled && state.requested && (!state.playing || state.current !== state.requested)) showStatus(status, '正在加载音乐…', 'waiting');
    else if (state?.playing) showStatus(status, '音乐播放正常。', 'success');
    else showStatus(status, '', 'neutral');
    if (sfxStatus && sfxRetry) {
      const state = sound.sfxPlayback;
      const canRetry = !!state?.canRetry && !state?.muted && !state?.hidden;
      sfxRetry.hidden = !canRetry; sfxRetry.disabled = !canRetry;
      if (sound.muted && !sound.sfxMuted) showStatus(sfxStatus, '', 'neutral');
      else if (state?.muted) showStatus(sfxStatus, '音效已静音。', 'neutral');
      else if (state?.hidden) showStatus(sfxStatus, '页面隐藏时暂停音效。', 'neutral');
      else if (state?.loading) showStatus(sfxStatus, `正在加载音效（${state.loaded || 0} 项已就绪）…`, 'waiting');
      else if (state?.failed) showStatus(sfxStatus, `${state.failed} 项音效加载失败，可手动重试。`, 'failure');
      else if (state?.loaded) showStatus(sfxStatus, '音效已就绪。', 'success');
      else showStatus(sfxStatus, '首次点击或按键后加载音效。', 'waiting');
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
