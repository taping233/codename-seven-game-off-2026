import { FRAME_LIMITS, QUALITY_PRESETS, getPerformanceSettings, hasUnsavedPerformanceSettings, setPerformanceSettings } from '../core/performance-settings.js';
import { uiText } from './game-language.js';

const unsavedMessage = () => uiText('已生效但保存失败；重载后可能恢复原设置。', 'Changes are active but could not be saved. Reloading may restore your previous settings.');
const QUALITY_NAMES = { low: 'Power Saving', balanced: 'Balanced (recommended)', high: 'High Quality' };

const QUALITY_HELP = Object.freeze({
  low: () => uiText('降低画布清晰度，关闭部分装饰动效，减轻绘制负担。', 'Lower rendering resolution and turn off some decorative effects to reduce graphics load.'),
  balanced: () => uiText('保留较高的画布清晰度，减少装饰光效。', 'Keep a higher rendering resolution with fewer lighting effects.'),
  high: () => uiText('提高画布清晰度，保留完整的装饰光效。', 'Increase rendering resolution and keep all lighting effects.'),
});

export function performanceSettingsHTML() {
  const value = getPerformanceSettings();
  return `<div class="performance-controls">
    <label class="performance-setting" for="setQuality"><span>${uiText('画质档位', 'Graphics Quality')}</span><select id="setQuality">${Object.entries(QUALITY_PRESETS).map(([key, preset]) => `<option value="${key}"${key === value.quality ? ' selected' : ''}>${uiText(preset.label, QUALITY_NAMES[key])}</option>`).join('')}</select></label>
    <p id="setQualityHelp" class="performance-help">${QUALITY_HELP[value.quality]()}</p>
    <label class="performance-setting" for="setFrameLimit"><span>${uiText('画布动画帧率上限', 'Animation Frame Rate Limit')}</span><select id="setFrameLimit">${FRAME_LIMITS.map(fps => `<option value="${fps}"${fps === value.fps ? ' selected' : ''}>${fps} FPS${fps === 60 ? uiText('（推荐）', ' (recommended)') : ''}</option>`).join('')}</select></label>
    <p id="setFrameHelp" class="performance-help">${uiText('地图动画使用所选上限。战斗角色最高 60 FPS，庭院最高 30 FPS。', 'Map animations use this limit. Battle characters are capped at 60 FPS and the courtyard at 30 FPS.')}</p>
    <p class="performance-help">${uiText('修改立即生效，战斗速度保持不变。', 'Changes apply immediately. Battle speed stays the same.')}</p>
    <p id="setPerformanceStatus" class="performance-help" role="status" aria-live="polite">${hasUnsavedPerformanceSettings() ? unsavedMessage() : ''}</p>
  </div>`;
}
export function bindPerformanceSettings(root) {
  const quality = /** @type {HTMLSelectElement} */ (root.querySelector('#setQuality'));
  const fps = /** @type {HTMLSelectElement} */ (root.querySelector('#setFrameLimit'));
  quality.setAttribute('aria-describedby', 'setQualityHelp');
  fps.setAttribute('aria-describedby', 'setFrameHelp');
  const change = () => {
    const result = setPerformanceSettings({ quality: quality.value, fps: fps.value });
    /** @type {HTMLSelectElement} */ (root.querySelector('#setQualityHelp')).textContent = QUALITY_HELP[result.quality]();
    /** @type {HTMLSelectElement} */ (root.querySelector('#setPerformanceStatus')).textContent = result.saved ? uiText('已保存，立即生效', 'Changes saved and applied.') : unsavedMessage();
  };
  quality.addEventListener('change', change);
  fps.addEventListener('change', change);
}
