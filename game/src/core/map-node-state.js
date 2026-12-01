import { nodeRestoreAt } from '../run/node-restore-state.js';
import { nodeContentEndedAt } from '../run/node-reward-state.js';
export const bossAltarRequirement = game => game.altarRules === 2
  ? '先前往污染祭坛，献祭普通背包中的全部道具，完成本次仪式。'
  : '先在污染祭坛献祭 3 张普通背包卡牌，或献上 2 枚员工通行证A碎片。';
// Display projection only; consuming a cell remains owned by the run flow.
const CONSUMABLE_TYPES = new Set(['battle', 'shop', 'coin', 'wood', 'chest', 'rations', 'key', 'fire', 'event', 'resource']);
const fireRestPending = reward => reward?.type === 'fire' && reward.healUsed !== undefined
  && !reward.continued && (!reward.healUsed || !reward.restoreUsed);

const status = (id, label, detail, tone, icon, abandonment = '') => ({ id, label, detail, tone, icon, abandonment });
const rewardHandled = reward => {
  if (!reward || ['chest','opening'].includes(reward.rewardStage) || !Array.isArray(reward.cards)) return false;
  const has = (indices, index) => indices instanceof Set ? indices.has(index) : Array.isArray(indices) && indices.includes(index);
  return reward.cards.every((_, index) => has(reward.taken, index) || has(reward.lost, index))
    && (!(reward.coins > 0) || reward.coinsReceived === true);
};
const chestRewardsHandled = saved => Array.isArray(saved.queue) && saved.queue.length > 0
  && saved.queue.every((slot, index) => slot.completed === true
    || rewardHandled(index === saved.index - 1 ? saved.current || slot.reward : slot.reward));

// 呈现状态与移动规则分别投影；本函数不修改节点、存档或 visited。
export function mapNodeStatus(game, node) {
  if (!node) return status('transit', '', '', 'quiet', 'map');
  const key = `${node.li},${node.idx}`, type = node.def?.type;
  if (type === 'altar' && game.altarSkipped) {
    return status('completed', '已绕过', '指南针指向首脑巢穴，此处道路仍可通行。', 'quiet', 'check');
  }
  const door = type === 'door' || game.doorKeys?.has(key) || game.layerData?.[node.li]?.doors?.some(item => item.at === node.idx);
  if (nodeContentEndedAt(game, node.li, node.idx) && type !== 'shop' && (door || !type || ['blank','empty'].includes(type))) {
    return status('transit', '', door ? '闸门仍可通行。' : '', 'quiet', door ? 'door' : 'map');
  }
  if (nodeContentEndedAt(game, node.li, node.idx)) return type === 'shop'
    ? status('shop-closed', '已离店', '本次交易已结束，闸门与道路仍可通行。', 'quiet', 'exit')
    : status('completed', '已结束', '本节点内容已结束，未领奖励与剩余机会已作废，仍可通行。', 'quiet', 'check');
  const chest = game.nodeChestRewards?.[key];
  const reward = game.nodeRewards?.[key];
  const supply = game.entrySupply;
  const entryPending = supply?.layerIdx === node.li && supply.trackPos === node.idx
    && Array.isArray(supply.cardIds) && Array.isArray(supply.taken) && supply.taken.length < supply.cardIds.length;
  if (reward?.type === 'altar-memory' && reward.phase !== 'reward') {
    return status('pending', '仪式进行中', '可在当前节点继续低语、回忆或觉醒抉择。', 'mystery', 'altar');
  }
  const restorePending = nodeRestoreAt(game, node.li, node.idx);
  if (fireRestPending(reward)) return status('pending', '待休整', '回血与复原各可使用一次，前往下一节点后剩余机会作废。', 'warm', 'fire', '离开后放弃剩余休整机会');
  if (chest || (['event-choice','resource'].includes(reward?.type) && reward.taken === null
    || reward?.type === 'resource' && reward.bonus?.taken === null) || entryPending || restorePending
    || type === 'altar' && game.altarActivated && game.altarRewardPending) {
    const settled = chest && chestRewardsHandled(chest);
    return status('pending', '待领奖', settled
      ? '奖励已处理，进入节点确认后继续。'
      : '可在当前节点整理后继续领取，前往下一节点后未领奖励作废。', 'gold', 'archive',
    entryPending ? '' : type === 'altar' && !game.altarActivated ? '离开后无法再激活祭坛'
      : restorePending ? '离开后放弃剩余复原机会' : settled ? '' : '离开后放弃未领内容');
  }
  if (type === 'shop') return game.visited?.[key]
    ? status('shop-closed', '已离店', '本次交易已结束，闸门与道路仍可通行。', 'quiet', 'exit')
    : status('shop-open', '营业中', '离开此节点前可反复进店，货架保留。', 'safe', 'coin');
  if (isConsumedMapNode(game, node)) return status('completed', '已完成', '内容已结算，仍可通行。', 'quiet', 'check');
  if (door || !CONSUMABLE_TYPES.has(type) && !['altar','boss'].includes(type)) {
    return status('transit', '', door || type === 'door' ? '闸门仍可通行。' : '', 'quiet', door || type === 'door' ? 'door' : 'map');
  }
  if (type === 'boss' && !game.altarActivated && !game.altarSkipped) {
    return status('incomplete', '祭坛未激活', bossAltarRequirement(game), 'danger', 'question');
  }
  const tone = ['battle','boss'].includes(type) ? 'danger' : ['chest','resource','coin','key'].includes(type) ? 'gold'
    : ['fire','wood'].includes(type) ? 'warm' : type === 'rations' ? 'safe' : 'mystery';
  const detail = ['battle','boss'].includes(type) ? '战斗中不能整理背包。'
    : type === 'event' ? '选择前可在当前节点整理，前往下一节点后事件结束。' : '可在当前节点整理后重进，前往下一节点后内容结束。';
  const abandonment = type === 'altar' && game.altarRules !== 2 ? '离开后无法再激活祭坛'
    : type === 'event' ? '离开后放弃尚未选择的事件内容'
      : ['chest','resource','coin','wood','rations','key'].includes(type) ? '离开后放弃未领内容' : '';
  return status('incomplete', '未完成', detail, tone, 'question', abandonment);
}

export function isConsumedMapNode(game, node) {
  if (!node) return false;
  const isDoor = node.def?.type === 'door' || game.doorKeys?.has(`${node.li},${node.idx}`)
    || game.layerData?.[node.li]?.doors?.some(door => door.at === node.idx);
  if (isDoor) return false;
  if (nodeContentEndedAt(game, node.li, node.idx)) return true;
  const reward = game.nodeRewards?.[`${node.li},${node.idx}`];
  if (fireRestPending(reward)) return false;
  if (nodeRestoreAt(game, node.li, node.idx)) return false;
  if (game.nodeChestRewards?.[`${node.li},${node.idx}`]
    || reward?.type === 'event-choice' && reward.taken === null) return false;
  if (node.def?.type === 'altar') return !!game.altarSkipped || !!game.altarActivated && !game.altarRewardPending;
  if (node.def?.type === 'boss') return !!game.bossKilled;
  return CONSUMABLE_TYPES.has(node.def?.type) && !!game.visited?.[`${node.li},${node.idx}`];
}
