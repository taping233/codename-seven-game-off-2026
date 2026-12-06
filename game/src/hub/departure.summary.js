// Presentation preview: no random draw, storage write or rule mutation.
import { createDepartureStackLookup, departureStackKey, findDepartureStack } from './base-departure.commands.js';
import { bagCapacityState, resourceContainerSlots } from '../core/card-capacity.js';
import { uiText } from '../ui/game-language.js';
import { formatBagCapacity } from '../core/bag-render-derivation.js';

// 推荐只预览，不抽牌、不写预设、不扣仓；既有选择始终保留。
export function previewRecommendedDeparture(options) {
  const picks = { ...options.picks }, added = [];
  const findStack = createDepartureStackLookup(options.stash);
  const selectedNames = new Set(Object.entries(picks).filter(([, n]) => n > 0).map(([key]) => findStack(key)?.card.name));
  const ref = stack => ({ cardId: stack.card.id, ...((stack.variantKey || stack.card.variantKey) ? { variantKey: stack.variantKey || stack.card.variantKey } : {}) });
  const presetFor = selection => ({ picks: Object.entries(selection).filter(([, n]) => n > 0).map(([key, count]) => ({ card: ref(findStack(key) || { card: {} }), count })) });
  const rank = card => /护甲|护盾|格挡|破甲|回复|治疗/.test(card.desc || '') ? 0 : 1;
  const candidates = options.stash.filter(stack => stack.count > 0 && stack.card.id && stack.card.rarity !== '职业' &&
    (['武术', '法术', '生物', '装备'].includes(stack.card.type) || stack.card.type === '道具' && /回复|治疗|复原/.test(stack.card.desc || '')))
    .sort((a, b) => rank(a.card) - rank(b.card) || (a.card.cost || 0) - (b.card.cost || 0));
  let cardCatalog;
  for (const stack of candidates) {
    if (added.length >= 3) break;
    const key = departureStackKey(stack);
    const name = stack.card.name;
    if (findStack(key) !== stack || selectedNames.has(name)) continue;
    const next = { ...picks, [key]: 1 }, summary = departureSummary({ ...options, picks: next }, findStack);
    cardCatalog ||= options.stash.map(item => item.card);
    const preview = options.previewDeployment({ baseSnapshot: { stash: options.stash, petSel: options.pet?.id }, preset: presetFor(next), cardCatalog, pets: options.pet ? [options.pet] : [], bagCapacity: options.capacity, starterCount: options.starterCount, starterCard: options.starterCard });
    if (!preview.canStart || !summary.capacityOk || summary.slots > Math.max(0, options.capacity - 3)) continue;
    picks[key] = 1; added.push(name); selectedNames.add(name);
  }
  return { picks, added, summary: departureSummary({ ...options, picks }, findStack) };
}
export function departurePickAvailability(options, key) {
  return pickAvailability(options, key, candidate => findDepartureStack(options.stash, candidate));
}

// Share one inventory index across candidate and already-selected cards.
export function departurePickAvailabilities(options, findStack = createDepartureStackLookup(options.stash)) {
  const availability = new Map();
  for (const stack of options.stash) {
    const key = departureStackKey(stack);
    if (!availability.has(key)) availability.set(key, pickAvailability(options, key, findStack));
  }
  return availability;
}

function pickAvailability(options, key, findStack) {
  const stack = findStack(key);
  if (!stack) return { canAdd:false, reason:uiText('仓库卡堆身份已变化，请重新选择。', 'The warehouse stack has changed. Select it again.') };
  if (stack.card.rarity === '职业') return { canAdd:false, reason:uiText('职业卡不能带入对局。', 'Class cards cannot be brought into an expedition.') };
  const selected = Math.max(0, Math.floor(Number(options.picks?.[key]) || 0));
  if (selected >= stack.count) return { canAdd:false, reason:uiText('该卡牌库存已全部选入。', 'All copies of this card are already selected.') };
  const next = projectDeparture({ ...options, picks:{ ...options.picks, [key]:selected + 1 } }, findStack);
  return next.capacityOk ? { canAdd:true, reason:'' } : { canAdd:false,
    reason:next.ordinarySlots > next.baseCapacity ? uiText('普通格空间不足，资源专用格仅能放资源卡。', 'No regular slots remain. Resource-only slots can hold only resource cards.') : uiText('背包空间不足，请先移出卡牌或扩建背包。', 'The backpack is full. Remove cards or upgrade it first.') };
}

