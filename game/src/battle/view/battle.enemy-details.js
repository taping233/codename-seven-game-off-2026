import { uiText } from '../../ui/game-language.js';
import { battleText } from './battle-language.js';
// Name tooltips show special effects and current statuses.
export function enemyDetails(foe, intents, combat, affix) {
  const details = [];
  if (foe.elite) details.push(uiText("精英敌人", "Elite Enemy"));
  if (foe.desc) details.push(battleText(foe.desc));
  if (affix) details.push(`${battleText(affix.name)}${uiText('：', ': ')}${battleText(affix.desc)}`);
  if (foe.rotSeedMarked || foe.deathBurst) details.push(uiText("腐化标记：死亡时，对所有敌人造成等同于此时中毒层数的真实伤害", "Rot Mark: On death, deal true damage to all enemies equal to this enemy’s Poison stacks."));
  const echo = foe.damageEcho || (foe.soulContractMarked ? { amount:2 } : null);
  if (echo) details.push(uiText(`契约回响：${+echo.amount || 2}`, `Pact Echo: ${+echo.amount || 2}`));
  for (const [keys, metadata, curse] of [[combat.BUFFS, combat.BUFF_META, false], [combat.CURSES, combat.CURSE_META, true]]) {
    for (const key of keys) {
      const value = foe.status?.[key], meta = metadata[key];
      if (!(value > 0) || !meta) continue;
      const unit = meta.flag ? uiText("生效中", "Active") : meta.timed || (curse && !meta.stack) ? uiText(`${value}回合`, `${value} turns`) : curse ? uiText(`${value}层`, `${value} stacks`) : key === 'dodge' ? uiText(`${value}次`, `${value} uses`) : `${value}`;
      details.push(`${battleText(meta.name)} ${unit}${uiText('：', ': ')}${battleText(meta.desc || '')}`);
    }
  }
  return details.join('\n');
}
