import { uiText } from './game-language.js';
import { bindSlotArchive } from './save-management.js';
import { recordRestoreStage, traceRestoreStep } from '../core/flight-recorder.local.js';
import { cancelPendingPageEntries } from './page-entry-cancellation.js';
import { captureBattleContext, invalidateBattleContext } from '../battle/battle-loader.js';
import { motionTiming } from './motion-presets.js';
import { beginResumePresentation } from './transition-handoff.js';
import { beginLingangMapPrelude } from './lingang-map-entry-prelude.js';
import { getLingangMapLayout } from '../core/lingang-map-data.js';
import { holdLingangMapFrame } from '../core/lingang-frame-hold.js';
import { linkedBackHTML } from './home-linked-interactions.js';
import { createSlotPickerView } from './menu-slot-view.js';
import { setRunGuideEnabled } from './beginner-practice-entry.js';
import { slotPrecipitationHTML, slotWeatherContactHTML, slotWeatherHTML } from './slot-emblems.js';

/** Save entry owns preflight, recovery, persistence checks and launch cancellation. */
export function createMenuSlotPicker({
  UI, game, runtime, SLOT_COUNT, esc, readSlot, readSlotSummary = readSlot, loadGame, clearSlot, getActiveSlot, setActiveSlot,
  preflightRunMap, RunStorage, saveArchive, previewRunBackup, restoreRunBackup, ensureBattleReady,
  recoverSlotIfPending, showTitle, hideTitle, document, readBase, readRenderer,
  readMeta, fmtPlayTime, prepareBaseHub
}) {
  const { slotInfoHTML, slotPlayTime } = createSlotPickerView({ readMeta, esc, fmtPlayTime });
  const archiveControls = (slot, hasManagement = false) => {
    if (!saveArchive && !hasManagement) return '';
    return `<details class="slot-archive">
      <summary>${hasManagement ? uiText('管理存档', 'Manage Saves') : uiText('备份与恢复', 'Back Up & Restore')}</summary>
      ${saveArchive ? `<div class="slot-archive-actions">
        <button class="mini-btn" data-act="exportSlotArchive" data-slot="${slot}">${uiText('导出整档', 'Export Save')}</button>
        <button class="mini-btn" data-act="importSlotArchive" data-slot="${slot}">${uiText('导入整档', 'Import Save')}</button>
        <button class="mini-btn" data-act="recoverSlotImport" data-slot="${slot}">${uiText('恢复中断导入', 'Recover Interrupted Import')}</button>
      </div>` : ''}
      ${hasManagement ? `<div class="slot-card-ops">
        <button class="mini-btn" data-act="overwriteSlot" data-slot="${slot}">${uiText('覆盖重开', 'Overwrite and Start Over')}</button>
        <button class="mini-btn danger" data-act="delSlot" data-slot="${slot}">${uiText('删除', 'Delete')}</button>
      </div>` : ''}
    </details>`;
  };
  // Decorative children already have no accessible name. The activity controller uses
  // aria-hidden to pause loops, so the sky's visibility follows its actual hidden state.
  const skyHTML = (slot, selected) => `<div class="slot-sky" data-sky-slot="${slot}" role="presentation"${slot === selected ? '' : ' hidden'}>
    ${slotWeatherHTML(slot, 'slot-weather-hero')}
    <span class="slot-cloud slot-cloud-loft"></span>
    <span class="slot-cloud slot-cloud-far"></span><span class="slot-cloud slot-cloud-near"></span>
    ${slot === 1 || slot === 2 || slot === 5 ? '<span class="slot-bird-flock"><i></i><i></i><i></i></span>' : ''}
    <span class="slot-sky-effect">${slotPrecipitationHTML(slot)}</span>
  </div>`;
  let selectedSlot;
  function openSlotPicker() {
    cancelPendingPageEntries('menu');
    game.state = 'modal';
    const cards = [];
    const index = [];
    const slotErrors = [];
    // Read and normalize each save once per visit. Recent-slot selection and
    // card presentation share this snapshot; the next visit reads fresh data.
    const summaries = new Map();
    let latest = null;
    for (let i = 1; i <= SLOT_COUNT; i++) {
      let run = null, baseData = null, error = null;
      try { run = readSlotSummary(i); } catch (e) { error = e; }
      try { baseData = readBase().peek(i); } catch (e) { error ||= e; }
      summaries.set(i, { run, baseData, error });
      if (run || baseData) {
        const ts = +run?.savedAt || 0;
        if (!latest || ts > latest.ts) latest = { slot:i, ts };
      }
    }
    const selected = selectedSlot ?? latest?.slot ?? 1;
    const indexButton = (slot, label, playTime) => `<button type="button" class="slot-index-key"
      data-act="pickSlot" data-slot="${slot}" aria-pressed="${slot === selected}" aria-controls="slotPanel${slot}">
      <span class="slot-index-face">
        <span class="slot-window-glass">${slotWeatherHTML(slot)}</span>
        <span class="slot-index-number" aria-label="${uiText(`档位 ${slot}`, `Slot ${slot}`)}">0${slot}</span>
        <span class="slot-index-status">${label}${playTime ? `<span class="slot-index-play-time" title="${uiText('游玩时间', 'Play Time')}">${esc(playTime)}</span>` : ''}</span>
      </span>
    </button>`;
    for (let i = 1; i <= SLOT_COUNT; i++) {
      // F1 兜底（2026-09-24）：单档渲染异常只降级该档卡片并给出可见错误，
      // 不再让整个选档页卡死在 game.state='modal'；catch 内不写任何档，原档保留
      try {
        const { run, baseData, error } = summaries.get(i);
        if (error) throw error;
        const issue = readBase().issue(i) || RunStorage.issue(i);
        const exists = !!run || !!baseData || readBase().hasSlot?.(i) || RunStorage.has(i) || !!issue;
        const recent = !!run?.savedAt && latest?.slot === i && latest.ts > 0;
        const state = issue ? 'error' : run ? 'run' : baseData ? 'base' : 'empty';
        const status = issue ? (issue === 'tooNew' ? uiText('版本较新 · 原档已保留', 'Newer version · Save kept') : uiText('档案异常 · 原档已保留', 'Unreadable · Save kept')) : recent ? uiText('最近游玩', 'Recently Played') : run ? uiText('对局进行中', 'Run in Progress') : baseData ? uiText('基地档案', 'Base Save') : uiText('空档位', 'Empty Slot');
        const cta = issue ? uiText('查看恢复选项', 'Recovery Options') : !exists ? uiText('开新档', 'New Game')
          : run ? uiText('继续对局', 'Resume Run') : uiText('进入存档', 'Open Save');
        const detail = issue ? uiText('可查看恢复选项。', 'Recovery options are available.') : run || baseData ? slotInfoHTML(baseData, run) : '';
        const playTime = !issue && (run || baseData) ? slotPlayTime(baseData, run) : '';
        index.push(indexButton(i, issue ? uiText('异常', 'Unreadable') : run ? uiText('对局', 'Run') : baseData ? uiText('基地', 'Base') : uiText('空档', 'Empty'), playTime));
        cards.push(`<article class="slot-card slot-art-${i} slot-state-${state}${exists ? ' filled' : ''}${recent ? ' slot-recent' : ''}" id="slotPanel${i}" aria-labelledby="slotName${i}"${i === selected ? '' : ' hidden'}>
        <header class="slot-file-index">
          <h2 class="slot-card-name" id="slotName${i}">${uiText('档位', 'Slot')} <span>0${i}</span></h2>
        </header>
        <div class="slot-file-detail">
          <span class="slot-card-status">${status}</span>
          ${detail ? `<div class="slot-card-desc">${detail}</div>` : ''}
        </div>
        <div class="slot-file-actions">
          <button class="slot-card-cta" data-act="${issue ? 'slotRecovery' : exists ? 'enterSlot' : 'newSlot'}" data-slot="${i}" aria-label="${exists ? uiText(`进入档位 0${i}`, `Open slot 0${i}`) : uiText(`在档位 0${i} 开始新游戏`, `Start a new game in slot 0${i}`)}">${cta}</button>
          ${archiveControls(i, exists)}
        </div>
       </article>`);
      } catch (e) {
        // 异常档渲染为不可进入的降级卡片（不给破坏性入口），页面继续展示其余档位
        console.warn(`[menu] 档位 ${i} 存档渲染异常，原档已保留未写回：`, e);
        slotErrors.push(i);
        index.push(indexButton(i, uiText('异常', 'Unreadable')));
        cards.push(`<article class="slot-card slot-art-${i} slot-state-error" id="slotPanel${i}" aria-labelledby="slotName${i}"${i === selected ? '' : ' hidden'}>
        <header class="slot-file-index">
          <h2 class="slot-card-name" id="slotName${i}">${uiText('档位', 'Slot')} <span>0${i}</span></h2>
        </header>
        <div class="slot-file-detail">
          <span class="slot-card-status">${uiText('档案数据异常', 'Unreadable Save')}</span>
          <div class="slot-card-desc">${uiText('读取失败，原档已保留。请重试。', 'Could not read this save. The original was kept. Try again.')}</div>
        </div>
        <div class="slot-file-actions">${archiveControls(i)}</div>
       </article>`);
      }
    }
    UI.showOverlay('', `
      <div class="pg slot-page">
        ${Array.from({ length: SLOT_COUNT }, (_, index) => skyHTML(index + 1, selected)).join('')}
        <!-- 选档、基地、地图退出键统一沿 archive-back.css。 -->
        ${linkedBackHTML('slotBack', uiText('返回主菜单', 'Back to Main Menu'), '', 'button', { cancel:true })}
        <header class="slot-page-head">
          <h1 aria-label="${uiText('档位选择', 'Save Slots')}"><span class="slot-page-mark" aria-hidden="true"></span></h1>
        </header>
        <p id="slotRestoreError" class="slot-restore-error" role="alert" aria-live="assertive" hidden></p>
        <nav class="slot-index-track" aria-label="${uiText('选择档位', 'Choose a Save Slot')}">${index.join('')}</nav>
        <div class="slot-deck">
          ${cards.map((card, index) => {
            const slot = index + 1;
            return `<div class="slot-folio"${slot === selected ? '' : ' hidden'}>${card}${slotWeatherContactHTML(slot)}</div>`;
          }).join('')}
        </div>
      </div>`, 'page', { initialFocus: '[data-act="slotBack"]' });
    let pickerActive = true;
    const pickerCurrent = page => pickerActive && !!page && page.isConnected && /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('.slot-page')) === page
      && !UI.el?.overlay?.hidden && !UI.el?.overlay?.classList.contains('closing');
    UI.act('pickSlot', data => {
      const picker = document.querySelector('.slot-page');
      if (!pickerCurrent(picker)) return;
      const slot = Number(data.slot);
      if (!Number.isInteger(slot) || slot < 1 || slot > SLOT_COUNT) return;
      const previousSlot = selectedSlot ?? selected;
      if (slot === previousSlot) return;
      selectedSlot = slot;
      picker.setAttribute('data-slot-switched', '');
      for (const sky of picker.querySelectorAll('.slot-sky')) {
        const skySlot = Number(sky.getAttribute('data-sky-slot'));
        sky.toggleAttribute('data-sky-cut', skySlot !== slot && skySlot !== previousSlot);
        sky.toggleAttribute('hidden', skySlot !== slot);
      }
      for (const panel of picker.querySelectorAll('.slot-card')) {
        const hidden = panel.id !== `slotPanel${slot}`;
        panel.toggleAttribute('hidden', hidden);
        panel.parentElement?.toggleAttribute('hidden', hidden);
      }
      for (const button of picker.querySelectorAll('.slot-index-key')) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-slot') === String(slot)));
      }
    });
    // Paint the picker first; preparation shares the facade's retryable import
    // with a real click and never selects a slot or opens the destination.
    if (prepareBaseHub) {
      const picker = document.querySelector('.slot-page');
      const prepare = () => {
        if (!pickerCurrent(picker) || document.hidden) return;
        Promise.resolve().then(prepareBaseHub).catch(() => {});
      };
      const win = document.defaultView;
      const schedulePrepare = () => {
        if (win?.requestIdleCallback) win.requestIdleCallback(prepare, { timeout: 1200 });
        else win?.setTimeout(prepare, 80);
      };
      const cover = document.querySelector('.page-loading');
      if (cover?.parentElement && win?.MutationObserver) {
        // Module evaluation can fill an entire frame. Wait until the cover
        // has completed its reveal before allowing background preparation.
        const observer = new win.MutationObserver(() => {
          if (cover.isConnected) return;
          observer.disconnect();
          if (pickerCurrent(picker)) schedulePrepare();
        });
        observer.observe(cover.parentElement, { childList:true });
      } else schedulePrepare();
    }
    // F1 兜底（2026-09-24）：有档位渲染异常时在页面上给出可见提示（不阻塞其余档位）
    if (slotErrors.length) {
      const msg = uiText(`档位 ${slotErrors.map(i => '0' + i).join('、')} 存档数据异常，已保留原档未写回`, `Could not read slots ${slotErrors.map(i => '0' + i).join(', ')}. Original saves were kept.`);
      console.warn('[menu] ' + msg);
      const errEl = document.getElementById('slotRestoreError');
      if (errEl) { errEl.hidden = false; errEl.textContent = msg; }
    }
    // 进入档位：加载该档基地并执行后续（续打 / 进基地）
    const launch = async (slot, fn, keepPicker = false) => {
      invalidateBattleContext(game);
      // 基地直接承接选档画面，由视觉层保留退场副本；续局仍沿既有关闭流程。
      if (!keepPicker) UI.hideOverlay();
      hideTitle();
      UI.clearLog();
      setActiveSlot(slot);
      readBase().use(slot);
      const pickerPage = keepPicker ? /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('.slot-page')) : null;
      const current = () => getActiveSlot() === slot && readBase().slot === slot && (!pickerPage || pickerCurrent(pickerPage));
      // 能力卡术语迁移（原「英雄卡」类型，2026-09-08 定版）：仓库/口袋副本同步更名
      // 2026-09-29 收敛：直改 Base.data 后保存的迁移块移入 Base.applyStoredCardRenames
      let migrated, flushed;
      try {
        migrated = await readBase().applyStoredCardRenames();
        if (!current()) return false;
        flushed = await readBase().flushWrites?.();
      } catch { if (current()) return returnToPicker(uiText('基地迁移未保存，原档已保留；请重试进入该档位', 'Could not save the base migration. The original was kept. Reopen this slot to retry.')); return false; }
      if (!current()) return false;
      if (migrated?.persisted === false || flushed?.ok === false) return returnToPicker(uiText('基地迁移未保存，原档已保留；请重试进入该档位', 'Could not save the base migration. The original was kept. Reopen this slot to retry.'));
      const bi = readBase().issue(slot);
      if (bi) return returnToPicker(uiText('基地档案无法读取，原档已保留，请先导出或恢复有效备档。', 'Could not read the base save. The original was kept. Export it or restore a valid backup.'));
      const result = await fn();
      if (result === false) return false;
      UI.log(uiText(`[[icon:archive]] 已进入 <b>档位 ${slot}</b>（基地与进度独立保存到该档位）`, `[[icon:archive]] Opened <b>slot ${slot}</b>. Base and run progress are saved to this slot.`), 'sys');
      return result;
    };
    let enteringSlot = false;
    const restoreError = message => {
      UI.log(`[[icon:cross]] ${message}`, 'warn');
      const visible = document.getElementById('slotRestoreError');
      if (visible) { visible.hidden = false; visible.textContent = message; visible.tabIndex = -1; visible.focus(); }
    };
    const returnToPicker = message => {
      showTitle();
      openSlotPicker();
      restoreError(message);
      return false;
    };
    const resetAndLaunch = async (slot, overwrite = false) => {
      if (enteringSlot) return false;
      enteringSlot = true;
      const picker = /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('.slot-page'));
      let currentContext;
      try {
        // 初始化先确认落盘；等待页面期间连点不能再次重置档案。
        readBase().use(slot);
        const initialized = await readBase().reset(slot, {overwrite});
        if (!pickerCurrent(picker) || readBase().slot !== slot) return false;
        if (initialized === false) {
          restoreError(document.defaultView?.navigator?.locks?.request
            ? uiText('档位初始化未保存，请检查存储空间或档位变化后重试；尚未进入基地', 'Could not initialize the save. Check storage or slot changes and retry.')
            : uiText('当前地址或浏览器不支持存档锁。请使用受支持的 HTTPS 或 localhost 地址重试。', 'This browser or address cannot lock saves. Retry using a supported HTTPS or localhost address.'));
          return false;
        }
        setRunGuideEnabled(slot, true, document);
        return await launch(slot, async () => {
          currentContext = captureBattleContext(game, getActiveSlot);
          const opened = await runtime.openBaseHub('deploy');
          if (opened === false && currentContext() && picker?.isConnected) {
            return returnToPicker(uiText('基地尚未打开，可重新进入；档案已保留', 'Could not open the base. The save was kept. Try entering again.'));
          }
          return opened;
        }, true);
      } catch {
        if (currentContext?.() && picker?.isConnected) return returnToPicker(uiText('进入基地失败，请重试；档案已保留', 'Could not enter the base. The save was kept. Try again.'));
        return false;
      } finally { enteringSlot = false; }
    };
    if (saveArchive) bindSlotArchive({ UI, saveArchive, previewRunBackup, restoreRunBackup, refresh:openSlotPicker, onError:restoreError });
    UI.act('newSlot', (d) => { const slot=+d.slot; if (readBase().hasSlot?.(slot) || RunStorage.has(slot) || readBase().issue(slot) || RunStorage.issue(slot)) return restoreError(uiText('该档位已有档案，请重新进入或使用明确的覆盖重开。', 'This slot already has a save. Reopen it or choose Overwrite and Start Over.')); return resetAndLaunch(slot); });
    UI.act('enterSlot', async (d) => {
      if (enteringSlot) return false;
      if (readBase().issue(+d.slot)) return UI._acts.slotRecovery?.(d);
      enteringSlot = true;
      try {
        const slot = +d.slot;
        const pickerPage = /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('.slot-page'));
        const pickerContext = captureBattleContext(game, getActiveSlot);
        if (recoverSlotIfPending) {
          const picker = document.getElementById('slotRestoreError');
          try {
            const recovered = await recoverSlotIfPending(slot);
            if (!pickerContext() || !pickerCurrent(pickerPage)) return false;
            if (!recovered.ok) {
              restoreError(uiText(`${recovered.message || '存档恢复尚未完成'}；原档与恢复记录已保留，请重试进入该档位`, 'Could not restore the save. The original and recovery record were kept. Reopen this slot to retry.'));
              return false;
            }
          } catch {
            if (pickerContext() && (!picker || picker.isConnected)) restoreError(uiText('存档恢复失败；原档与恢复记录已保留，请重试进入该档位', 'Could not restore the save. The original and recovery record were kept. Reopen this slot to retry.'));
            return false;
          }
        }
        const hasSavedRun = RunStorage.has(slot);
        let needsBattle = true;
        let knownMapSave = false;
        let knownBattleSave = false;
        if (hasSavedRun) {
          const checked = preflightRunMap(slot);
          if (!checked.ok) {
            const message=uiText(`${checked.message || '路线存档无法安全恢复'}，原档已保留；请稍后用兼容版本重试，或显式覆盖档位`, 'Could not restore the expedition route. The original was kept. Try again with a compatible version or choose to overwrite this slot.');
            restoreError(message);
            return false;
          }
          // Unknown/legacy adapters remain conservative. A verified map-only
          // save does not need to parse and initialise the entire battle UI.
          if (checked.value?.run) {
            const saved = checked.value.run;
            needsBattle = !!saved.battle;
            knownBattleSave = needsBattle;
            knownMapSave = !!saved.myClass && !needsBattle && !saved.chestReward && !saved.nest && !saved.pendingExtraction;
          }
        }
        return await launch(slot, async () => {
          // launch 已切到目标档位；之后合法的 modal/idle 切换不更换归属。
          const currentContext = captureBattleContext(game, getActiveSlot);
          // 仅供 Agent 对本次 enterSlot 的合法换局做核验；不代表已持久化。
          const completed = () => ({ ok: true, commandContext: {
            slot: getActiveSlot(), runToken: game.discoveredPairs, nestToken: game.nestRunes,
            runActive: game.runActive, nestActive: game.nestActive,
          } });
          let transition, finishResumePresentation, mapPrelude, releaseMapFrame;
          try {
            // 上一局未结束直接回局内；有档但恢复失败则保留原档回标题。
            if (hasSavedRun) {
              if (knownMapSave) {
                mapPrelude = beginLingangMapPrelude({ isCurrent:() => getActiveSlot() === slot });
                if (mapPrelude && (!await mapPrelude.black || !currentContext())) return false;
              }
              finishResumePresentation = beginResumePresentation();
              // A resumed battle can invalidate the map while its stage is still
              // mounting. Keep the hidden map from competing for GPU startup.
              if (knownBattleSave) releaseMapFrame = holdLingangMapFrame(game);
              // 先播转场再读档，避免转场结束改写 Battle.restore 的 modal 状态。
              transition = runtime.showRunTransition({
                tone: 'door', asset: 'scene-door-bg',
                eyebrow: 'EXPEDITION RESUMED', title: uiText('继续对局', 'Resume Run'),
                detail: uiText('欢迎回到战场', 'Welcome back to the battlefield'),
                duration: motionTiming.sceneEnter,
                presentation: 'city-cut',
                scene: 'resume',
                holdVisual: true,
                resumeVisual: true,
              });
              if (import.meta.env.DEV) recordRestoreStage('transition-mounted');
              // 战斗快照需要战斗模块就绪，地图资源由目标楼层首帧准备负责。
              const resources = Promise.resolve().then(() => needsBattle
                ? (import.meta.env.DEV ? traceRestoreStep('battle-module', () => ensureBattleReady()) : ensureBattleReady())
                : true)
                .then(() => ({ ok: true }), error => ({ ok: false, error }));
              if (await transition === false || !transition.isCurrent() || !currentContext()) return false;
              // 存档可能包含战斗快照；必须先加载战斗域，loadGame 才能同步 restore。
              const warmed = await resources;
              if ('error' in warmed) throw warmed.error;
              if (!transition.isCurrent() || !currentContext()) return false;
              // A restored snapshot is the HUD baseline, not a gain/loss event.
              Object.assign(UI, { _lastHpKey:null, _lastCoins:null, _lastAtk:null, _lastValue:null });
              const loaded = loadGame(slot);
              if (loaded.ok === false) {
                RunStorage.issue(slot);
                return returnToPicker(uiText(`${loaded.message || '对局存档读取失败'}；原档已保留，请重试进入该档位`, 'Could not load the run. The original was kept. Reopen this slot to retry.'));
              }
              const resumedContext = captureBattleContext(game, getActiveSlot);
              const persisted = await loaded.pendingPersistence;
              if (!resumedContext()) return false;
              if (persisted?.ok === false) return returnToPicker(uiText(`${persisted.message || '基地迁移未保存'}；原档已保留，请重试进入该档位`, 'Could not save the base migration. The original was kept. Reopen this slot to retry.'));
              if (loaded.classChoiceEntry) {
                const sourceBody = document.getElementById('ovBody');
                const sourceRoot = sourceBody?.firstElementChild;
                const sourceHidden = UI.el.overlay.hidden;
                if (await loaded.classChoiceEntry === false) {
                  if (resumedContext() && document.getElementById('ovBody') === sourceBody &&
                    sourceBody?.firstElementChild === sourceRoot && UI.el.overlay.hidden === sourceHidden) return returnToPicker(uiText('人物选择尚未打开，可重试进入；对局进度已保留', 'Could not open character selection. Your progress was kept. Try again.'));
                  return false;
                }
                if (!resumedContext()) return false;
              }
              if (game.state === 'idle' && game.runActive && !game.nestActive && !game.battleActive) {
                releaseMapFrame?.();
                // 在遮层下以当前尺寸和镜头预绘目标地图，再揭幕。
                runtime.resize();
                const replayEntry = !!mapPrelude && !!getLingangMapLayout(game);
                const prepareMap = () => readRenderer()?.prepare?.(game, resumedContext,
                  replayEntry ? { resumeEntry:true, replayEntry:true } : { resumeEntry:true });
                if (import.meta.env.DEV) await traceRestoreStep('map-warm', prepareMap);
                else await prepareMap();
                if (!resumedContext()) return false;
                if (replayEntry && await mapPrelude.paper(game.layerIdx)) {
                  await transition.release?.({ immediate:true });
                  await mapPrelude.unveil();
                  if (!resumedContext()) return false;
                  return completed();
                }
              }
              mapPrelude?.dispose();
              await transition.release?.();
              return completed();
            }
            if (await runtime.openBaseHub('deploy') === false) {
              if (currentContext() && pickerPage?.isConnected) return returnToPicker(uiText('基地尚未打开，可重新进入；档案已保留', 'Could not open the base. The save was kept. Try entering again.'));
              return false;
            }
            return completed();
          } catch {
            if (!currentContext() || (transition && !transition.isCurrent()) || (!hasSavedRun && !pickerPage?.isConnected)) return false;
            return returnToPicker(uiText('进入档位失败，请刷新页面后重试；原档已保留', 'Could not enter this slot. The original was kept. Reload and try again.'));
          } finally {
            releaseMapFrame?.();
            mapPrelude?.dispose();
            // 异常或取消时也释放自有遮层；不会收掉恢复流程打开的新页面。
            await transition?.release?.({ immediate: true });
            if (finishResumePresentation?.()) UI.refresh(game);
          }
        }, true);
      } finally { enteringSlot = false; }
    });
    UI.act('overwriteSlot', async (d) => {
      if (enteringSlot) return;
      const pickerPage = /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('.slot-page'));
      if (!await UI.confirmAction({ title:uiText(`覆盖重开档位 ${d.slot}？`, `Overwrite slot ${d.slot} and start over?`), message:uiText('当前对局与基地将重新开始。异常原始档案会先保全。', 'This resets your run and base. Any unreadable original save will be preserved first.'), confirmLabel:uiText('覆盖并开始新档', 'Overwrite and Start New Game') })) return;
      if (enteringSlot || !pickerCurrent(pickerPage)) return false;
      enteringSlot = true;
      let cleared;
      try { cleared = await clearSlot(+d.slot, {preserveAbnormal:true}); }
      catch { cleared = { ok:false, message:uiText('删除未保存，请重试', 'The deletion could not be saved. Try again.') }; }
      finally { enteringSlot = false; }
      if (!pickerCurrent(pickerPage)) return false;
      if (cleared === false || cleared?.ok === false) {
        restoreError(uiText(`档位 ${d.slot} ${cleared?.message || '删除未完成，请重试'}；尚未重开`, `Could not overwrite slot ${d.slot}. No new game was started.`));
        return false;
      }
      return resetAndLaunch(+d.slot, true);
    });
    UI.act('delSlot', async (d) => {
      if (enteringSlot) return;
      const pickerPage = /** @type {import("./ui.dom.types.js").UIElement} */ (document.querySelector('.slot-page'));
      if (!await UI.confirmAction({ title:uiText(`删除档位 ${d.slot}？`, `Delete slot ${d.slot}?`), message:uiText('此档位的基地与对局将被删除，删除后无法恢复。', 'This permanently deletes the base and run in this slot.'), confirmLabel:uiText('删除此档位', 'Delete This Slot') })) return;
      if (enteringSlot || !pickerCurrent(pickerPage)) return false;
      enteringSlot = true;
      let cleared;
      try { cleared = await clearSlot(+d.slot); }
      catch { cleared = { ok:false, message:uiText('删除未保存，请重试', 'The deletion could not be saved. Try again.') }; }
      finally { enteringSlot = false; }
      if (!pickerCurrent(pickerPage)) return false;
      if (cleared === false || cleared?.ok === false) {
        restoreError(uiText(`档位 ${d.slot} ${cleared?.message || '删除未完成，请重试'}`, `Could not delete slot ${d.slot}. Try again.`));
        return false;
      }
      UI.log(uiText(`[[icon:trash]] 已删除【档位 ${d.slot}】的存档（含基地数据）`, `[[icon:trash]] Deleted slot ${d.slot}, including its base data.`), 'warn');
      openSlotPicker();   // 重绘档位列表
    });
    UI.act('slotBack', () => { pickerActive = false; UI.hideOverlay(); showTitle(); });
  }

  function startNewGame() {
    selectedSlot = undefined;
    openSlotPicker();
  }

  return { startNewGame };
}