function projectDeparture({ starterCount, starterCard, fireball, pet, picks, capacity, stackCapOf }, findStack) {
  const effect = pet?.effect || {};
  const starter = effect.shaToFireball && fireball ? fireball : starterCard;
  const count = starterCount + (effect.extraSha || 0);
  /** @type {Map<string, {card: typeof starter, count: number, fixedCount: number, sources: Array<{stackKey: string, count: number}>}>} */
  const known = new Map([[starter.name, { card: starter, count, fixedCount:count, sources:[] }]]);
  let extraCount = 0;
  let resourceBonus = 0;
  for (const [key, requested] of Object.entries(picks || {})) {
    const stack = findStack(key);
    if (!stack || stack.card.rarity === '职业') continue;
    const quantity = Math.min(Math.max(0, Math.floor(Number(requested) || 0)), stack.count);
    if (!quantity) continue;
    extraCount += quantity;
    resourceBonus += quantity * resourceContainerSlots(stack.card);
    const name = stack.card.name;
    const entry = known.get(name) || { card: stack.card, count:0, fixedCount:0, sources:[] };
    entry.count += quantity;
    entry.sources.push({ stackKey:departureStackKey(stack), count:quantity });
    known.set(name, entry);
  }
  let slots = 0, resourceSlots = 0;
  const groups = [...known.values()].map(entry => {
    const cap = stackCapOf(entry.card);
    const slotCount = Math.ceil(entry.count / cap);
    slots += slotCount;
    if (entry.card.type === '资源') resourceSlots += slotCount;
    return { ...entry, cap, slotCount };
  });
  const ordinarySlots = slots - resourceSlots;
  const totalCapacity = capacity + resourceBonus;
  const { capacityOk } = bagCapacityState({ usedSlots:slots, ordinarySlots,
    baseCap:capacity, totalCap:totalCapacity });
  return { starter, starterCount:count, extraCount, knownCount:count + extraCount, slots,
    baseCapacity:capacity, capacity:totalCapacity, resourceBonus, ordinarySlots, resourceSlots, capacityOk, groups };
}

export function departureSummary(options, findStack = key => findDepartureStack(options.stash, key)) {
  const { groups, ...summary } = projectDeparture(options, findStack);
  // Card faces and source slices belong to rendering; capacity-only callers do
  // not allocate them for every hypothetical extra card.
  const cells = groups.flatMap(entry => {
    const cap = entry.cap;
    return Array.from({ length: entry.slotCount }, (_, index) => {
      const offset = index * cap, count = Math.min(cap, entry.count - offset);
      const fixedCount = Math.max(0, Math.min(count, entry.fixedCount - offset));
      let sourceOffset = entry.fixedCount;
      const sources = entry.sources.flatMap(source => {
        const overlap = Math.max(0, Math.min(offset + count, sourceOffset + source.count) - Math.max(offset, sourceOffset));
        sourceOffset += source.count;
        return overlap ? [{ stackKey:source.stackKey, count:overlap }] : [];
      });
      return { card:entry.card, stackKey:sources[0]?.stackKey, count, fixed:fixedCount > 0,
        fixedCount, selectableCount:count - fixedCount, sources };
    });
  });
  const capacityText = formatBagCapacity({ baseCap:summary.baseCapacity, resourceBonus:summary.resourceBonus,
    used:summary.slots, ordinarySlots:summary.ordinarySlots });
  return { ...summary, capacityText, cells };
}
