import { inputSettingsHTML, bindInputSettings } from './settings-input.js';
import { beginRuntimeStage } from '../core/runtime-trace-stages.local.js';
import { performanceSettingsHTML, bindPerformanceSettings } from './performance-settings.js';
import { cancelPendingPageEntries } from './page-entry-cancellation.js';
import { captureBattleContext } from '../battle/battle-loader.js';
import { storeGet, storeSet } from '../core/storage.js';
import { HOME_OPENING_PREFERENCE } from './home-opening.js';
import { bindSettingsAudio } from './settings-audio.js';
import { captureSettingsNavigation, initSettingsNavigation, settingsLayoutHTML } from './settings-navigation.js';
import { captureOverlayReturnState, createOverlayReturn, restoreOverlayReturnState } from './overlay-return-state.js';
import { linkedBackHTML } from './home-linked-interactions.js';
import { captureOverlayPage } from './overlay-page.js';
import { bindLanguageSettings, languageSettingsHTML, uiText } from './game-language.js';

function settingsToggleHTML(label, id, checked, description = '') {
  return `<div class="settings-toggle"><label class="chk"><span class="settings-row-copy">${label}</span><input type="checkbox" role="switch" id="${id}" ${checked ? 'checked' : ''}${description ? ` aria-describedby="${id}Help"` : ''}></label>${description ? `<p class="hint settings-toggle-help" id="${id}Help">${description}</p>` : ''}</div>`;
}
function settingsVolumeHTML(label, id, readVolume) {
  return `<label class="chk vol"><span>${uiText('音量', 'Volume')}</span><input type="range" id="${id}" aria-label="${label}" min="0" max="100" value="${Math.round(readVolume() * 100)}"><b id="${id}Val">${Math.round(readVolume() * 100)}%</b></label>`;
}

