import { esc } from '../core/shared.js';
import { LEVEL_MAX, xpForNext } from './meta-progression.js';

const progressText = progress => `Lv.${progress.lv} · ${progress.xp} XP${progress.lv >= LEVEL_MAX ? '（满级）' : ` / ${xpForNext(progress.lv)}`}`;
export const conversionSignature = preview => JSON.stringify({ count: preview.count, registered: preview.registered,
  protected: preview.protected, actualXp: preview.actualXp, overflowXp: preview.overflowXp, before: preview.before, after: preview.after });

export function collectionConversionHTML(preview) {
  if (!preview.characterId) return esc(preview.message || '无法转化');
  if (preview.code === 'CHARACTER_MAXED') return `${esc(preview.characterName)}熟练度已满，卡牌已收藏。可保留卡牌。`;
  const result = `<b>消耗「${esc(preview.cardName)}」${preview.count} 张</b> → ${esc(preview.characterName)}<br>熟练度经验 +${preview.actualXp}<br>${esc(progressText(preview.before))} → ${esc(progressText(preview.after))}`;
  const note = preview.registrationOnly ? '<br>仅收藏，消耗 1 张。'
    : preview.overflowXp ? `<br>最后一张有 ${preview.overflowXp} 点经验超出上限。其余卡牌保留。` : '';
  return result + note + (preview.protected ? '<br>取消保护后才可转化，收藏记录会保留。' : '');
}
