import { canSacrificeCard, emergencyExitPaymentState } from '../hub/sacrifice-policy.js';
import { findMapTravelPath } from '../run/map-travel-path.js';
import { entrySupplyAt, entrySupplyGate, nodeContentEndedAt } from '../run/node-reward-state.js';
import { mapNodeStatus } from './map-node-state.js';
import { mapNodeInfo } from './node-info.js';

/** Live display for the locked destination. */
export function lingangMapPreview(game, node, routeTo = target => findMapTravelPath(game, target)) {
  const current = node.li === game.layerIdx && node.idx === game.trackPos;
  const layer = game.layerData[node.li];
  const door = layer?.doors?.find(item => item.at === node.idx);
  const type = node.def?.type;
  const status = mapNodeStatus(game, node);
  const supply = entrySupplyGate(game) ? entrySupplyAt(game) : null;
  const path = current ? [] : routeTo(node);
  const canEnter = path !== null;
  const notes = [];
  let endedLabel = status.id === 'shop-closed' || status.id === 'completed' ? status.label : '';
  let actionLabel = current ? '查看地点' : '前往';
  if (current && supply) {
    actionLabel = '领取补给';
    notes.push(`还有 ${supply.cardIds.length - supply.taken.length} 张补给待领，领完才能出发`);
  } else if (current && status.id === 'pending') {
    actionLabel = status.label === '待休整' ? '继续休整' : '继续领取';
  } else if (current && door) {
    actionLabel = '查看层间门';
  }
  if (!canEnter) {
    actionLabel = '暂不可前往';
    notes.push(supply ? '先在脚下领取全部入城补给' : '没有可连续通行的已知路线');
  }
  if (door) {
    const target = game.layerData[door.toLayer]?.name || `第 ${door.toLayer + 1} 层`;
    notes.push(`${door.reverse ? '经闸门返回' : '经闸门进入'}${target}`);
  } else if (!nodeContentEndedAt(game, node.li, node.idx)) {
    if (type === 'boss' && !game.altarActivated && !game.altarSkipped && !game.bossKilled) {
      notes.push('首脑封印中，需先激活污染祭坛');
    } else if (type === 'extraction' && !game.bossKilled) {
      notes.push('撤离信标封锁中，需先击败首脑');
    } else if (type === 'emergencyExit') {
      if (node.li === 2) {
        const cards = game.ownedCards?.filter(item => canSacrificeCard(item)).length;
        const payment = emergencyExitPaymentState(cards);
        notes.push(`撤离需献祭 ${payment.required} 张背包卡牌（可用 ${payment.available} 张）`);
      } else {
        notes.push('只有第三层的紧急撤离信标仍在运作');
      }
    } else if (type === 'altar' && game.altarSkipped) {
      notes.push('指南针已绕过祭坛');
    } else if (type === 'altar' && !game.altarActivated) {
      notes.push(game.altarRules === 2 ? '献祭普通背包中的全部道具并完成仪式可激活'
        : '弃 3 张背包卡牌或献上 2 枚员工通行证A碎片可激活');
    }
  } else if (type === 'altar') {
    endedLabel = '已结束';
  }
  if (canEnter && !current) {
    if (status.tone === 'danger' && ['battle', 'boss'].includes(type)) notes.push('抵达后可能进入战斗');
    const source = { li: game.layerIdx, idx: game.trackPos, def: game.layerData[game.layerIdx]?.logical?.[game.trackPos]?.def };
    const { abandonment } = mapNodeStatus(game, source);
    if (abandonment) notes.push(abandonment);
  }
  return { preview: node, name: mapNodeInfo(game, node, status)[0], canEnter, actionLabel, notes, endedLabel };
}
