import { uiText } from './game-language.js';
import { appendLocalFeedback, completeLocalFeedback, downloadFeedbackRecord, downloadFeedbackRecords, readLocalFeedback, removeLocalFeedback } from './feedback.local.js';
import { captureBattleContext } from '../battle/battle-loader.js';
import { linkedBackHTML } from './home-linked-interactions.js';
import { bindDialogSurface } from './dialog-surface.js';
import { transitionRegion } from './region-transition.js';
import { waitPageVisual } from './page-visual-ready.js';
import { captureOverlayReturnState, restoreOverlayReturnState } from './overlay-return-state.js';
import { RIGHT_CLICK_FEEDBACK_ENABLED } from './feedback-policy.js';
import { captureOverlayPage } from './overlay-page.js';

const SUG_PAGE_SIZE = 20;

/** Feedback form and inbox own their source-page and asynchronous request guards. */
export function createMenuFeedbackPages({ UI, game, esc, getActiveSlot, openSettings, document, desktop, readSound, readIcons }) {
  // ---------- 首页留言：右键任意位置写给 Friday 的建议 ----------
  // 桌面版经 Electron IPC 写入仓库 output/suggestions.json；浏览器版退回 localStorage。
  // 每条建议携带 page（所在页面/弹层）、target（右键命中的 UI 位置）与 at（屏幕百分比坐标）。
  async function saveSuggestion(fields, target, at, page) {
    const entry = { ts: new Date().toISOString(), version: document.getElementById('gameVersion')?.textContent?.trim() || '未知',
      page: page || null, target: target || null, at: at || null, ...fields };
    if (desktop()?.appendSuggestion) {
      try {
        const result = await desktop().appendSuggestion(entry);
        return result === true || typeof result === 'object' && result?.ok === true;
      } catch { return false; }
    }
    return appendLocalFeedback(entry).ok;
  }

  function openSuggestionBox(target, at, page) {
    if (!RIGHT_CLICK_FEEDBACK_ENABLED) return false;
    const layer = /** @type {import("./ui.dom.types.js").UIElement} */ (document.getElementById('sugLayer'));
    if (!layer || !layer.hidden) return;   // 已打开则忽略
    const sourceFocus = document.activeElement;
    const originalParent = layer.parentNode, originalNext = layer.nextSibling;
    // A regular layer must live inside an open native dialog to appear above its top layer.
    const nativeDialog = [...document.querySelectorAll('dialog[open]')].at(-1);
    const portalHost = nativeDialog || document.body;
    if (layer.parentNode !== portalHost) portalHost.append(layer);
    const prevState = game.state;
    const sourcePage = captureOverlayPage(UI), { overlay:sourceOverlay, body:sourceBody } = sourcePage;
    const sourceContext = captureBattleContext(game, getActiveSlot);
    const sourceCurrent = () => sourceContext() && game.state === 'modal' &&
      sourceOverlay?.isConnected && sourceBody?.isConnected &&
      sourcePage.matches() && sourceOverlay.hidden === sourcePage.hidden;
    game.state = 'modal';                  // 暂停对局输入，返回时恢复
    document.getElementById('sugHead').innerHTML = readIcons().rich(uiText('[[icon:book]] 记录试玩反馈', '[[icon:book]] Report Playtest Feedback'));
    document.getElementById('sugWhere').innerHTML = target
      ? uiText(`针对位置：<b>${esc(target.name)}</b>${at ? `（屏幕 ${at.x}%, ${at.y}%）` : ''}`, `Location: <b>${esc(target.name)}</b>${at ? ` (screen ${at.x}%, ${at.y}%)` : ''}`)
      : '';
    const ta = /** @type {HTMLTextAreaElement} */ (document.getElementById('sugText'));
    const fields = ['sugText', 'sugSteps', 'sugExpected', 'sugActual'].map(id => /** @type {HTMLTextAreaElement} */ (document.getElementById(id)));
    fields.forEach(el => { el.value = ''; });
    layer.inert = false;
    UI.showScreen(layer);
    const token = Symbol('suggestion'); layer._openToken = token;
    const saveBtn = /** @type {HTMLButtonElement} */ (document.getElementById('sugSaveBtn')); saveBtn.disabled = false;
    saveBtn.removeAttribute('aria-busy');
    let releaseDialog = /** @type {ReturnType<typeof bindDialogSurface>} */ (() => {});
    const close = () => {
      if (layer._openToken !== token) return;
      // 逻辑返回不等视觉淡出；较新页面或换局已经接管时只收起本留言层。
      const restore = sourceCurrent();
      layer._openToken = null;
      releaseDialog({ restoreFocus:restore });
      if (restore) game.state = prevState;
      layer.inert = true;
      UI.hideScreen(layer, () => {
        if (layer.parentNode === portalHost && originalParent?.isConnected) {
          originalParent.insertBefore(layer, originalNext?.parentNode === originalParent ? originalNext : null);
        }
      });
    };
    /** @type {HTMLButtonElement} */ (document.getElementById('sugCancelBtn')).onclick = close;
    let busy = false;
    saveBtn.onclick = async () => {
      if (busy || layer._openToken !== token) return;
      const text = ta.value.trim();
      if (!text) return;
      busy = true; saveBtn.disabled = true;
      saveBtn.setAttribute('aria-busy', 'true');
      const payload = { text, steps: fields[1].value.trim(), expected: fields[2].value.trim(), actual: fields[3].value.trim() };
      let ok;   // 不做冗余初始化：try 内必赋值，catch 置 false，两路都在读取前完成赋值
      try { ok = await saveSuggestion(payload, target, at, page); }
      catch { ok = false; }
      if (layer._openToken !== token) return;
      busy = false; saveBtn.disabled = false;
      saveBtn.removeAttribute('aria-busy');
      if (ok) {
        // 保存成功即自动退出留言界面、回原页面（close 的 token 守卫保证只退一次）；
        // 导出指引常驻表单下方静态提示，无需停留展示
        fields.forEach(el => { el.value = ''; });
        close();
        return;
      }
      document.getElementById('sugWhere').innerHTML = uiText('写入失败，输入已保留，请重试。', 'Could not save. Your input was kept. Try again.');
    };
    releaseDialog = bindDialogSurface(layer, { initialFocus:ta, returnFocus:sourceFocus, onBack:close });
  }

  // ---------- 留言库：设置页入口，查看历史留言与完成状态，未完成的可删除 ----------
  // 桌面版经 Electron IPC 读写 output/suggestions.json；浏览器版走 feedback.local.js 封装。
  // 浏览器留言可标记完成并保留原文；删除沿公共确认框。
  async function loadSuggestions() {
    if (desktop()?.readSuggestions) {
      try {
        const r = await desktop().readSuggestions();
        if (r?.ok && Array.isArray(r.list)) return r.list;
      } catch { /* 落回 localStorage */ }
    }
    const read = readLocalFeedback();
    return read.ok ? read.value : read;
  }

  async function removeSuggestion(ts) {
    if (desktop()?.deleteSuggestion) {
      try {
        const result = await desktop().deleteSuggestion(ts);
        return result === true || typeof result === 'object' && result?.ok === true;
      } catch { return false; }
    }
    return removeLocalFeedback(ts);   // 存储收口批 2026-09-25：原内联直读写移入封装层，行为逐点等价
  }

  const fmtSugTime = (iso) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  const setButtonLabel = (button, text) => {
    const label = button?.querySelector('.ui-control-label') || button;
    if (label) label.textContent = text;
  };

  let feedbackPage = 0;
  let sugCache = null;   // 留言库打开期间的数据副本，删除后本地同步
  let pendingIndexes = [], completedIndexes = [];
  function setSuggestions(list) {
    sugCache = list;
    pendingIndexes = [];
    completedIndexes = [];
    if (!Array.isArray(list)) return;
    // Retain storage indices for export while showing the newest rows in each group first.
    for (let index = list.length - 1; index >= 0; index--) {
      if (!(index in list)) continue;
      const indexes = list[index]?.done ? completedIndexes : pendingIndexes;
      indexes.push(index);
    }
  }
  function sugRowHTML(e, done, index) {
    const page = e?.page?.name || (e?.target?.name ? String(e.target.name).split(' · ')[0] : uiText('未知位置', 'Unknown location'));
    const where = e?.target?.name || '';
    return `<div class="sugin-row${done ? ' done' : ''}" data-feedback-id="${esc(e?.ts || '')}">
      <div class="sugin-top">
        <span class="sugin-mark">${done ? '[[icon:check]]' : '[[icon:book]]'}</span>
        <span class="sugin-time">${fmtSugTime(e?.ts)}</span>
        <span class="sugin-page-name">${esc(page)}</span>
        <button class="mini-btn" data-act="sugExport" data-idx="${index}"><span class="ui-control-label">${uiText('导出此条', 'Export This Entry')}</span></button>
        ${done ? '' : `<button class="mini-btn danger sugin-del" data-act="sugDel" data-ts="${esc(e?.ts || '')}"><span class="ui-control-label">${uiText('删除', 'Delete')}</span></button>`}
      </div>
      <div class="sugin-text">${esc(e?.text || '')}</div>
      <div class="sugin-where">${uiText('版本：', 'Version: ')}${esc(e?.version || uiText('未知', 'Unknown'))}</div>
      ${e?.steps ? `<div class="sugin-detail"><b>${uiText('复现步骤', 'Steps to Reproduce')}</b>${esc(e.steps)}</div>` : ''}
      ${e?.expected ? `<div class="sugin-detail"><b>${uiText('期望结果', 'Expected Result')}</b>${esc(e.expected)}</div>` : ''}
      ${e?.actual ? `<div class="sugin-detail"><b>${uiText('实际结果', 'Actual Result')}</b>${esc(e.actual)}</div>` : ''}
      ${where ? `<div class="sugin-where">${esc(where)}</div>` : ''}
      ${done || desktop()?.readSuggestions ? '' : `<button class="mini-btn sugin-complete" data-act="sugDone" data-ts="${esc(e?.ts || '')}"><span class="ui-control-label">${uiText('标记完成', 'Mark Complete')}</span></button>`}
    </div>`;
  }

  function updateSugBox(box, html, canExport, { resetScroll = false, initial = false } = {}) {
    const page = box.closest('.sugin-page') || box;
    const surface = captureOverlayPage(UI);
    const current = () => document.getElementById('sugBox') === box && surface.matches()
      && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing');
    const richHTML = readIcons().rich(html);
    const commit = () => {
      box.innerHTML = richHTML;
      const exportAll = /** @type {HTMLButtonElement} */ (page.querySelector('[data-act="sugExportAll"]'));
      if (exportAll) { exportAll.disabled = !canExport; setButtonLabel(exportAll, uiText('全部导出', 'Export All')); }
    };
    // The page owns its entry transition. Populate it even while its content is staged.
    if (initial) {
      if (current()) commit();
      return;
    }
    const sourceFocus = document.activeElement;
    const snapshot = captureOverlayReturnState(page, sourceFocus);
    if (resetScroll) snapshot.scroll = snapshot.scroll.map(saved => ({ ...saved, top:0, left:0 }));
    const sourceRow = sourceFocus instanceof Element ? /** @type {HTMLElement} */ (sourceFocus.closest('.sugin-row')) : null;
    const rows = [...box.querySelectorAll('.sugin-row')];
    const rowIndex = rows.indexOf(sourceRow);
    const sourceId = sourceRow?.dataset.feedbackId;
    return transitionRegion(box, () => {
      commit();
      restoreOverlayReturnState(page, { ...snapshot, focus:null });
      if (resetScroll) box.scrollTop = 0;
    }, { direction:0, isCurrent:current,
      prepare:signal => waitPageVisual(box, { signal, timeout:600 }),
    }).then(changed => {
      if (!changed || !current() || sourceFocus?.isConnected && document.activeElement !== sourceFocus) return changed;
      if (document.activeElement !== document.body && document.activeElement !== sourceFocus
        && !box.contains(document.activeElement)) return changed;
      restoreOverlayReturnState(page, { scroll:[], disclosures:[], focus:snapshot.focus });
      if (rowIndex >= 0 && !page.contains(document.activeElement)) {
        const remaining = [...box.querySelectorAll('.sugin-row')];
        const row = remaining.find(node => node.dataset.feedbackId === sourceId)
          || remaining[Math.min(rowIndex, remaining.length - 1)];
        const next = row?.querySelector('button:not(:disabled)') || page.querySelector('[data-act="sugBack"]');
        next?.focus({ preventScroll:true });
      }
      if (!page.contains(document.activeElement) && sourceFocus instanceof Element && sourceFocus.closest('[data-feedback-pager]')) {
        page.querySelector('[data-feedback-pager] button:not(:disabled)')?.focus({ preventScroll:true });
      }
      return changed;
    });
  }

  function renderSugBox({ resetScroll = false, initial = false } = {}) {
    const box = document.getElementById('sugBox');
    if (!box) return;
    if (!Array.isArray(sugCache)) return updateSugBox(box, `<p class="ov-empty danger">${esc(sugCache?.message || uiText('留言信箱读取失败，原数据已保留', 'Could not load feedback. Existing entries were kept.'))}</p><button class="mini-btn" data-act="sugRetry"><span class="ui-control-label">${uiText('重新读取', 'Reload')}</span></button>`, false, { initial });
    const total = sugCache.length;
    const pageCount = Math.max(1, Math.ceil(total / SUG_PAGE_SIZE));
    feedbackPage = Math.max(0, Math.min(feedbackPage, pageCount - 1));
    const start = feedbackPage * SUG_PAGE_SIZE, end = start + SUG_PAGE_SIZE;
    const pendingCount = pendingIndexes.length;
    const visiblePending = pendingIndexes.slice(start, end);
    const visibleCompleted = completedIndexes.slice(Math.max(0, start - pendingCount), Math.max(0, end - pendingCount));
    let html = `<p class="hint">${uiText(`共 ${total} 条留言 · 待处理 ${pendingCount} · 已完成 ${completedIndexes.length} · 删除需再次确认`, `Total: ${total} · Pending: ${pendingCount} · Completed: ${completedIndexes.length} · Deleting requires confirmation`)}</p>`;
    if (visiblePending.length) html += `<h3 class="set-h">${uiText('待处理', 'Pending')}</h3>` + visiblePending.map(index => sugRowHTML(sugCache[index], false, index)).join('');
    if (visibleCompleted.length) html += `<h3 class="set-h">${uiText('已完成', 'Completed')}</h3>` + visibleCompleted.map(index => sugRowHTML(sugCache[index], true, index)).join('');
    if (pageCount > 1) html += `<footer class="sugin-pager" data-feedback-pager aria-label="${uiText('留言分页', 'Feedback Pages')}">
      <button type="button" class="mini-btn" data-act="sugPagePrev"${feedbackPage === 0 ? ' disabled' : ''}><span class="ui-control-label">${uiText('上一页', 'Previous Page')}</span></button>
      <span aria-live="polite">${uiText(`第 ${feedbackPage + 1} / ${pageCount} 页`, `Page ${feedbackPage + 1} of ${pageCount}`)}</span>
      <button type="button" class="mini-btn" data-act="sugPageNext"${feedbackPage >= pageCount - 1 ? ' disabled' : ''}><span class="ui-control-label">${uiText('下一页', 'Next Page')}</span></button>
    </footer>`;
    if (!total) html = `<div class="sugin-empty">
        <img class="se-art" data-visual-critical src="assets/ui/sugin-mail-empty.webp" alt="${uiText('雪地邮筒', 'Mailbox in the snow')}" draggable="false">
        <div class="se-text">
          <b>${uiText('邮筒还是空的', 'The mailbox is empty')}</b>
          <span>${RIGHT_CLICK_FEEDBACK_ENABLED ? uiText('在游戏任意界面<b>点击右键</b>，就能给制作者写一张留言。', '<b>Right-click</b> anywhere in the game to leave feedback for the developers.') : uiText('意见提交入口暂时关闭，已有留言仍可在此查看。', 'New feedback is currently closed. You can still read existing entries here.')}</span>
          <span>${uiText('保存后可点「全部导出」，一次导出所有留言的 JSON 交给制作者；处理完的留言会盖「已完成」章归档。', 'Use Export All to save all feedback as a JSON file for the developers. Resolved entries are marked Completed.')}</span>
        </div>
      </div>`;
    return updateSugBox(box, html, total > 0, { resetScroll, initial });
  }

  // W1-11：fromTitle=true（标题页入口进入）时，返回键回标题而非设置页
  function openSuggestionInbox(fromTitle = false, returnToSettings = /** @type {(()=>unknown)|null} */ (null),
    { onRender = (_page) => { void _page; }, isCurrent = () => true } = {}) {
    if (!isCurrent()) return false;
    setSuggestions(null); feedbackPage = 0;
    game.state = 'modal';
    UI.showOverlay('', `
      <div class="pg settings-page sugin-page">
        <!-- 09-23 留言：右下 BACK 取消，退出键改左上角，与主页退出键（ak-sq ak-exit）同款同位 -->
        ${linkedBackHTML('sugBack', fromTitle ? uiText('返回', 'Back') : uiText('返回设置', 'Back to Settings'), 'sugin-exit')}
        <header class="pg-head"><h2>${uiText('[[icon:book]] 留言信箱', '[[icon:book]] Feedback Inbox')}</h2><span class="pg-spacer"></span><button class="mini-btn" data-act="sugExportAll" title="${uiText('导出全部待处理和已完成留言到一个 JSON 文件', 'Export pending and completed entries to a single JSON file')}" disabled><span class="ui-control-label">${uiText('全部导出', 'Export All')}</span></button></header>
        <div class="settings" id="sugBox" data-region-managed><p class="ov-empty">${uiText('读取中…', 'Loading…')}</p></div>
      </div>`, 'page');
    const inboxBody = document.getElementById('sugBox');
    const inboxRoot = inboxBody.closest('.sugin-page');
    const inboxPage = captureOverlayPage(UI), inboxRevision = inboxPage.revision;
    const inboxContext = captureBattleContext(game, getActiveSlot);
    let deleting = false, readRevision = 0;
    const inboxCurrent = () => isCurrent() && inboxContext() && inboxPage.matches()
      && document.getElementById('sugBox') === inboxBody && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing');
    const readInbox = (box, initial = false) => {
      if (deleting || !inboxCurrent()) return;
      const revision = ++readRevision;
      return loadSuggestions().then(list => {
        if (!inboxCurrent() || box !== inboxBody || revision !== readRevision) return;
        setSuggestions(list); renderSugBox({ initial });
      });
    };
    UI.act('sugBack', () => {
      if (!inboxCurrent()) return false;
      if (fromTitle) { UI.hideOverlay(); game.state = 'title'; return; }
      return returnToSettings ? returnToSettings() : openSettings();
    });
    const turnPage = delta => {
      if (deleting || !inboxCurrent() || !Array.isArray(sugCache)) return;
      const next = Math.max(0, Math.min(Math.max(0, Math.ceil(sugCache.length / SUG_PAGE_SIZE) - 1), feedbackPage + delta));
      if (next === feedbackPage) return;
      feedbackPage = next;
      void renderSugBox({ resetScroll:true });
    };
    UI.act('sugPagePrev', () => turnPage(-1));
    UI.act('sugPageNext', () => turnPage(1));
    UI.act('sugExport', d => {
      const entry = Array.isArray(sugCache) ? sugCache[+d.idx] : null; if (!entry) return;
      const btn = document.querySelector(`[data-act="sugExport"][data-idx="${+d.idx}"]`);
      const result = downloadFeedbackRecord(entry);
      setButtonLabel(btn, result.ok ? uiText('已导出', 'Exported') : uiText('导出失败，请重试', 'Could not export. Try again.'));
    });
    UI.act('sugExportAll', () => {
      if (!Array.isArray(sugCache) || !sugCache.length) return;
      const btn = /** @type {HTMLButtonElement} */ (document.querySelector('[data-act="sugExportAll"]'));
      const result = downloadFeedbackRecords(sugCache);
      setButtonLabel(btn, result.ok ? uiText(`已导出 ${sugCache.length} 条`, `Exported entries: ${sugCache.length}`) : uiText('导出失败，请重试', 'Could not export. Try again.'));
    });
    UI.act('sugRetry', () => {
      if (deleting || !inboxCurrent()) return;
      const box = document.getElementById('sugBox');
      if (!box) return;
      void updateSugBox(box, `<p class="ov-empty">${uiText('读取中…', 'Loading…')}</p>`, false);
      readInbox(box);
    });
    UI.act('sugDone', d => {
      if (deleting || !inboxCurrent() || desktop()?.readSuggestions || !d?.ts) return;
      const result = completeLocalFeedback(d.ts);
      if (result.ok === false) {
        const button = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.sugin-complete'))].find(el => el.dataset.ts === d.ts);
        setButtonLabel(button, result.message);
        return;
      }
      ++readRevision;
      setSuggestions(result.value);
      renderSugBox();
    });
    UI.act('sugDel', async (d) => {
      if (deleting || !inboxCurrent()) return;
      const ts = d?.ts;
      // Keep deletion tied to this inbox across confirmation and desktop writes.
      const btn = [.../** @type {NodeListOf<HTMLElement>} */ (inboxBody.querySelectorAll('.sugin-del'))].find((b) => b.dataset.ts === ts);
      if (!ts || !btn) return;
      const current = inboxCurrent;
      deleting = true;
      try {
        const accepted = await UI.confirmAction({ title:uiText('删除这条留言？', 'Delete this feedback entry?'), message:uiText('删除后无法恢复，可先导出这条留言。', 'This permanently deletes the entry. You can export it first.'), confirmLabel:uiText('删除留言', 'Delete Feedback'),
          onConfirm: async () => {
            if (!current() || !Array.isArray(sugCache) || !sugCache.some(entry => entry?.ts === ts && !entry.done)) return false;
            // A read started before this write must never resurrect its deleted row.
            ++readRevision;
            if (!await removeSuggestion(ts)) throw new Error(uiText('删除失败，留言已保留，请重试。', 'Could not delete this entry. It was kept. Try again.'));
            return true;
          } });
        if (!accepted || !current()) return;
        setSuggestions((sugCache || []).filter((e) => e?.ts !== ts));
        readSound().sfx('confirm');
        renderSugBox();
      } finally { deleting = false; }
    });
    onRender({ root:inboxRoot, revision:inboxRevision, isCurrent:inboxCurrent });
    readInbox(inboxBody, true);
    return inboxRoot;
  }

  return { openSuggestionInbox, openSuggestionBox };
}
