import { Input } from '../core/input.js';
import { esc } from '../core/shared.js';
import { isAvailableControl } from './action-dispatch.js';
const ACTION_NAMES = { roll: '切换路线', camRotateL: '镜头左转', camRotateR: '镜头右转', camOverview: '地图全景', camFocus: '定位当前地点', backpack: '打开背包', nodeNumbers: '节点编号', moveConfirm: '确认前往', moveCancel: '取消选择', movePrev: '上一条路线' };
export function inputSettingsHTML() {
  const bindings = Object.keys(Input.DEFAULT_BINDINGS).map(action => `<div class="setting-binding-row"><span>${esc(ACTION_NAMES[action])}</span><button type="button" data-rebind="${action}" aria-label="${esc(ACTION_NAMES[action])}，当前键位 ${esc(Input.bindingLabel(action))}">${esc(Input.bindingLabel(action))}</button></div>`).join('');
  return `<section class="settings-group settings-input"><h4 class="set-h">键盘快捷键</h4><p class="hint">点击当前键位，再按新键。按 Esc 取消。新键已被占用时会先询问。</p><label class="chk"><span>启用单字母快捷键</span><input id="setLetterShortcuts" type="checkbox" role="switch" ${Input.lettersEnabled ? 'checked' : ''}></label><div class="settings-bindings">${bindings}</div><p data-binding-status role="status" aria-live="polite"></p><button type="button" data-binding-reset>恢复默认键位</button></section>`;
}
export function bindInputSettings(root, confirmAction) {
  const status = root.querySelector('[data-binding-status]');
  let listening = null;
  let revision = 0;
  const live = () => root.isConnected && !root.closest('.closing, [data-ui-closing]') && isAvailableControl(root);
  const update = () => root.querySelectorAll('[data-rebind]').forEach(button => {
    const action = button.dataset.rebind;
    const label = Input.bindingLabel(action);
    button.textContent = label;
    button.setAttribute('aria-label', `${ACTION_NAMES[action]}，当前键位 ${label}`);
  });
  const cancel = () => {
    revision++; listening = null; delete root.dataset.keyListening;
    if (live()) { update(); status.textContent = '已取消修改'; }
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
    button.textContent = '请按新键…';
    button.setAttribute('aria-label', `${ACTION_NAMES[listening]}，请按新键`);
    status.textContent = '按 Esc 取消修改';
  }));
  root.querySelector('[data-binding-reset]')?.addEventListener('click', () => {
    if (!live()) return;
    revision++; listening = null; delete root.dataset.keyListening; Input.reset();
    if (live()) { update(); status.textContent = '已恢复默认键位'; }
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
      try { approved = await confirmAction({ title: '按键已被占用', message: `此键正在用于「${ACTION_NAMES[conflict]}」。替换后，此键改为「${ACTION_NAMES[action]}」。`, confirmLabel: '替换绑定' }); }
      catch { if (request === revision && live()) { update(); status.textContent = '修改未完成，请重试'; } return; }
      if (request !== revision || !live()) return;
      if (!approved) { update(); status.textContent = '已取消修改'; return; }
    }
    if (request !== revision || !live()) return;
    Input.rebind(action, key);
    if (live()) { update(); status.textContent = `已修改「${ACTION_NAMES[action]}」的键位。`; }
  }, true);
}
