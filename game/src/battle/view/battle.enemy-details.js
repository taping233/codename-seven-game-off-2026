// Name tooltips show special effects and current statuses.
export function enemyDetails(foe, intents, combat, affix) {
  const details = [];
  if (foe.elite) details.push('精英敌人');
  if (foe.desc) details.push(foe.desc);
  if (affix) details.push(`${affix.name}：${affix.desc}`);
  if (foe.rotSeedMarked || foe.deathBurst) details.push('腐化标记：死亡时，对所有敌人造成等同于此时中毒层数的真实伤害');
  const echo = foe.damageEcho || (foe.soulContractMarked ? { amount:2 } : null);
  if (echo) details.push(`契约回响：${+echo.amount || 2}`);
  for (const [keys, metadata, curse] of [[combat.BUFFS, combat.BUFF_META, false], [combat.CURSES, combat.CURSE_META, true]]) {
    for (const key of keys) {
      const value = foe.status?.[key], meta = metadata[key];
      if (!(value > 0) || !meta) continue;
      const unit = meta.flag ? '生效中' : meta.timed || (curse && !meta.stack) ? `${value}回合` : curse ? `${value}层` : key === 'dodge' ? `${value}次` : `${value}`;
      details.push(`${meta.name} ${unit}：${meta.desc || ''}`);
    }
  }
  return details.join('\n');
}
