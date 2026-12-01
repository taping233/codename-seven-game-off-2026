/* game.session.bag.js —— 背包 / 库存 / 局内经济（自 game.session.js 拆出，2026-09-25）。
 * 物资与卡牌混占背包格、安全格独立计容、珍珠盒扩格、同名叠放上限、卡牌 zone 断言、
 * 发币与拾取入包、卡库快照克隆刷新。依赖内核（game）与模式（modeCfg 金币倍率），
 * 被存档（assertZones）、终局结算（抢运统计）与基地背包模块消费。 */
const SDT = window.SDT;
const UI = window.SDT.UI;
import { game } from './game.session.kernel.js';
import { modeCfg } from './game.session.modes.js';
import { bagCapacityState, bagSlotUsage, canAcceptCardAtCapacity, resourceContainerBonus, stackCapOf } from '../core/card-capacity.js';
import { cardStacksForZone, formatBagCapacity } from '../core/bag-render-derivation.js';
import { refreshedCardFace } from '../cards/card-instance.js';
export { PEARL_BOX_ID, stackCapOf } from '../core/card-capacity.js';

// ---------- 背包容量（基地扩建后生效）----------
// 物资与卡牌混占背包格：装备每张占1格，其余同名卡/散装物资每3张（件）占1格；
// 安全格独立计容（基地用口粮升级），消耗区不占格（无限容量）。
// 珍珠盒（Q5 老板定向）：每持有 1 个额外扩容 9 格，扩出来的格子只能放资源卡。
const pearlBonus = () => resourceContainerBonus(game.ownedCards || []);
export const bagCap = () => SDT.Base.bagCap() + pearlBonus();
function capacityQuery() {
  const baseCap = SDT.Base.bagCap(), resourceBonus = pearlBonus();
  return { ...bagSlotUsage(game.ownedCards, usedSlots()), baseCap, resourceBonus, totalCap:baseCap + resourceBonus };
}
function formatCapacity(capacity) {
  return formatBagCapacity({ ...capacity, used:capacity.usedSlots });
}
export function bagCapacityText() {
  return formatCapacity(capacityQuery());
}
// 背包能否再收一张卡：基础格内任意类型；珍珠盒扩出来的格子仅资源卡（卡面「容纳所有类型的资源卡牌」）
export const canAcceptCard = card => !!card && canAcceptCardAtCapacity(card, capacityQuery());
export const safeCap = () => SDT.Base.safeCap();
// ---------- 背包叠放上限（2026-09-09 需求 #7）----------
// 装备每张占 1 格，其余同名卡每 3 张占 1 格。
export function cardStacks(safe) {
  // 先按卡名聚合，再按叠放上限切分成多格（同名可能占多格，#7）
  // 2026-09-10 留言 #29：存入珍珠盒的资源卡（o.stored）不占背包格——从堆叠统计里排除，
  // 背包格渲染与容量口径（usedSlots/canAcceptCard）随之自动生效
  return cardStacksForZone(game.ownedCards, safe);
}
export function usedSlots() { return game.inventory.reduce((sum, item) => sum + Math.ceil((item.count || 1) / 3), 0) + cardStacks(false).length; }
export function safeUsed() { return cardStacks(true).length; }
// 卡牌 zone 一致性断言（card-game：一张卡同一时刻只应属于一个 zone）。
// dev 模式下在存档前跑：uid 重复 / 卡牌同时带 safe 与 brought 以外矛盾标记即报错。
export function assertZones() {
  if (!game.devMode) return;
  const seen = new Set();
  game.ownedCards.forEach(o => {
    if (seen.has(o.uid)) console.error('[zone] uid 重复（卡牌同时存在于两个实例）：', o.uid, o.card && o.card.name);
    seen.add(o.uid);
    if (o.safe && o.brought && o.brought !== 1) {
      console.error('[zone] 卡牌同时标记 safe 与异常 brought：', o.uid, o.card && o.card.name);
    }
  });
  // 消耗区与身上卡不共享 uid（usedPocket 存 {card,count} 聚合，无 uid，天然隔离）
  game.usedPocket.forEach(p => {
    if (p && p.uid) console.error('[zone] usedPocket 条目不应携带 uid：', p.uid, p.card && p.card.name);
  });
}

