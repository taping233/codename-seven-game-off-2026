import { translateGameText, uiText } from './game-language.js';
import { finiteNumber } from '../core/shared.js';

/** Read-only save-card presentation; no restore or deletion commands. */
export function createSlotPickerView({ readMeta, esc, fmtPlayTime }) {
  function slotPlayTime(baseData, run) {
    const total = Math.max(finiteNumber(baseData?.stats?.playSeconds) ?? 0, finiteNumber(run?.elapsed) ?? 0);
    return total > 0 ? fmtPlayTime(total) : uiText('暂无记录', 'No records');
  }

  // 档位卡信息：进行中对局的进度、最近保存时间、累计游玩时间和成就。
  function slotInfoHTML(baseData, run) {
    if (!baseData && !run) return `<span class="slot-empty">${uiText('尚未建立存档', 'Empty save slot')}</span>`;
    if (run?.nestActive !== true && run?.myClassDisplayFailed === true) {
      throw new TypeError(uiText('存档职业名称无法显示', 'Could not display the saved character'));
    }
    const names = baseData
      ? readMeta().ACHIEVEMENTS.filter(a => readMeta().isUnlocked(a, baseData)).map(a => translateGameText(a.name))
      : [];
    const floor = (finiteNumber(run?.layerIdx) ?? 0) + 1;
    const progress = uiText(`第 ${floor} 层`, `Floor ${floor}`);
    const prog = run
      ? `<div class="si-line si-progress"><span>${uiText('当前进度', 'Current Progress')}</span><b>${run.nestActive === true ? uiText('研究所远征进行中', 'Institute expedition in progress') : `${progress} · ${esc(translateGameText(run.myClass) || uiText('未选人物', 'No character selected'))}`}</b></div>`
      : '';
    const savedAt = finiteNumber(run?.savedAt);
    const saved = savedAt > 0 ? new Date(savedAt) : null;
    const p = (n) => String(n).padStart(2, '0');
    const savedLine = saved && !Number.isNaN(saved.getTime())
      ? `<div class="si-line si-saved">${uiText('上次保存', 'Last Saved')} ${p(saved.getMonth() + 1)}-${p(saved.getDate())} ${p(saved.getHours())}:${p(saved.getMinutes())}</div>`
      : '';
    const resources = run ? `<div class="si-line">${uiText('生命', 'Health')} <b>${Math.max(0, finiteNumber(run.hp) ?? 0)} / ${finiteNumber(run.maxHp) ?? '—'}</b> · ${uiText('金币', 'Coins')} <b>${Math.max(0, finiteNumber(run.coins) ?? 0)}</b></div>` : '';
    return prog + `<details class="slot-more"><summary>${uiText('档案详情', 'Save Details')}</summary>` +
      savedLine + resources +
      `<div class="si-line">${uiText('游玩时间', 'Play Time')} <b class="num">${esc(slotPlayTime(baseData, run))}</b></div>` +
      `<div class="si-line">${uiText('已解锁成就', 'Achievements Unlocked')} <b class="num">${names.length}</b>` +
      `${names.length ? `<span class="si-sub">${esc(names.join('、'))}</span>` : ''}</div></details>`;
  }

  return { slotInfoHTML, slotPlayTime };
}
