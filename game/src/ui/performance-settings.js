import { FRAME_LIMITS, QUALITY_PRESETS, getPerformanceSettings, hasUnsavedPerformanceSettings, setPerformanceSettings } from '../core/performance-settings.js';

const UNSAVED_MESSAGE = '已生效但保存失败；重载后可能恢复原设置。';

const QUALITY_HELP = Object.freeze({
  low: '降低画布清晰度，关闭部分装饰动效，减轻绘制负担。',
  balanced: '保留较高的画布清晰度，减少装饰光效。',
  high: '提高画布清晰度，保留完整的装饰光效。',
});

export function performanceSettingsHTML() {
  const value = getPerformanceSettings();
  return `<div class="performance-controls">
    <label class="performance-setting" for="setQuality"><span>画质档位</span><select id="setQuality">${Object.entries(QUALITY_PRESETS).map(([key, preset]) => `<option value="${key}"${key === value.quality ? ' selected' : ''}>${preset.label}</option>`).join('')}</select></label>
    <p id="setQualityHelp" class="performance-help">${QUALITY_HELP[value.quality]}</p>
    <label class="performance-setting" for="setFrameLimit"><span>画布动画帧率上限</span><select id="setFrameLimit">${FRAME_LIMITS.map(fps => `<option value="${fps}"${fps === value.fps ? ' selected' : ''}>${fps} FPS${fps === 60 ? '（推荐）' : ''}</option>`).join('')}</select></label>
    <p id="setFrameHelp" class="performance-help">地图动画使用所选上限。战斗角色最高 60 FPS，庭院最高 30 FPS。</p>
    <p class="performance-help">修改立即生效，战斗速度保持不变。</p>
    <p id="setPerformanceStatus" class="performance-help" role="status" aria-live="polite">${hasUnsavedPerformanceSettings() ? UNSAVED_MESSAGE : ''}</p>
  </div>`;
}
export function bindPerformanceSettings(root) {
  const quality = /** @type {HTMLSelectElement} */ (root.querySelector('#setQuality'));
  const fps = /** @type {HTMLSelectElement} */ (root.querySelector('#setFrameLimit'));
  quality.setAttribute('aria-describedby', 'setQualityHelp');
  fps.setAttribute('aria-describedby', 'setFrameHelp');
  const change = () => {
    const result = setPerformanceSettings({ quality: quality.value, fps: fps.value });
    /** @type {HTMLSelectElement} */ (root.querySelector('#setQualityHelp')).textContent = QUALITY_HELP[result.quality];
    /** @type {HTMLSelectElement} */ (root.querySelector('#setPerformanceStatus')).textContent = result.saved ? '已保存，立即生效' : UNSAVED_MESSAGE;
  };
  quality.addEventListener('change', change);
  fps.addEventListener('change', change);
}
