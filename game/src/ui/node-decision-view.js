import { esc, escAttr } from '../core/shared.js';
import { uiDisclosure } from './ui-disclosure.js';
import { uiDecisionFacts } from './ui-decision.js';
import { illustratedChoiceHTML } from './illustrated-node.js';
import { discoveryActionsHTML } from './discovery-selection.js';
import { emergencySacrificeHeader } from './emergency-exit-view.js';
import { readCardInstanceUid } from './card-instance-dom-identity.js';

export function sacrificeSelectionView({ cards, selectedUids, required, filterType, emergency, cardHTML }) {
  const rows = cards.map(o => `
      <button type="button" class="bt-card sac-card${selectedUids.has(o.uid) ? ' sel' : ''}" data-act="sacPick" data-uid="${escAttr(o.uid)}"${typeof o.uid === 'number' ? ' data-uid-kind="number"' : ''} aria-label="献祭候选：${escAttr(o.card.name)}" aria-pressed="${selectedUids.has(o.uid)}"
        title="${escAttr(`${o.card.name}${o.card.cost != null ? ` · ${o.card.cost} 费` : ''}——${o.card.desc || '点击选中/取消'}`)}">
        ${cardHTML(o.card, 'sm')}
        ${o.card.cost != null ? `<span class="bt-sac-cost">${o.card.cost} 费</span>` : ''}
      </button>`).join('');
  return {
    title:'[[icon:crystal]] 选择要献祭的卡牌',
    html:`
      ${emergency ? `<section class="emergency-sacrifice">${emergencySacrificeHeader(selectedUids.size, required)}` : `<header class="altar-sacrifice-manifest"><div><span>祭仪 · 交出旧物</span><h3>选择 ${required} 张${filterType ? esc(filterType) : '卡牌'}</h3></div><p class="ov-note">已选 <b data-sac-count>${selectedUids.size}</b> / ${required}</p></header>`}
      ${emergency ? '' : '<p class="ov-note altar-sacrifice-warning">确认后永久失去所选卡牌。仅列出普通随身背包；安全格和容器内卡牌需先移回背包。确认前可改选或取消。</p>'}
      <div class="bt-hand sac-hand">${rows || '<p class="ov-empty">背包里没有符合条件的卡牌</p>'}</div>
      <div class="scene-ops">${discoveryActionsHTML({ confirmAct:'sacConfirm', cancelAct:'sacCancel', confirmLabel:emergency ? '献祭并撤离' : '确认献祭', cancelLabel:emergency ? '返回撤离点' : '取消' })}</div>${emergency ? '</section>' : ''}`,
    mode:'discover',
  };
}

export function syncSacrificeSelection(root, { selectedUids, required }) {
  if (!root) return;
  for (const button of root.querySelectorAll('.sac-hand [data-act="sacPick"]')) {
    const selected = selectedUids.has(readCardInstanceUid(button.dataset));
    button.classList.toggle('sel', selected);
    const pressed = String(selected);
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
  }
  const count = root.querySelector('[data-sac-count]');
  const selectedCount = String(selectedUids.size);
  if (count && count.textContent !== selectedCount) count.textContent = selectedCount;
  const confirm = /** @type {HTMLButtonElement|null} */ (root.querySelector('[data-act="sacConfirm"]'));
  const disabled = selectedUids.size !== required;
  if (confirm && confirm.disabled !== disabled) confirm.disabled = disabled;
}

