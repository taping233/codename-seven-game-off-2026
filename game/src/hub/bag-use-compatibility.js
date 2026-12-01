const mysteryPotionDescriptions = new Set([
  '仅战斗中使用。立即变成一张0费随机招式。每回合开始时，这张牌再次变化。',
  '仅战斗中使用。使用后，下回合开始时：变成1张随机招式卡牌，使其费用为0。',
  '回合开始时：变成1张随机招式卡牌，使其费用为0。',
  '随机神秘效果。',
]);
export const isBattleOnlyBagCard = card => card?.id === 'tt3-mystery-potion' && mysteryPotionDescriptions.has(card.desc);
export const isLegacyDiscoveryToken = card => card?.id === 'tt4-shine-token' && bagUseCompatibility(card).kind === 'discover';
// Preserve the historically narrower preview eligibility, without treating an
// edited same-ID item as a restoration card.
export const isLegacyRestorePreviewCard = card => ['cmtn6bge52qt', 'tt-crystal'].includes(card?.id)
  && ['crystal', 'restore'].includes(bagUseCompatibility(card).kind);

// Text is normalized into an execution plan without changing the stored card.
// Whole-sentence matching deliberately rejects mixed/unknown effects. Identity
// alone must never replace an edited description with a built-in effect.
export function bagUseCompatibility(card) {
  const desc = String(card?.desc || '').trim().replace(/[。.!！]$/, '').trim();
  if (desc === '在背包中才能使用，复原最多两张卡牌') return { kind:'restore', amount:2 };
  const recovery = /^地图背包：从消耗区复原最多([23])张卡牌；战斗：从本场消耗牌复原最多\1张回到手牌。对应消耗区为空时不可使用$/.exec(desc);
  if (recovery) return { kind:recovery[1] === '3' ? 'crystal' : 'restore', amount:+recovery[1] };
  if (/^复活最多\s*3\s*张卡牌$/.test(desc)) return { kind:'crystal', amount:3 };
  if (/^复原\s*(?:两|2)\s*张卡牌$/.test(desc)) return { kind:'restore', amount:2 };
  const rations = desc.match(/^获得\s*(\d+)\s*份?\s*口粮$/) || desc.match(/^口粮\s*[×x]\s*(\d+)$/);
  if (rations) return { kind:'rations', amount:+rations[1] };
  const wood = desc.match(/^木材\s*[×x]\s*(\d+)$/);
  if (wood) return { kind:'wood', amount:+wood[1] };
  if (/^(?:抽取|随机获取)\s*1\s*张传说卡$/.test(desc)) return { kind:'gold', amount:1 };
  if (desc === '觉醒') return { kind:'awaken', amount:1 };
  if (/^发现\s*1\s*张传说卡$/.test(desc)) return { kind:'discover', amount:1 };
  if (desc === '随机神秘效果') return { kind:'mystery', amount:1 };
  const heal = /^回复\s*(\d+)\s*点生命$/.exec(desc);
  return heal ? { kind:'heal', amount:+heal[1] } : { kind:'unsupported', amount:0 };
}

export function planLegacyBagUse(card) {
  // Even empty or malformed explicit declarations own their domain.
  if (card?.rules?.bag && Object.hasOwn(card.rules.bag, 'use')) return null;
  const { kind, amount } = bagUseCompatibility(card);
  if (!(amount > 0 && Number.isSafeInteger(amount))) return null;
  if (kind === 'discover') return { kind, operations:[{ op:'discover', pool:{ kind:'legendary' } }] };
  if (kind === 'crystal' || kind === 'restore') return { kind, operations:[{ op:'restoreConsumed', amount }] };
  if (kind === 'rations' || kind === 'wood') return { kind, operations:[{ op:'resource', kind, amount }] };
  if (kind === 'gold' || kind === 'awaken') return { kind, operations:[{ op:'acquire',
    pool:{ kind:kind === 'gold' ? 'legendary' : 'classAbility' }, legendNotice:kind === 'gold' }] };
  return { kind, operations:[kind === 'mystery' ? { op:'legacyMystery' } : { op:'heal', amount }] };
}

export { isLegacyCatGift as grantsApolloBonus } from '../cards/card-legacy-battle-policy.js';