/** Settings bind immediate preferences and delegate destructive actions to confirmation. */
export function createMenuSettingsPage({
  UI, game, runtime, clearAllSlots, getActiveSlot, openSuggestionInbox, openDataPageUi, document,
  battleRestartHTML, bindBattleRestart, readCards, readSound, readMotion, readNotes, readBattle = () => null
}) {
  // ---------- 设置（标题界面调用） ----------
  function openSettings(options = {}, navigationState = null, sourceState = game.state) {
    cancelPendingPageEntries('menu');
    const prev = sourceState;
    game.state = 'modal';
    const battleRestart = battleRestartHTML();
    const groups = {
      input: inputSettingsHTML(),
      battle: `<section class="settings-group settings-battle">
        <h4 class="set-h">${uiText('战斗', 'Combat')}</h4>
        ${settingsToggleHTML(uiText('长按确认结束回合', 'Hold to end turn'), 'setEndTurnHold', storeGet('sdt-end-turn-hold') === '1', uiText('按住「结束回合」按钮约 0.65 秒。按钮获得焦点时，也可按住 Enter 或空格。', 'Hold End Turn for about 0.65 seconds. With the button focused, hold Enter or Space.'))}
        ${battleRestart}
        </section>`,
      general: `<section class="settings-group settings-general">
        ${languageSettingsHTML()}
        <div class="settings-field">
        <h4 class="set-h">${uiText('地图与提示', 'Map & Prompts')}</h4>
        ${settingsToggleHTML(uiText('显示地图节点编号', 'Show map node numbers'), 'setIndex', game.toggles.index)}
        ${settingsToggleHTML(uiText('显示底部操作提示', 'Show control hints'), 'setHint', storeGet('sdt-hintbar') !== '0')}
        ${settingsToggleHTML(uiText('显示环层横幅', 'Show region banners'), 'setBanner', storeGet('sdt-banner') !== '0')}
        </div>
        <div class="settings-field">
        <h4 class="set-h">${uiText('阅读', 'Reading')}</h4>
        ${settingsToggleHTML(uiText('大字阅读', 'Larger text'), 'setReadingLarge', storeGet('sdt-reading-large') === '1', uiText('放大卡牌详情、词条提示、日志和确认弹窗中的说明文字。', 'Enlarge text in card details, tooltips, logs and confirmation dialogs.'))}
        </div>
        </section>`,
      display: `<section class="settings-group settings-display">
        <div class="settings-field">
        <h4 class="set-h">${uiText('画布渲染', 'Rendering')}</h4>
        ${performanceSettingsHTML()}
        </div>
        <div class="settings-field">
        <h4 class="set-h">${uiText('动效反馈', 'Motion')}</h4>
        ${settingsToggleHTML(uiText('播放开场动画', 'Play opening cinematic'), 'setHomeOpening', storeGet(HOME_OPENING_PREFERENCE) !== '0', uiText('关闭后，下次启动直接进入主菜单。', 'Turn off to go straight to the main menu next time.'))}
        ${settingsToggleHTML(uiText('屏幕震动', 'Screen shake'), 'setShake', !(storeGet('sdt-reduce-shake') === '1'))}
        ${settingsToggleHTML(uiText('减少动态效果', 'Reduce motion'), 'setReduceMotion', storeGet('sdt-reduce-motion') === '1', uiText('简化页面切换和部分游戏动画。', 'Simplify page transitions and some game animations.'))}
        </div>
        </section>`,
      audio: `<section class="settings-group settings-audio">
        <div class="settings-audio-master">
          ${settingsToggleHTML(uiText('全局静音', 'Mute all audio'), 'setMasterMute', !!readSound().muted, uiText('保留背景音乐和音效的开关与音量。', 'Keep your music and sound effects settings.'))}
        </div>
        <div class="settings-field">
        ${settingsToggleHTML(uiText('背景音乐', 'Music'), 'setMusic', !(readSound().musicMuted))}
        ${settingsVolumeHTML(uiText('背景音乐音量', 'Music volume'), 'setMusicVol', () => readSound().musicVolume)}
        <div class="settings-music-recovery">
          <p class="hint" id="setMusicStatus" role="status" aria-live="polite"></p>
          <button class="mini-btn" type="button" id="setMusicRetry" hidden>${uiText('重试加载音乐', 'Retry music')}</button>
        </div>
        </div>
        <div class="settings-field">
        ${settingsToggleHTML(uiText('音效', 'Sound effects'), 'setSfx', !(readSound().sfxMuted))}
        ${settingsVolumeHTML(uiText('音效音量', 'Sound effects volume'), 'setSfxVol', () => readSound().sfxVolume)}
        <div class="settings-sfx-recovery"><p class="hint" id="setSfxStatus" role="status" aria-live="polite"></p><button class="mini-btn" type="button" id="setSfxRetry" hidden>${uiText('重试加载音效', 'Retry sound effects')}</button></div>
        </div>
        </section>`,
      credits: `<section class="settings-group settings-credits">
        <h4 class="set-h">${uiText('素材致谢', 'Asset Credits')}</h4>
        <p class="hint"><strong>${uiText('图标', 'Icons')}</strong><span>${uiText('game-icons.net · Lorc、Delapouite、Carl Olsen、Caro Asercion', 'game-icons.net · Lorc, Delapouite, Carl Olsen, Caro Asercion')}<br><span class="license">CC-BY 3.0</span></span></p>
        <p class="hint"><strong>${uiText('战斗音效', 'Combat sound effects')}</strong><span>${uiText('rubberduck、Tinysized、Kenney 等创作者', 'rubberduck, Tinysized, Kenney and others')}<br><span class="license">CC0</span></span></p>
        </section>`,
      developer: `<section class="settings-group settings-developer">
        <h4 class="set-h">${uiText('调试工具', 'Debug Tools')}</h4>
        ${settingsToggleHTML(uiText('开发者模式', 'Developer mode'), 'setDev', game.devMode, uiText('显示实时帧率并开放测试工具。', 'Show live frame rate and enable testing tools.'))}
        </section>`,
      records: `<section class="settings-group settings-records">
        <div class="btn-row"><button class="mini-btn" data-act="openInbox">${uiText('打开历史留言信箱', 'Open archived feedback')}</button></div>
        <div class="btn-row"><button class="mini-btn" data-act="openDataPageUi">${uiText('查看对局数据', 'View run data')}</button></div>
        </section>`,
      danger: `<section class="settings-group settings-danger">
        <div class="btn-row">
          <button class="mini-btn danger" data-act="wipeNotes">${uiText('清空格子备注', 'Clear tile notes')}</button>
          <button class="mini-btn danger" data-act="wipeCards">${uiText('清空自定义卡牌库', 'Clear custom cards')}</button>
        </div>
        <div class="btn-row danger-row">
          <button class="mini-btn danger danger-max" data-act="wipeSave">${uiText('删除全部 5 个档位的存档', 'Delete all five saves')}</button>
        </div>
        <p class="hint">${uiText('清除后无法恢复。删除存档会移除所有档位的基地与对局进度。', 'This action is permanent. Deleting saves removes base and run progress from all five slots.')}</p>
        </section>`,
    };
    const settingsHTML = `
      <div class="pg settings-page settings-tabbed ui-scale-system" data-settings-category="general">
        <!-- 2026-09-07 留言：右上叉号去掉。2026-09-25 老板：返回键统一 = 主页左上退出键
             （ak-sq ak-exit）同款同位，底部大返回钮取消，Esc 仍可关 -->
        ${linkedBackHTML('closeSettings', uiText('返回', 'Back'), 'ak-back-tl')}
        <header class="pg-head"><h2>${uiText('设置', 'Settings')}</h2><span class="pg-spacer"></span></header>
        ${settingsLayoutHTML(groups)}
      </div><!-- /.pg -->`;
    const finishOverlay = beginRuntimeStage('settings-overlay-sync');
    try { UI.showOverlay('', settingsHTML, 'page'); } finally { finishOverlay(); }
    const finishNavigation = beginRuntimeStage('settings-navigation-sync');
    const settingsRoot = /** @type {import("./ui.dom.types.js").UIElement} */ (UI.el.ovBody.querySelector('.settings-page'));
    const settingsPage = captureOverlayPage(UI);
    const battleContextCurrent = captureBattleContext(game, getActiveSlot);
    const base = window.SDT?.Base, generation = base?._selectionGeneration;
    const contextCurrent = () => battleContextCurrent() && window.SDT?.Base === base && base?._selectionGeneration === generation
      && (typeof options.isCurrent !== 'function' || options.isCurrent());
    const overlayOpen = () => !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing');
    const settingsCurrent = () => contextCurrent() && overlayOpen() && settingsPage.matches()
      && settingsRoot.isConnected && settingsRoot === UI.el.ovBody.querySelector('.settings-page');
    if (settingsCurrent() && typeof options.onPage === 'function') options.onPage(settingsCurrent);
    try { initSettingsNavigation(settingsRoot, navigationState); } finally { finishNavigation(); }
    bindLanguageSettings(settingsRoot, () => {
      if (!settingsCurrent()) return;
      const navigation = captureSettingsNavigation(settingsRoot);
      const nextRoot = openSettings(options, navigation, prev);
      const languageSelect = nextRoot.querySelector('#setGameLanguage');
      if (languageSelect instanceof HTMLSelectElement) languageSelect.focus({ preventScroll: true });
    });
    bindPerformanceSettings(UI.el.ovBody);
    bindBattleRestart({ isCurrentContext: contextCurrent,
      page: /** @type {import("./ui.dom.types.js").UIElement} */ (UI.el.ovBody.querySelector('.settings-page')) });
    const sync = () => {
      if (UI.el.tglIndex) UI.el.tglIndex.checked = game.toggles.index;
      runtime.syncDevVisibility();
    };
    UI.act('wipeNotes', () => UI.confirmAction({ title:uiText('清空全部格子备注？', 'Clear all tile notes?'), message:uiText('将删除所有格子备注，清空后无法恢复。', 'All tile notes will be permanently deleted.'), confirmLabel:uiText('清空格子备注', 'Clear tile notes'), onConfirm:() => {
      if (readNotes().clearAll() === false) { UI.log(uiText('备注清空失败，原内容已保留', 'Could not clear tile notes. Your notes were kept.'), 'warn'); return false; }
      runtime.rebuildNotes(); UI.log(uiText('已清空全部格子备注', 'All tile notes cleared.'), 'warn'); return true;
    } }));
    UI.act('wipeCards', () => UI.confirmAction({ title:uiText('清空自定义卡牌库？', 'Clear custom cards?'), message:uiText('清空后无法恢复。', 'Custom cards will be permanently deleted.'), confirmLabel:uiText('清空自定义卡牌库', 'Clear custom cards'), onConfirm:() => {
      const result = readCards().clearAll(); if (result === false) return false;
      UI.log(uiText('已清空自定义卡牌库', 'Custom cards cleared.'), 'warn'); return true;
    } }));
    UI.act('wipeSave', () => UI.confirmAction({ title:uiText('删除全部 5 个档位的存档？', 'Delete all five saves?'), message:uiText('将删除全部 5 个档位的基地与对局存档。删除后无法恢复，可先导出备份。', 'This permanently deletes base and run progress in all five slots. You can export backups first.'), confirmLabel:uiText('删除全部 5 个档位的存档', 'Delete all five saves'), onConfirm:async () => {
      const cleared = await clearAllSlots();
      if (cleared === false || cleared?.ok === false) {
        const failures = (cleared?.results || []).filter(result => !result.ok);
        const failedSlots = failures.map(result => result.slot).join(', ');
        const details = failures.map(result => `档位 ${result.slot} ${result.message}`).join('；');
        UI.log(uiText(
          `${details || '部分档位删除未完成'}，尚未清空全部存档`,
          failedSlots ? `Could not delete saves in slots ${failedSlots}.` : 'Could not delete all saves.',
        ), 'warn');
        return false;
      }
      UI.log(uiText('已删除全部 5 个档位的存档。', 'All five saves deleted.'), 'warn'); return true;
    } }));
    // 设置页入口固定为「返回设置」语义：UI 点击委托会把按钮 dataset 对象当作首参传入，
    // 直接挂函数引用时 fromTitle=!!dataset 恒为真，返回键误回标题页（09-30 深审 WORLD-004）
    const childSettingsOptions = { ...options };
    const openChild = open => {
      if (!settingsCurrent()) return false;
      const snapshot = captureOverlayReturnState(settingsRoot, document.activeElement, {
        readContext:() => captureSettingsNavigation(settingsRoot),
      });
      let childBack = () => false;
      // Only the child renderer can hand over a fresh page; a similar page never
      // inherits this settings snapshot merely by sharing its classes.
      const onRender = ({ root, revision, isCurrent }) => {
        const childPage = captureOverlayPage(UI);
        const childCurrent = () => contextCurrent() && overlayOpen() && childPage.matches() && UI._overlayRevision === revision
          && !!root?.isConnected && UI.el.ovBody.contains(root) && isCurrent();
        if (!childCurrent()) return false;
        let targetRoot = null;
        childBack = createOverlayReturn({
          UI, isCurrent:contextCurrent, onPage:options.onPage,
          back:commit => {
            if (!childCurrent()) return false;
            return commit(() => {
              targetRoot = openSettings(childSettingsOptions, snapshot.context, prev);
              return targetRoot;
            });
          },
          onFailure:() => {
            if (childCurrent()) UI.log(uiText('返回设置未完成，请重试。', 'Could not return to Settings. Try again.'), 'warn');
          },
          restore:targetCurrent => restoreOverlayReturnState(targetRoot, snapshot, {
            isCurrent:() => targetCurrent() && contextCurrent() && !!targetRoot?.isConnected,
          }),
        });
        if (typeof options.onPage === 'function') options.onPage(childCurrent);
        return true;
      };
      return open(() => childBack(), { onRender, isCurrent:contextCurrent });
    };
    UI.act('openInbox', () => openChild((back, navigation) => openSuggestionInbox(false, back, navigation)));
    UI.act('openDataPageUi', () => openChild((back, navigation) => openDataPageUi(true, back, navigation)));
    UI.act('closeSettings', createOverlayReturn({
      UI, isCurrent:contextCurrent, onPage:options.onPage,
      back:commit => {
        if (!settingsCurrent()) return false;
        if (typeof options.returnTo === 'function') return options.returnTo(render => {
          if (!settingsCurrent()) return false;
          return commit(render);
        });
        const battle = game.battleActive ? readBattle() : null;
        if (game.battleActive && typeof battle?.commands?.refreshView !== 'function') return false;
        return commit(() => {
          UI.hideOverlay(); game.state = prev === 'modal' && !game.battleActive ? 'idle' : prev;
          if (battle) battle.commands.refreshView();
          return true;
        });
      },
      onFailure:() => { if (settingsCurrent()) UI.log(uiText('返回未完成，请重试。', 'Could not go back. Try again.'), 'warn'); },
      restore:targetCurrent => {
        if (typeof options.restoreReturn === 'function') options.restoreReturn(targetCurrent);
      },
    }));
    bindInputSettings(UI.el.ovBody.querySelector('.settings-page'), UI.confirmAction);
    const onInput = (id, eventName, apply) => {
      const input = document.getElementById(id);
      input.addEventListener(eventName, event => {
        if (event.target instanceof HTMLInputElement) apply(event.target);
      });
      return input;
    };
    onInput('setReadingLarge', 'change', input => { storeSet('sdt-reading-large', input.checked ? '1' : '0'); document.body.classList.toggle('reading-large', input.checked); });
    onInput('setEndTurnHold', 'change', input => storeSet('sdt-end-turn-hold', input.checked ? '1' : '0'));
    // 勾选即时生效并同步侧边栏
    onInput('setIndex', 'change', input => { game.toggles.index = input.checked; sync(); });
    // 提示条 / 环层横幅开关（随 localStorage 持久化；写入走安全封装，配额满不抛异常）
    onInput('setHint', 'change', input => { storeSet('sdt-hintbar', input.checked ? '1' : '0');
      document.body.classList.toggle('no-hintbar', !input.checked);
    });
    onInput('setBanner', 'change', input => { storeSet('sdt-banner', input.checked ? '1' : '0');
      document.body.classList.toggle('no-banner', !input.checked);
    });
    onInput('setDev', 'change', input => { game.devMode = input.checked;
      storeSet('sdt-dev', input.checked ? '1' : '0');
      runtime.syncDevVisibility();
    });
    // 屏幕震动开关（无障碍；顿帧/音效/飘字不受影响，FX.shake 读取该键）
    onInput('setShake', 'change', input => { storeSet('sdt-reduce-shake', input.checked ? '0' : '1');
    });
    onInput('setHomeOpening', 'change', input => { storeSet(HOME_OPENING_PREFERENCE, input.checked ? '1' : '0'); });
    onInput('setReduceMotion', 'change', input => { storeSet('sdt-reduce-motion', input.checked ? '1' : '0');
      document.body.classList.toggle('reduce-motion', input.checked);
      if (readMotion()?.refreshReduceMotion) readMotion().refreshReduceMotion();   // 失效缓存（09-20 D-P3），下一次动画立即生效
    });
    bindSettingsAudio(/** @type {import("./ui.dom.types.js").UIElement} */ (UI.el.ovBody.querySelector('.settings-page')), UI.el.overlay, readSound());
    onInput('setMasterMute', 'change', input => readSound().setMuted(input.checked));
    // 音乐 / 音效独立开关（即时生效，随 localStorage 持久化）
    onInput('setMusic', 'change', input => {
      readSound().setMusicMuted(!input.checked);
      if (!input.checked) readSound().sfx('ding');
    });
    onInput('setSfx', 'change', input => {
      readSound().setSfxMuted(!input.checked);
      readSound().sfx('ding');
    });
    // Dragging updates volume immediately; release previews the sound effect.
    const bindVolume = (id, method) => onInput(id, 'input', input => {
      readSound()[method](+input.value / 100);
      document.getElementById(id + 'Val').textContent = input.value + '%';
    });
    bindVolume('setMusicVol', 'setMusicVolume');
    const sfxVolEl = bindVolume('setSfxVol', 'setSfxVolume');
    sfxVolEl.addEventListener('change', () => readSound().sfx('ding'));
    return settingsRoot;
  }
  return { openSettings };
}