export function altarRitualHTML({ fragments, capacity, availableCards, hasItem, itemUsed, restorable, fragmentCardName = '', fragmentUnavailable = false }) {
  const fragmentDetail = fragmentUnavailable ? '本次兑换卡牌暂不可用，原选择与碎片继续保留。'
    : fragmentCardName ? `本次兑换：${fragmentCardName}。${fragments >= 2 ? '领取消耗 2 枚碎片。' : `还需 ${2 - fragments} 枚碎片。`}`
    : fragments >= 2 ? '获得 1 张本职业随机能力卡；放不下时不扣碎片。' : `碎片不足：现有 ${fragments}/2 枚。`;
  const itemDetail = itemUsed ? '每座祭坛限一次，本处已用过。' : !hasItem ? '背包里没有道具卡。' : `手选复原至多 ${Math.min(2, restorable)} 张；每座祭坛限一次。`;
  return `<section class="ui-design-system ui-node-decision altar-ritual-sheet" aria-label="祭坛代价与奖励">
    ${uiDecisionFacts([['背包', capacity], ['可献祭', `${availableCards} 张`], ['通行证A碎片', `${fragments} 枚`]])}
    <p class="ui-risk">确认献祭后，所选卡牌永久失去；激活奖励只能选一次。</p>
    <div class="ui-decision-options">
      ${illustratedChoiceHTML({ action:'altarOn3', label:'弃 3 张 · 激活祭坛', detail:`${availableCards < 3 ? '可献祭卡不足 3 张。' : ''}回赠二选一：复原至多 3 张 + 回复 10 血，或随机 1 张传说卡 + 1 张装备卡。`, disabled:availableCards < 3 })}
      ${illustratedChoiceHTML({ action:fragments >= 2 ? 'altarFragHero' : 'altarFragLocked', label:'献上 2 枚员工通行证A碎片（不弃牌）', detail:fragmentDetail, disabled:fragments < 2 || fragmentUnavailable })}
      ${illustratedChoiceHTML({ action:itemUsed ? 'altarItemUsed' : hasItem ? 'altarItemRestore' : 'altarItemNoItem', label:itemUsed ? '献祭道具 · 已用过' : '献祭 1 张道具 · 复原卡牌', detail:itemDetail, disabled:itemUsed || !hasItem })}
    </div>
    ${uiDisclosure({ label:'仪式说明', content:'<p>献祭候选仅来自普通随身背包；安全格、容器内的卡牌需先移回背包。选卡时可取消，确认前不扣卡。</p><p>道具献祭独立于激活，每座祭坛限一次；复原数量仍受消耗区可用卡牌和背包容量限制。</p><p>停留当前地点时可整理后继续；成功前往下一地点后，本处未领奖励与剩余机会作废。</p>' })}
  </section>`;
}

export function altarRewardHTML({ capacity, restorable, restorableText = restorable }) {
  return `<section class="ui-design-system ui-node-decision altar-reward-sheet" aria-label="祭坛回赠选择">
    ${uiDecisionFacts([['背包', capacity], ['可复原', `${restorableText} 张`]])}
    <p class="ui-risk">只能选一次；选择后另一项不可领取。成功前往下一地点后，未领奖励作废。</p>
    <div class="ui-decision-options">
      ${illustratedChoiceHTML({ action:restorable ? 'altarRewardRestore' : 'altarRewardRestoreOff', label:`复原至多 ${Math.min(3, restorable)} 张 + 回复 10 血`, detail:restorable ? '手选消耗区卡牌；实际复原受背包容量限制。' : '消耗区里没有可复原的卡牌，此项不可选。', disabled:!restorable })}
      ${illustratedChoiceHTML({ action:'altarRewardLoot', label:'传说卡 + 装备卡', detail:'随机获取各 1 张；放不下时可在当前地点整理后继续领取。' })}
    </div>
    ${uiDisclosure({ label:'回赠说明', content:'<p>道具/装备类消耗不能复原；生命回复不超过上限。停留当前地点时，关闭面板或整理背包后可继续已选奖励。</p><p>成功前往下一地点后，未领奖励与剩余复原次数作废。</p>' })}
  </section>`;
}

export function entrySupplyIntroHTML({ count, character, capacity }) {
  return `<section class="ui-design-system ui-node-decision" aria-label="入城补给数量与容量">
    ${uiDecisionFacts([['待领补给', `${count} 张`], ['背包', capacity]])}
    <p class="ui-decision-note">${character ? `${esc(character)}的职业卡` : '随行职业卡'}，全部领取后才能继续探索。</p>
    <button type="button" class="ui-action ui-action-primary" data-act="clsEntryReveal">查看职业补给 <span aria-hidden="true">→</span></button>
    ${uiDisclosure({ label:'领取说明', content:'<p>放不下的补给保留在入口，可整理背包后继续领取。</p>' })}
  </section>`;
}
