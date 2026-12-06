/* 敌方意图视图模型：把“下一步要做什么”与单位 HTML 解耦。 */
import { uiText } from '../../ui/game-language.js';
import { battleText } from './battle-language.js';

function intentViewModel(intent) {
  if (!intent) return null;
  const intents = Array.isArray(intent) ? intent : [intent];
  return intents.filter(Boolean).map((item) => {
    // 0 攻击力仍是攻击预告；蓄力、防御等非伤害意图不显示误导性的 0 伤。
    const numericDamage = item.damage == null || item.damage === '' ? NaN : Number(item.damage);
    const hasAttackLabel = /攻击|双击/.test(String(item.label || ''));
    const damage = Number.isFinite(numericDamage) && (numericDamage > 0 || (numericDamage === 0 && hasAttackLabel))
      ? numericDamage : null;
    const hits = Number.isFinite(Number(item.hits)) && Number(item.hits) > 1 ? Math.floor(Number(item.hits)) : 1;
    return {
      icon: String(item.icon || ''),
      label: String(item.label || ''),
      damage,
      hits,
      totalDamage: damage == null ? null : damage * hits,
      kind: String(item.kind || 'unknown'),
      // 意图实算口径（迭代评审 09-20）：预告已含目标流血层数，角标供玩家核对
      bleedBonus: Number.isFinite(Number(item.bleedBonus)) && Number(item.bleedBonus) > 0 ? Math.floor(Number(item.bleedBonus)) : 0,
    };
  });
}

function intentSummary(intent) {
  return (intentViewModel(intent) || []).map(item => {
    const total = item.hits > 1 ? uiText(` ×${item.hits}（共${item.totalDamage}）`, ` ×${item.hits} (${item.totalDamage} total)`) : '';
    const damage = item.damage == null ? '' : ` · ${item.damage}${total}`;
    const bleed = item.bleedBonus ? uiText(` · 流血 ${item.bleedBonus} 层`, ` · ${item.bleedBonus} Bleed stacks`) : '';
    return `${battleText(item.label)}${damage}${bleed}`;
  }).join(' / ');
}

export { intentSummary, intentViewModel };