game.bagCap = bagCap;
game.bagCapacityText = bagCapacityText;
game.canAcceptCard = canAcceptCard;   // 珍珠盒扩格的资源限制（Q5）
game.stackCapOf = stackCapOf;
game.safeCap = safeCap;
game.usedSlots = usedSlots;
game.safeUsed = safeUsed;
game.gainCoins = gainCoins;   // 搜刮点等模块发币（含飘字与日志）

game.addItem = function (tpl, n, { deferFeedback } = {}) {
  const feedback = action => deferFeedback ? deferFeedback(action) : action();
  n = n || 1;
  // 散装物资同名每 3 件占一格，新增占格只能使用普通格；不新增格时仍可合并。
  let slot = game.inventory.find(it => it.name === tpl.name && it.tier === (tpl.tier || 'C'));
  const count = slot?.count || 0;
  const addedSlots = Math.ceil((count + n) / 3) - Math.ceil(count / 3);
  if (addedSlots > 0) {
    const capacity = capacityQuery();
    if (!bagCapacityState({ ...capacity, usedSlots:capacity.usedSlots + addedSlots,
      ordinarySlots:capacity.ordinarySlots + addedSlots }).capacityOk) {
      const message = `[[icon:bag]] 普通格空间不足（${formatCapacity(capacity)}，可在基地用木材扩建），无法获得 <b>${tpl.name}</b>`;
      feedback(() => { SDT.Sound.sfx('deny'); UI.log(message, 'warn'); });
      return null;
    }
  }
  if (!slot) {
    slot = { name: tpl.name, value: tpl.value || 0, tier: tpl.tier || 'C', count: 0 };
    game.inventory.push(slot);
  }
  slot.count += n;
  const message = `获得 <b>${tpl.name}${slot.count > 1 ? ` ×${slot.count}` : ''}</b>（价值 ${(tpl.value || 0) * slot.count}）`;
  feedback(() => { UI.log(message, 'loot'); UI.refresh(game); });
  return slot;
};

export function gainCoins(n) {
  // 精英突袭等模式的金币倍率（战斗掉落 / 格子币全部生效）
  n = Math.max(1, Math.round(n * (modeCfg().coinMul || 1)));
  game.coins += n;
  for (const feedback of [() => SDT.Sound.sfx('coin'),
    () => UI.log(`获得 <b>${n}</b> 币（现有 ${game.coins}）`, 'coin')]) {
    try { feedback(); } catch (error) { console.warn('[coins] 收益反馈未完成', error); }
  }
}

// 按现行卡库刷新背包/仓库里的卡牌快照克隆（2026-09-10 留言 #22/#37）。
// 卡面数值与描述以卡库为准；保留单局数据及未知历史扩展，清理由实例合同列明的临时字段。
export function refreshCardClones(cards) {
  if (!Array.isArray(cards) || !SDT.Cards || typeof SDT.Cards.all !== 'function') return 0;
  const libById = new Map(SDT.Cards.all().map(c => [c.id, c]));
  let n = 0;
  cards.forEach(card => {
    if (!card || !card.id) return;
    const lib = libById.get(card.id);
    if (!lib || card === lib) return;
    const fresh = refreshedCardFace(lib, card);
    // 计数仍只反映内容变化；内容相同时也隔离旧浅拷贝共享的嵌套规则与锦囊数据。
    if (JSON.stringify(fresh) !== JSON.stringify(card)) { Object.keys(card).forEach(k => delete card[k]); n++; }
    Object.assign(card, fresh);
  });
  return n;
}
