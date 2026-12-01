/* ESM 垫片：window.SDT 命名空间的模块内引用（由 main.js 的加载顺序保证已存在） */
const SDT = window.SDT;
const UI = window.SDT.UI;
import { esc } from '../core/shared.js';
import { MAP } from '../run/game.session.js';
import { game } from '../run/game.session.js';
import { syncDeveloperFps } from '../ui/developer-fps.js';
  function rebuildNotes() {
    const result = SDT.Notes.migrateLegacyCoordinates((data, legacy) => {
      // 兼容旧版楼层键名（F1 → B1）
      Object.keys(data).forEach(k => {
        if (k.startsWith('F1|')) { data['B1|' + k.slice(3)] = data[k]; delete data[k]; }
      });
      // 一次性解释旧格子坐标；独立目标避免 A→B、B→C 时覆盖尚未迁移的源值。
      if (!legacy) return data;
      const migrated = Object.create(null);
      for (const [key, value] of Object.entries(data)) {
        const bar = key.indexOf('|');
        const coord = key.slice(bar + 1), comma = coord.indexOf(',');
        if (comma < 0) { migrated[key] = value; continue; }
        const gx = +coord.slice(0, comma), gy = +coord.slice(comma + 1);
        if (!Number.isFinite(gx) || !Number.isFinite(gy)) { migrated[key] = value; continue; }
        const loc = legacyGridToNode(gx, gy);
        // 真正同目标冲突仍按原 entries 顺序保留后项；悬空旧键仍按既有规则清理。
        if (loc) migrated[key.slice(0, bar + 1) + loc.li + ',' + loc.idx] = value;
      }
      return migrated;
    });
    game.noteMap = new Map(Object.entries(result.data));
    if (!result.ok) UI.log('备注迁移失败：' + result.message, 'warn');
    return result.ok;
  }

  // 旧 8×8 网格坐标 → 结点 (li, idx)（备注迁移 / 旧版导入 JSON 兼容用）
  function legacyGridToNode(gx, gy) {
    for (let li = 0; li < game.layerData.length; li++) {
      const logical = game.layerData[li].logical;
      const idx = logical.findIndex(lc => lc.grid.some(c => c.x === gx && c.y === gy));
      if (idx >= 0) return { li, idx };
    }
    return null;
  }

  function openCellEditor(li, idx) {
    const isCenter = li === -1;
    const ld = isCenter ? null : game.layerData[li];
    const lc = isCenter ? null : ld.logical[idx];
    const node = game.nodes.find(n => n.li === li && n.idx === idx);
    const note = SDT.Notes.get(MAP.boardId, li, idx);
    const info = [];
    if (!isCenter) {
      const door = (ld.doors || []).find(d => d.at === idx);
      const altarE = (ld.altarEntrances || []).find(a => a['at'] === idx);
      const eIdx = (ld.entrances || []).indexOf(idx);
      info.push(`${ld.name} · 轨道编号 <b>${idx}</b>`);
      if (eIdx >= 0) info.push(`[[icon:door]] 出生入口：${ld.entranceNames[eIdx]}`);
      if (door) info.push(`[[icon:door]] 环间门${door.exit ? '（撤离出口）' : ''} ⇄ ${game.layerData[door.toLayer]?.name || '下一层'}`);
      if (altarE) info.push('[[icon:crystal]] 污染核心入口');
      info.push(`事件配置：${lc.def ? TYPE_NAME[lc.def.type] + (lc.def.n ? ` +${lc.def.n}币` : '') : '无'}`);
    } else {
      info.push(`中央区：${node ? node.def.name : '污染核心'}`);
    }
    game.state = 'modal';
    UI.showOverlay('[[icon:pen]] 编辑结点备注', `
      <p class="ov-stats">结点 ${isCenter ? `中央区 · #${idx}` : `环${li + 1} · #${idx}`}</p>
      <p class="ov-note" style="text-align:left">${info.join('<br>')}</p>
      <textarea id="ovNote" class="ov-textarea"
        placeholder="给这个结点写说明……">${esc(note)}</textarea>
      <div class="ov-btns">
        <button class="ov-btn ok" data-act="saveNote">保存备注</button>
        <button class="ov-btn" data-act="clearNote">清空</button>
        <button class="ov-btn" data-act="closeNote" data-cancel="default">取消</button>
      </div>`);
    UI.act('saveNote', () => {
      if (!rebuildNotes()) return;
      const ta = document.getElementById('ovNote');
      const saved = SDT.Notes.set(MAP.boardId, li, idx, ta ? /** @type {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} */ (ta).value : '');
      if (saved === false) {
        // 存储不可写：弹层与输入原样保留，不让用户内容无声丢失
        UI.log('备注保存失败（存储空间可能已满），内容仍留在输入框', 'warn');
        return;
      }
      if (!rebuildNotes()) return;
      UI.hideOverlay(); game.state = 'idle';
      UI.log('已保存结点备注', 'ok');
    });
    UI.act('clearNote', () => {
      if (!rebuildNotes()) return;
      const cleared = SDT.Notes.set(MAP.boardId, li, idx, '');
      if (cleared === false) { UI.log('清空失败（存储不可写）', 'warn'); return; }
      if (!rebuildNotes()) return;
      UI.hideOverlay(); game.state = 'idle';
      UI.log('已清空结点备注', 'dim');
    });
    UI.act('closeNote', () => { UI.hideOverlay(); game.state = 'idle'; });
  }

  function exportNotes() {
    const rows = Object.entries(SDT.Notes.all()).map(([key, text]) => {
      const [bid, coord] = key.split('|');
      const comma = coord.indexOf(',');
      if (comma < 0) return null;
      const li = +coord.slice(0, comma), idx = +coord.slice(comma + 1);
      const ld = li >= 0 ? game.layerData[li] : null;
      const p = li >= 0 ? (game.nodePos[li] && game.nodePos[li][idx]) : (game.centerPos && game.centerPos[idx]);
      if (!p) return null;
      return {
        board: bid, layer: ld ? ld.id : 'CENTER',
        ringIndex: li >= 0 ? idx : null, li, idx, x: p.x, y: p.y, note: text,
      };
    }).filter(Boolean).sort((a, b) => (a.layer || '').localeCompare(b.layer || '') ||
      ((a.ringIndex ?? 999) - (b.ringIndex ?? 999)));
    return JSON.stringify({ game: 'sdt', format: 'cell-notes', version: 3, cells: rows }, null, 2);
  }

  function showExportOverlay() {
    if (game.state !== 'idle') return;
    const json = exportNotes();
    game.state = 'modal';
    UI.showOverlay('[[icon:upload]] 导出格子备注', `
      <p class="ov-note">把下面的 JSON 发给开发者/AI，即可按备注更新格子事件。</p>
      <textarea id="ovExport" class="ov-textarea" readonly>${esc(json)}</textarea>
      <div class="ov-btns">
        <button class="ov-btn ok" data-act="copyNotes">复制到剪贴板</button>
        <button class="ov-btn" data-act="downloadNotes">下载文件</button>
        <button class="ov-btn" data-act="closeTools" data-cancel="default">关闭</button>
      </div>`);
    UI.act('copyNotes', async () => {
      try { await navigator.clipboard.writeText(json); UI.log('备注 JSON 已复制到剪贴板', 'ok'); }
      catch { UI.log('复制失败，请在文本框里手动全选复制', 'warn'); }
    });
    UI.act('downloadNotes', () => {
      const blob = new Blob([json], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'sdt-cell-notes.json';
      a.click();
      URL.revokeObjectURL(a.href);
    });
    UI.act('closeTools', () => { UI.hideOverlay(); game.state = 'idle'; });
  }

  function showImportOverlay() {
    if (game.state !== 'idle') return;
    game.state = 'modal';
    UI.showOverlay('[[icon:download]] 导入格子备注', `
      <p class="ov-note">粘贴之前导出的 JSON（会合并覆盖同格子的备注）。</p>
      <textarea id="ovImport" class="ov-textarea" placeholder='{"game":"sdt","cells":[…]}'></textarea>
      <div class="ov-btns">
        <button class="ov-btn ok" data-act="doImport">导入</button>
        <button class="ov-btn" data-act="closeTools" data-cancel="default">取消</button>
      </div>`);
    UI.act('doImport', () => {
      if (!rebuildNotes()) return;
      const ta = document.getElementById('ovImport');
      try {
        const parsed = JSON.parse(/** @type {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} */ (ta).value);
        const cells = Array.isArray(parsed) ? parsed : parsed.cells;
        let failed = 0;   // 配额中断的写入不再被当成功上报（复核建议）
        const trySet = (...args) => { if (SDT.Notes.set(...args) === false) failed++; };
        if (Array.isArray(cells)) {
          for (const c of cells) {
            // v3：li/idx 结点坐标；v2：x/y 旧格子坐标（自动映射到结点）
            if (Number.isFinite(c.li) && Number.isFinite(c.idx)) {
              trySet(MAP.boardId, c.li, c.idx, c.note || '');
            } else {
              const loc = legacyGridToNode(c.x, c.y);
              if (loc) trySet(MAP.boardId, loc.li, loc.idx, c.note || '');
            }
          }
        } else {
          for (const [k, v] of Object.entries(parsed)) {
            const [bid, coord] = k.split('|');
            const comma = coord.indexOf(',');
            const a = +coord.slice(0, comma), b = +coord.slice(comma + 1);
            trySet(bid, a, b, String(v));
          }
        }
        if (!rebuildNotes()) return;
        UI.hideOverlay(); game.state = 'idle';
        if (failed) UI.log(`结点备注导入完成，但 ${failed} 条写入失败（存储空间可能已满）`, 'warn');
        else UI.log('结点备注导入完成', 'ok');
      } catch (err) { UI.log('导入失败：JSON 格式不对（' + err.message + '）', 'warn'); }
    });
    UI.act('closeTools', () => { UI.hideOverlay(); game.state = 'idle'; });
  }

  function showClearOverlay() {
    if (game.state !== 'idle') return;
    game.state = 'modal';
    UI.showOverlay('[[icon:broom]] 清空全部备注', `
      <p class="ov-stats">确定删除所有格子备注？此操作不可恢复。</p>
      <div class="ov-btns">
        <!-- 2026-10-02 老板：不可恢复的清空改红系危险钮（先例 .ov-btn.danger），不再用金色主钮；默认焦点保持落「取消」 -->
        <button class="ov-btn danger" data-act="doClear">确认清空</button>
        <button class="ov-btn" data-act="closeTools" data-cancel="default">取消</button>
      </div>`, undefined, { initialFocus: '[data-act="closeTools"]' });
    UI.act('doClear', () => {
      if (!rebuildNotes()) return;
      if (SDT.Notes.clearAll() === false) { UI.log('备注清空失败，原内容已保留', 'warn'); return; }
      if (!rebuildNotes()) return;
      UI.hideOverlay(); game.state = 'idle';
      UI.log('已清空全部格子备注', 'warn');
    });
    UI.act('closeTools', () => { UI.hideOverlay(); game.state = 'idle'; });
  }

  const TYPE_NAME = {
    coin: '硬币', wood: '木材', battle: '战斗', event: '随机事件', shop: '商店',
    fire: '火堆', chest: '搜刮点', rations: '口粮', key: '钥匙',
    emergencyExit: '紧急撤离点', door: '隔离闸门', altar: '污染核心', boss: '首脑', entrance: '清扫口',
  };
  // ESM：延迟绑定（同 bindRunMixins 注释）
  function bindNotesMixins() {
    game.TYPE_NAME = TYPE_NAME;
  }

  // ---------- 开发者模式 ----------
  // 统一同步侧边栏工具、标题页测试面板和实时帧率。
  function syncDevVisibility() {
    UI.el.devTools.hidden = !game.devMode;
    document.getElementById('devPanel').hidden = !game.devMode;
    if (UI.el.titleDev) UI.el.titleDev.hidden = !game.devMode;
    syncDeveloperFps(Boolean(game.devMode));
  }

  function initDevMode() {
    game.devMode = localStorage.getItem('sdt-dev') === '1';
    syncDevVisibility();
  }

export { TYPE_NAME, bindNotesMixins, initDevMode, openCellEditor, rebuildNotes, showClearOverlay, showExportOverlay, showImportOverlay, syncDevVisibility };
