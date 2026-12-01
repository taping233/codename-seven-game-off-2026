import { readCardDescription, hasReviewedCardDescription } from './card-description-migration.js';
import { structuredCardDescription } from './structured-card-description.js';
import { readBattleValues } from './battle-value-context.js';
import { currentCardDescription } from './card-state-presentation.js';
// 卡牌展示文案。只替换已审阅的 id + 原始描述；简单结构化句式从规则填数值。
// 自定义或复杂描述保留原入口行为；旧存档腐化之种沿现行定版。
// 文案审阅依据：docs/evidence/2026-10-11-card-description-unification/。

/* 反馈#11（2026-10-21）：战斗内数值按当前实际加成计算显示。
 * 只改伤害数字句（攻击/法术——固定与真实伤害本就无加成，原文即实际值）；
 * 加成 = 基础属性 + 本场祝福（与 combat.dealDamage 同口径：atk+atkUp、spellPower+spellUp），
 * 目标侧（流血加成/冰冻增伤/暗羁绊）随目标变化，不在静态描述里预判。
 * 非战斗场景（地图/图鉴/文档生成）readBattleValues() 返回 null → 逐字静态。 */
export function spellDamageBonus(card, bonus, description = card?.desc || '') {
  const damage = card?.rules?.triggers?.onPlay?.filter(operation => operation.op === 'damage') || [];
  const multiplier = damage.length === 1 ? damage[0].spellPowerMul || 1
    : /受(?:到的)?法伤加成翻倍/.test(description) ? 2 : 1;
  return (Number(bonus) || 0) * multiplier;
}

function applyBattleValues(text, values, card) {
  if (!values || !text) return text;
  const atk = (Number(values.atk) || 0);
  const spell = spellDamageBonus(card, values.spellPower, text);
  const spellAmount = value => Math.max(0, Number(value) + spell);
  const spellRange = (low, separator, high) => separator
    ? `${spellAmount(low)}${separator}${spellAmount(high)}` : String(spellAmount(low));
  return text
    // 攻击伤害句：造成（你的攻击力 ±N）点攻击伤害 → 实际值（与 dealDamage 同为下限 0）
    .replace(/造成（你的攻击力\s*([+-])\s*(\d+)）点攻击伤害/g,
      (_match, sign, bonus) => `造成 ${Math.max(0, atk + (sign === '-' ? -1 : 1) * Number(bonus))} 点攻击伤害`)
    // 「造成等同于你的攻击力的攻击伤害」（初始攻击等）→ 实际值
    .replace(/造成等同于你的攻击力的攻击伤害/g, () => `造成 ${Math.max(0, atk)} 点攻击伤害`)
    // 区间两端与单值均沿真实加成/倍率计算，伤害最低为0。
    .replace(/造成\s*(\d+)(?:\s*([-~～–—])\s*(\d+))?\s*点法术伤害/g,
      (_match, low, separator, high) => `造成 ${spellRange(low, separator, high)} 点法术伤害`)
    // 未审阅卡面的原始素记号「N′」同样是法术伤害 → 实际值（保留素记号形状）
    .replace(/(?<![\d′])(\d+)(?:\s*([-~～–—])\s*(\d+))?′(?!′)/g,
      (_match, low, separator, high) => `${spellRange(low, separator, high)}′`);
}



/** @param {*} value
 * @param {*} [id]
 * @param {*} [card]
 * @param {import('./battle-value-context.js').BattleValues | null} [battleValues]
 * @param {import('./card-state-presentation.js').CardDisplayContext | null} [context]
 * undefined 读取默认浏览器数值，null 使用静态数值，显式对象仅在 active 时生效。
 */
export function displayCardDescription(value, id, card, battleValues, context) {
  const { reviewed, approved: approvedSource } = readCardDescription(value, id, card);
  const approvedCard = card && String(card.id) === String(id) && hasReviewedCardDescription(card);
  const text = approvedSource && approvedCard ? structuredCardDescription(card, reviewed) ?? reviewed : reviewed;
  const cleaned = text.replace('（不计之前战斗的消耗区或普通弃牌；仅进入墓地的牌不计）', '')
    .replaceAll('本场战斗消耗牌中', '消耗牌堆中')
    .replaceAll('从本场消耗牌复原', '从消耗牌堆复原')
    .replaceAll('对应消耗区为空时', '对应牌区为空时')
    .replaceAll('弃牌堆', '消耗牌堆').replaceAll('墓地', '消耗牌堆')
    .replaceAll('消耗牌堆或消耗牌堆', '消耗牌堆');
  const displayText = approvedSource ? cleaned
    .replaceAll('在非 BOSS 战斗中，你逃跑 1 次。', '使用后脱离当前普通战斗。')
    .replaceAll('非 BOSS 敌人', '非首脑敌人')
    .replaceAll('BOSS 战中', '首脑战中') : cleaned;
  const values = battleValues === undefined
    ? context === undefined ? readBattleValues() : context?.battleValues
    : battleValues;
  return currentCardDescription(applyBattleValues(displayText, values?.active ? values : null, card), card || { id }, undefined, context);
}
