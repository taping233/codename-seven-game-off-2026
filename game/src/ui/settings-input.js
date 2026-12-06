import { uiText } from './game-language.js';
import { Input } from '../core/input.js';
import { esc } from '../core/shared.js';
import { isAvailableControl } from './action-dispatch.js';
const ACTION_NAMES = {
  roll: ['切换路线', 'Next Route'],
  camRotateL: ['镜头左转', 'Rotate Camera Left'],
  camRotateR: ['镜头右转', 'Rotate Camera Right'],
  camOverview: ['地图全景', 'Map Overview'],
  camFocus: ['定位当前地点', 'Focus Current Location'],
  backpack: ['打开背包', 'Open Backpack'],
  nodeNumbers: ['节点编号', 'Toggle Node Numbers'],
  moveConfirm: ['确认前往', 'Confirm Travel'],
  moveCancel: ['取消选择', 'Cancel Selection'],
  movePrev: ['上一条路线', 'Previous Route'],
};
const actionName = action => uiText(ACTION_NAMES[action][0], ACTION_NAMES[action][1]);
const bindingLabel = action => Input.bindingLabel(action, { space: uiText('空格', 'Space'), unbound: uiText('未绑定', 'Unbound') });
const bindingDescription = (action, key) => uiText(`${actionName(action)}，当前键位 ${key}`, `${actionName(action)}, current key: ${key}`);
export function inputSettingsHTML() {
  const bindings = Object.keys(Input.DEFAULT_BINDINGS).map(action => {
    const key = bindingLabel(action);
    return `<div class="setting-binding-row"><span>${esc(actionName(action))}</span><button type="button" data-rebind="${action}" aria-label="${esc(bindingDescription(action, key))}">${esc(key)}</button></div>`;
  }).join('');
  return `<section class="settings-group settings-input"><h4 class="set-h">${uiText('键盘快捷键', 'Keyboard Shortcuts')}</h4><p class="hint">${uiText('点击当前键位，再按新键。按 Esc 取消。新键已被占用时会先询问。', 'Select a binding and press a new key. Press Esc to cancel. If the key is in use, you will be asked to confirm.')}</p><label class="chk"><span>${uiText('启用单字母快捷键', 'Enable single-letter shortcuts')}</span><input id="setLetterShortcuts" type="checkbox" role="switch" ${Input.lettersEnabled ? 'checked' : ''}></label><div class="settings-bindings">${bindings}</div><p data-binding-status role="status" aria-live="polite"></p><button type="button" data-binding-reset>${uiText('恢复默认键位', 'Reset to Default')}</button></section>`;
}
export function bindInputSettings(root, confirmAction) {
  const status = root.querySelector('[data-binding-status]');
  let listening = null;
  let revision = 0;
  const live = () => root.isConnected && !root.closest('.closing, [data-ui-closing]') && isAvailableControl(root);
  const update = () => root.querySelectorAll('[data-rebind]').forEach(button => {
    const action = button.dataset.rebind;
    const label = bindingLabel(action);
    button.textContent = label;
    button.setAttribute('aria-label', bindingDescription(action, label));
  });
  const cancel = () => {
    revision++; listening = null; delete root.dataset.keyListening;
    if (live()) { update(); status.textContent = uiText('已取消修改', 'Change canceled.'); }
  };
  root.querySelector('#setLetterShortcuts')?.addEventListener('change', event => {
    if (!live()) return;
    if (listening) cancel();
    Input.setLettersEnabled(event.target.checked);
  });
  root.addEventListener('focusin', event => {
    if (listening && event.target instanceof Element && !event.target.closest(`[data-rebind="${listening}"]`)) cancel();
  });
  root.querySelectorAll('[data-rebind]').forEach(button => button.addEventListener('click', () => {
    if (!live() || !isAvailableControl(button)) return;
    revision++;
    listening = button.dataset.rebind; root.dataset.keyListening = 'true'; update();
    button.textContent = uiText('请按新键…', 'Press a new key…');
    button.setAttribute('aria-label', uiText(`${actionName(listening)}，请按新键`, `${actionName(listening)}, press a new key`));
    status.textContent = uiText('按 Esc 取消修改', 'Press Esc to cancel.');
  }));
  root.querySelector('[data-binding-reset]')?.addEventListener('click', () => {
    if (!live()) return;
    revision++; listening = null; delete root.dataset.keyListening; Input.reset();
    if (live()) { update(); status.textContent = uiText('已恢复默认键位', 'Default bindings restored.'); }
  });
  root.addEventListener('keydown', async event => {
    if (!listening || event.isComposing || event.keyCode === 229) return;
    if (!live() || !isAvailableControl(root.querySelector(`[data-rebind="${listening}"]`))) { cancel(); return; }
    if (event.key === 'Tab') { cancel(); return; }
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.key === 'Escape') { cancel(); return; }
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(event.key)) return;
    const action = listening, request = revision, key = event.key;
    listening = null; delete root.dataset.keyListening;
    const conflict = Object.keys(Input.bindings).find(other => other !== action && Input.bindings[other].includes(event.key.toLowerCase()));
    if (conflict) {
      let approved;
      try { approved = await confirmAction({
        title: uiText('按键已被占用', 'Key already in use'),
        message: uiText(`此键正在用于「${actionName(conflict)}」。替换后，此键改为「${actionName(action)}」。`,
          `This key is assigned to “${actionName(conflict)}”. Move it to “${actionName(action)}”?`),
        confirmLabel: uiText('替换绑定', 'Replace Binding'),
      }); }
      catch { if (request === revision && live()) { update(); status.textContent = uiText('修改未完成，请重试', 'Could not change the binding. Try again.'); } return; }
      if (request !== revision || !live()) return;
      if (!approved) { update(); status.textContent = uiText('已取消修改', 'Change canceled.'); return; }
    }
    if (request !== revision || !live()) return;
    Input.rebind(action, key);
    if (live()) { update(); status.textContent = uiText(`已修改「${actionName(action)}」的键位。`, `Updated the binding for “${actionName(action)}”.`); }
  }, true);
}
