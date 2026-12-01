import { isKnownLegacyCard } from '../../cards/card-text-admission.js';
import { splitEffectClauses } from './battle.effect-clauses.js';
import { triggerExecutionPlan } from '../../cards/card-execution-plan.js';
/** @type {typeof triggerExecutionPlan<import('../battle.snapshot.types.js').BattleDamageOperation>} */
const rawTriggerPlan = triggerExecutionPlan;
export { hasStructuredTrigger } from '../../cards/card-trigger-contract.js';

/** 旧文本消耗触发只提取当事卡的触发句，不执行普通打出效果。 */
function consumeTriggerTexts(description) {
  const out = [];
  String(description || '').split(/[。；;\n]/).forEach(source => {
    const match = source.trim().match(/^消耗该牌时[：:，,]?\s*(.+)$/);
    if (match) out.push(match[1]);
  });
  return out;
}

/**
 * 抽到/消耗是针对当事卡直调的时点，共用结构化与旧文本的互斥入口。
 * 显式 rules 拥有全部时点；仅已核对完整指纹的无 rules 卡保留旧文本桥。
 * 装备域保留既有消耗语义：已迁移装备不再回放描述中的消耗句。
 * @param {import('../../cards/card-execution-plan.types.js').ExecutionCard<import('../battle.snapshot.types.js').BattleDamageOperation> & {desc?: string}} card
 * @param {'onDraw'|'onConsume'|'onAcquire'} point
 */
export function directTriggerSource(card, point) {
  if (card?.rules === undefined && !isKnownLegacyCard(card)) {
    return { kind: 'text', ops: [], texts: [], rejected: true };
  }
  const plan = rawTriggerPlan(card, point);
  if (plan.kind === 'structured') return { ...plan, texts: [], rejected: false };
  const texts = point === 'onDraw'
    ? splitEffectClauses(card?.desc).onDraw
    : point === 'onConsume' ? consumeTriggerTexts(card?.desc) : [];
  return { kind: 'text', ops: [], texts, rejected: false };
}
