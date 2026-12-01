import { finiteNumber } from '../core/shared.js';

/** Read-only save-card presentation; no restore or deletion commands. */
export function createSlotPickerView({ readMeta, esc, fmtPlayTime }) {
  function slotPlayTime(baseData, run) {
    const total = Math.max(finiteNumber(baseData?.stats?.playSeconds) ?? 0, finiteNumber(run?.elapsed) ?? 0);
    return total > 0 ? fmtPlayTime(total) : '暂无记录';
  }

  // 档位卡信息：进行中对局的进度、最近保存时间、累计游玩时间和成就。
  function slotInfoHTML(baseData, run) {
    if (!baseData && !run) return '<span class="slot-empty">尚未建立存档</span>';
    if (run?.nestActive !== true && run?.myClassDisplayFailed === true) {
      throw new TypeError('存档职业名称无法显示');
    }
    const names = baseData
      ? readMeta().ACHIEVEMENTS.filter(a => readMeta().isUnlocked(a, baseData)).map(a => a.name)
      : [];
    const prog = run
      ? `<div class="si-line si-progress"><span>当前进度</span><b>${run.nestActive === true ? '研究所远征进行中' :`第 ${(finiteNumber(run.layerIdx) ?? 0) + 1} 层 · ${esc(run.myClass || '未选人物')}`}</b></div>`
      : '';
    const savedAt = finiteNumber(run?.savedAt);
    const saved = savedAt > 0 ? new Date(savedAt) : null;
    const p = (n) => String(n).padStart(2, '0');
    const savedLine = saved && !Number.isNaN(saved.getTime())
      ? `<div class="si-line si-saved">上次保存 ${p(saved.getMonth() + 1)}-${p(saved.getDate())} ${p(saved.getHours())}:${p(saved.getMinutes())}</div>`
      : '';
    const resources = run ? `<div class="si-line">生命 <b>${Math.max(0, finiteNumber(run.hp) ?? 0)} / ${finiteNumber(run.maxHp) ?? '—'}</b> · 金币 <b>${Math.max(0, finiteNumber(run.coins) ?? 0)}</b></div>` : '';
    return prog + '<details class="slot-more"><summary>档案详情</summary>' +
      savedLine + resources +
      `<div class="si-line">游玩时间 <b class="num">${esc(slotPlayTime(baseData, run))}</b></div>` +
      `<div class="si-line">已解锁成就 <b class="num">${names.length}</b>` +
      `${names.length ? `<span class="si-sub">${esc(names.join('、'))}</span>` : ''}</div></details>`;
  }

  return { slotInfoHTML, slotPlayTime };
}
