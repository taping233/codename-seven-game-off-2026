import { uiText } from '../../ui/game-language.js';
import { esc, escAttr } from '../../core/shared.js';
import { displayCardName } from '../../cards/card-language.js';
import { battleText } from './battle-language.js';
export { battlePileBodyHTML } from './battle.pile-view.js';

export const cardIdentityKey = card => card?.id ? `id:${card.id}` : `legacy:${card?.name || ''}|${card?.type || ''}|${card?.desc || ''}`;

export function battleChoiceBodyHTML(choosing) {
  const optionCount = uiText(`${choosing.options.length} 项可选`, `${choosing.options.length} options`);
  return `<p class="ov-stats battle-task-summary"><span>${uiText('选择 <b>1</b> 项效果', 'Choose <b>1</b> effect')}</span><span class="battle-task-progress">${optionCount}</span></p>
    <section data-decision-content="choice"><p class="battle-decision-source">${uiText('来自', 'From')} <b>${esc(battleText(choosing.cardName))}</b></p>
    <div class="ov-btns choice-list">${choosing.options.map((text,i) => `<button type="button" class="ov-btn choice-opt" data-act="btChoicePick" data-i="${i}" data-cancel="false"><span class="battle-option-index">${String(i+1).padStart(2,'0')}</span><span class="battle-option-text">${esc(battleText(text))}</span><span class="battle-option-action">${uiText("选择此项", "Choose This Option")} <span aria-hidden="true">→</span></span></button>`).join('')}</div>
    <p class="battle-decision-guidance">${uiText("选中后立即结算该项效果。", "Choosing an option resolves its effect immediately.")}</p></section>`;
}

export function battleHandSelectBodyHTML({ pool, handSelecting, cardHTML }) {
  const payment = handSelecting.act === 'payment';
  const canCancel = handSelecting.canCancel ?? !handSelecting.mandatory;
  const action = {play:uiText("免费施放", "Play for Free"), copy:uiText("复制，保留原牌", "Copy and keep the original"), zero:uiText("下回合变为 0 费，保留原牌", "Keep the original and set its cost to 0 next turn"), payment:uiText("消耗手牌支付代价", "Consume cards to pay the cost")}[handSelecting.act] || uiText("消耗", "Consume");
  const selected = handSelecting.selectedUids?.length || 0;
  const source = payment && handSelecting.payment?.card ? displayCardName(handSelecting.payment.card) : battleText(handSelecting.sourceCardName);
  // 2026-10-21 老板反馈 #7：同名候选合并为一张展示（尾挂 ×N），每次点击仍消耗
  // 一个实际 UID；重渲染后剩余同名副本以 ×(N-1) 继续显示。查看详情沿用组内
  // 首张在原 pool 中的下标，检查器的 cards 映射（pool.map(card)）保持不变。
  const groups = new Map();
  pool.forEach((entry, index) => {
    const key = cardIdentityKey(entry.card);
    const hit = groups.get(key);
    if (hit) hit.count += 1;
    else groups.set(key, { entry, index, count: 1 });
  });
  const grid = [...groups.entries()].map(([key, { entry, index, count }]) => {
    const name = displayCardName(entry.card);
    const copies = count > 1 ? uiText(`，同名 ${count} 张`, `, ${count} copies`) : '';
    const select = uiText(`选择 ${name}`, `Choose ${name}`) + copies;
    const inspect = uiText(`查看 ${name} 详情`, `View ${name} details`);
    return `<div class="battle-select-slot"><button type="button" class="bt-card" data-act="btPickHand" data-uid="${escAttr(entry.uid)}"${typeof entry.uid === 'number' ? ' data-uid-kind="number"' : ''} data-card-key="${escAttr(key)}" data-cancel="false" aria-label="${escAttr(select)}">${cardHTML(entry.card,'lg')}${count > 1 ? `<span class="bt-count">×${count}</span>` : ''}<span class="battle-card-action">${uiText("选择此牌", "Choose Card")}</span></button><button type="button" class="battle-card-inspect" data-act="btDecisionInspect" data-i="${index}" data-card-key="${escAttr(key)}" data-cancel="false" aria-label="${escAttr(inspect)}">${uiText("查看详情", "View Details")}</button></div>`;
  }).join('');
  const type = handSelecting.type ? uiText(` ${esc(handSelecting.type)}`, ` (${esc(battleText(handSelecting.type))})`) : '';
  const progress = payment ? uiText(`已选 ${selected} 张`, `${selected} selected`) : action;
  const sourceLabel = source ? `${uiText('来自', 'From')} <b>${esc(source)}</b>` : uiText('从当前手牌中选择', 'Choose from your current hand');
  return `<p class="ov-stats battle-task-summary"><span>${uiText(`还需选择 <b>${handSelecting.n}</b> 张${type}`, `Select <b>${handSelecting.n}</b> more cards${type}`)}</span><span class="battle-task-progress">${progress}</span></p>
    <section data-decision-content="hand-select"><p class="battle-decision-source">${sourceLabel}${payment ? ` · ${action}` : ''}</p>
    <div class="bt-hand battle-select-grid" data-selection-scroll>${grid || uiText("<p class=\"ov-empty\">手牌中没有符合条件的卡牌</p>", "<p class=\"ov-empty\">No eligible cards in your hand</p>")}</div>
    <p class="battle-decision-guidance">${payment ? uiText("选满后消耗所选手牌。本次打出的牌不能用于支付。", "The selected cards are consumed when the required number is reached. The card you played cannot pay this cost.") : uiText("选满后继续结算。", "Resolution continues once you select the required number.")}</p></section>
    ${canCancel ? uiText("<p class=\"ov-note\"><button class=\"ov-btn ghost\" data-act=\"btPickHandSkip\" data-cancel=\"default\">跳过该效果</button></p>", "<p class=\"ov-note\"><button class=\"ov-btn ghost\" data-act=\"btPickHandSkip\" data-cancel=\"default\">Skip This Effect</button></p>") : ''}`;
}

/** @param {{act?: unknown, fromDeckBottom?: unknown, isBoss?: boolean}} options */
export function battleDiscoverLifecycleNote({ act, fromDeckBottom }) {
  if (act === 'pouch') return uiText("取出后立即免费施放，背包中的原牌随之消耗。", "Play it for free immediately and consume the original from your backpack.");
  const origin = fromDeckBottom ? uiText("获得所选牌库底卡牌的本场副本", "Gain a temporary copy of the selected card from the bottom of the deck") : uiText("本场生成", "Created for this battle");
  return uiText(`${origin}。使用或消耗后进入消耗牌堆，只能通过卡牌效果取回。未用的临时卡牌会在战后消失。`,
    `${origin}. Played or consumed cards enter the Spent Pile and can only be retrieved by card effects. Unused temporary cards disappear after battle.`);
}
