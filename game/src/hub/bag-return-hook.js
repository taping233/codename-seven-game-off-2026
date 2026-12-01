/* 背包来源页返回钩子（迭代评审 09-20 C-P1）：
 * 从事件页/物资格页/商店等覆盖页上打开背包再关闭后，恢复原页面——此前事件/物资格页
 * 没有登记恢复路径，closeBackpack 兜底回 idle 会吞掉整格结算。
 * 独立成中立小模块：game.run.scenes / game.run.flow 与 game.bag 都要读写钩子，
 * 系统菜单也复用同一来源拥有者；离开前捕获纯展示状态，返回时由原渲染入口重建。
 * 三方直接互相导入会成环；boot 原有 setBagReturnHook 引用经 game.bag 再导出不受影响。 */

import { captureBattleContext } from '../battle/battle-loader.js';
import { captureOverlayReturnState, createOverlayReturn, restoreOverlayReturnState } from '../ui/overlay-return-state.js';
import { captureOverlayPage } from '../ui/overlay-page.js';

let hook = null;

function createOwner(back, { presentation = true } = {}) {
  const services = typeof window === 'undefined' ? null : window.SDT;
  const game = services?.game;
  const base = services?.Base, generation = base?._selectionGeneration;
  const sameRun = game ? captureBattleContext(game) : () => false;
  return { back, current:() => sameRun() && window.SDT?.Base === base && base?._selectionGeneration === generation,
    source:captureOverlayPage(services?.UI), returnAction:null, presentation:null, capturePresentation:presentation };
}

export function setBagReturnHook(fn, options) {
  hook = typeof fn === 'function' ? createOwner(fn, options) : null;
}

// Claim while the source is still mounted. A hook from another page or run may
// never pull that old page back over a newly opened backpack.
export function claimBagReturnHook(back = null) {
  const owner = typeof back === 'function' ? createOwner(back) : hook;
  if (!owner) return null;
  if (!owner.current() || !owner.source.current()) {
    if (hook === owner) hook = null;
    return null;
  }
  // Some source renderers already restore their scoped snapshot after initial focus.
  if (owner.capturePresentation) owner.presentation = captureOverlayReturnState(owner.source.overlay);
  return owner;
}

export function returnToBagSource(owner, { isCurrent,
  onSuccess = (_value, _current) => { void _value; void _current; },
  onPage = (_current, _resume) => { void _current; void _resume; } }) {
  if (owner.returnAction) return Promise.resolve(owner.returnAction());
  if (!owner.current() || !isCurrent()) return Promise.resolve(false);
  const UI = window.SDT.UI;
  const action = createOverlayReturn({ UI, isCurrent:owner.current, reusePending:true,
    back:commit => Promise.resolve().then(async () => {
      if (!owner.current() || !isCurrent()) return false;
      return owner.back(render => owner.current() && isCurrent() ? commit(render) : false);
    }),
    onPage,
    onSuccess:(value, targetCurrent) => {
      if (owner.returnAction === action) owner.returnAction = null;
      if (hook === owner) hook = null;
      onSuccess(value, targetCurrent);
    },
    restore:targetCurrent => restoreOverlayReturnState(UI.el.overlay, owner.presentation, { isCurrent:targetCurrent }),
  });
  owner.returnAction = action;
  return Promise.resolve(action());
}
