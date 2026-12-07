import { esc, escAttr } from '../core/shared.js';
import { uiDisclosure } from './ui-disclosure.js';
import { uiDecisionFacts } from './ui-decision.js';
import { illustratedChoiceHTML } from './illustrated-node.js';
import { discoveryActionsHTML } from './discovery-selection.js';
import { emergencySacrificeHeader } from './emergency-exit-view.js';
import { readCardInstanceUid } from './card-instance-dom-identity.js';
import { translateGameText, uiText } from './game-language.js';
import { displayCardName, localizedCardDescription } from '../cards/card-language.js';

export function sacrificeSelectionView({ cards, selectedUids, required, filterType, emergency, cardHTML }) {
  const rows = cards.map(o => {
    const name = displayCardName(o.card);
    const rules = uiText(o.card.desc, localizedCardDescription(o.card.desc, o.card.id, o.card))
      || uiText('点击选中/取消', 'Click to select or deselect');
    const cost = o.card.cost != null ? ` · ${o.card.cost} ${uiText('费', 'energy')}` : '';
    return `
      <button type="button" class="bt-card sac-card${selectedUids.has(o.uid) ? ' sel' : ''}" data-act="sacPick" data-uid="${escAttr(o.uid)}"${typeof o.uid === 'number' ? ' data-uid-kind="number"' : ''} aria-label="${escAttr(uiText(`献祭候选：${name}`, `Offer ${name}`))}" aria-pressed="${selectedUids.has(o.uid)}"
        title="${escAttr(`${name}${cost}${uiText('——', ' — ')}${rules}`)}">
        ${cardHTML(o.card, 'sm')}
        ${o.card.cost != null ? `<span class="bt-sac-cost">${o.card.cost} ${uiText('费', 'energy')}</span>` : ''}
      </button>`;
  }).join('');
  const cardType = filterType ? esc(translateGameText(filterType)) : uiText('卡牌', 'cards');
  return {
    title:uiText('[[icon:crystal]] 选择要献祭的卡牌', '[[icon:crystal]] Choose Cards to Offer'),
    html:`
      ${emergency ? `<section class="emergency-sacrifice">${emergencySacrificeHeader(selectedUids.size, required)}` : `<header class="altar-sacrifice-manifest"><div><span>${uiText('祭仪 · 交出旧物', 'Ritual Offering')}</span><h3>${uiText(`选择 ${required} 张${cardType}`, `Choose ${required} ${cardType}`)}</h3></div><p class="ov-note">${uiText('已选', 'Selected')} <b data-sac-count>${selectedUids.size}</b> / ${required}</p></header>`}
      ${emergency ? '' : `<p class="ov-note altar-sacrifice-warning">${uiText('确认后永久失去所选卡牌。仅列出普通随身背包；安全格和容器内卡牌需先移回背包。确认前可改选或取消。', 'Confirming permanently removes the selected cards. Only cards in your regular backpack are listed. Move cards out of safe slots or containers before selecting them. You can change your selection or cancel before confirming.')}</p>`}
      <div class="bt-hand sac-hand">${rows || `<p class="ov-empty">${uiText('背包里没有符合条件的卡牌', 'No eligible cards in the backpack')}</p>`}</div>
      <div class="scene-ops">${discoveryActionsHTML({ confirmAct:'sacConfirm', cancelAct:'sacCancel', confirmLabel:emergency ? uiText('献祭并撤离', 'Sacrifice and Extract') : uiText('确认献祭', 'Confirm Offering'), cancelLabel:emergency ? uiText('返回撤离点', 'Back to Extraction Point') : uiText('取消', 'Cancel') })}</div>${emergency ? '</section>' : ''}`,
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
  const fragmentDetail = fragmentUnavailable ? uiText('本次兑换卡牌暂不可用，原选择与碎片继续保留。', 'The selected exchange card is unavailable. Your choice and fragments are retained.')
    : fragmentCardName ? uiText(`本次兑换：${fragmentCardName}。${fragments >= 2 ? '领取消耗 2 枚碎片。' : `还需 ${2 - fragments} 枚碎片。`}`,
      `Exchange for ${fragmentCardName}. ${fragments >= 2 ? 'Claiming it costs 2 fragments.' : `You need ${2 - fragments} more.`}`)
    : fragments >= 2 ? uiText('获得 1 张本职业随机能力卡；放不下时不扣碎片。', 'Gain 1 random Ability card for your class. No fragments are spent if the card will not fit.')
      : uiText(`碎片不足：现有 ${fragments}/2 枚。`, `Not enough fragments: ${fragments}/2.`);
  const itemDetail = itemUsed ? uiText('每座祭坛限一次，本处已用过。', 'You can make this offering only once at each altar. This altar has already accepted one.')
    : !hasItem ? uiText('背包里没有道具卡。', 'There are no Item cards in your backpack.')
      : uiText(`手选复原至多 ${Math.min(2, restorable)} 张；每座祭坛限一次。`, `Choose up to ${Math.min(2, restorable)} cards to restore. Once per altar.`);
  return `<section class="ui-design-system ui-node-decision altar-ritual-sheet" aria-label="${uiText('祭坛代价与奖励', 'Altar Costs and Rewards')}">
    ${uiDecisionFacts([[uiText('背包', 'Backpack'), capacity], [uiText('可献祭', 'Eligible Cards'), uiText(`${availableCards} 张`, String(availableCards))], [uiText('通行证A碎片', 'Employee Pass A Fragments'), uiText(`${fragments} 枚`, String(fragments))]])}
    <p class="ui-risk">${uiText('确认献祭后，所选卡牌永久失去；激活奖励只能选一次。', 'Confirming permanently removes the selected cards. You may choose only one activation reward.')}</p>
    <div class="ui-decision-options">
      ${illustratedChoiceHTML({ action:'altarOn3', label:uiText('弃 3 张 · 激活祭坛', 'Offer 3 Cards · Activate the Altar'), detail:uiText(`${availableCards < 3 ? '可献祭卡不足 3 张。' : ''}回赠二选一：复原至多 3 张 + 回复 10 血，或随机 1 张传说卡 + 1 张装备卡。`, `${availableCards < 3 ? 'Fewer than 3 eligible cards. ' : ''}Choose one reward: restore up to 3 cards and recover 10 HP, or gain 1 random Legendary and 1 random Equipment card.`), disabled:availableCards < 3 })}
      ${illustratedChoiceHTML({ action:fragments >= 2 ? 'altarFragHero' : 'altarFragLocked', label:uiText('献上 2 枚员工通行证A碎片（不弃牌）', 'Offer 2 Employee Pass A Fragments (No Cards Lost)'), detail:fragmentDetail, disabled:fragments < 2 || fragmentUnavailable })}
      ${illustratedChoiceHTML({ action:itemUsed ? 'altarItemUsed' : hasItem ? 'altarItemRestore' : 'altarItemNoItem', label:itemUsed ? uiText('献祭道具 · 已用过', 'Item Offering · Used') : uiText('献祭 1 张道具 · 复原卡牌', 'Offer 1 Item · Restore Cards'), detail:itemDetail, disabled:itemUsed || !hasItem })}
    </div>
    ${uiDisclosure({ label:uiText('仪式说明', 'Ritual Rules'), content:uiText('<p>献祭候选仅来自普通随身背包；安全格、容器内的卡牌需先移回背包。选卡时可取消，确认前不扣卡。</p><p>道具献祭独立于激活，每座祭坛限一次；复原数量仍受消耗区可用卡牌和背包容量限制。</p><p>停留当前地点时可整理后继续；成功前往下一地点后，本处未领奖励与剩余机会作废。</p>',
      '<p>Offerings come from the regular backpack. Move cards out of safe slots and containers first. You can cancel before confirming without losing any cards.</p><p>The item offering is separate from activating the altar and is limited to one per altar. You can only restore eligible cards from your Spent Pile that will fit in your backpack.</p><p>You can organize your backpack and resume while at this location. Moving to the next location forfeits unclaimed rewards and remaining opportunities.</p>') })}
  </section>`;
}

export function altarRewardHTML({ capacity, restorable, restorableText = restorable }) {
  return `<section class="ui-design-system ui-node-decision altar-reward-sheet" aria-label="${uiText('祭坛回赠选择', 'Choose an Altar Reward')}">
    ${uiDecisionFacts([[uiText('背包', 'Backpack'), capacity], [uiText('可复原', 'Restorable Cards'), uiText(`${restorableText} 张`, String(restorableText))]])}
    <p class="ui-risk">${uiText('只能选一次；选择后另一项不可领取。成功前往下一地点后，未领奖励作废。', 'Choose one reward. Moving to the next location forfeits any unclaimed reward.')}</p>
    <div class="ui-decision-options">
      ${illustratedChoiceHTML({ action:restorable ? 'altarRewardRestore' : 'altarRewardRestoreOff', label:uiText(`复原至多 ${Math.min(3, restorable)} 张 + 回复 10 血`, `Restore Up to ${Math.min(3, restorable)} Cards and Recover 10 HP`), detail:restorable ? uiText('手选消耗区卡牌；实际复原受背包容量限制。', 'Choose cards in your Spent Pile. Restored cards must fit in your backpack.') : uiText('消耗区里没有可复原的卡牌，此项不可选。', 'There are no eligible cards to restore from the Spent Pile.'), disabled:!restorable })}
      ${illustratedChoiceHTML({ action:'altarRewardLoot', label:uiText('传说卡 + 装备卡', 'Legendary Card and Equipment'), detail:uiText('随机获取各 1 张；放不下时可在当前地点整理后继续领取。', 'Gain 1 random card of each kind. If they do not fit, make room and claim them before leaving.') })}
    </div>
    ${uiDisclosure({ label:uiText('回赠说明', 'Reward Rules'), content:uiText('<p>道具/装备类消耗不能复原；生命回复不超过上限。停留当前地点时，关闭面板或整理背包后可继续已选奖励。</p><p>成功前往下一地点后，未领奖励与剩余复原次数作废。</p>',
      '<p>Spent Items and Equipment cannot be restored. Healing cannot exceed maximum HP. While you remain at this location, you can close this panel or organize your backpack and resume claiming the chosen reward.</p><p>Moving to the next location forfeits unclaimed rewards and unused restores.</p>') })}
  </section>`;
}

export function entrySupplyIntroHTML({ count, character, capacity }) {
  return `<section class="ui-design-system ui-node-decision" aria-label="${uiText('入城补给数量与容量', 'Entry Supplies and Capacity')}">
    ${uiDecisionFacts([[uiText('待领补给', 'Supplies to Claim'), uiText(`${count} 张`, String(count))], [uiText('背包', 'Backpack'), capacity]])}
    <p class="ui-decision-note">${uiText(`${character ? `${esc(character)}的职业卡` : '随行职业卡'}，全部领取后才能继续探索。`, 'Claim all starting class cards to continue exploring.')}</p>
    <button type="button" class="ui-action ui-action-primary" data-act="clsEntryReveal">${uiText('查看职业补给', 'Review Class Supplies')} <span aria-hidden="true">→</span></button>
    ${uiDisclosure({ label:uiText('领取说明', 'Claiming Supplies'), content:uiText('<p>放不下的补给保留在入口，可整理背包后继续领取。</p>', '<p>Supplies stay at the entrance until claimed. Organize your backpack to make room.</p>') })}
  </section>`;
}
