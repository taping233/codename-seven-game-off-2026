import { readConsumedPile } from '../bag/battle.consumed-pile.js';
import { uiText } from '../../ui/game-language.js';
export const battleConsumedLabel = () => uiText('消耗牌堆', 'Consumed Pile');
export const consumedPileUids = snapshot => snapshot.consumedPile || readConsumedPile(snapshot);

/* 牌堆视图适配：只负责牌堆徽标 HTML，不参与牌堆逻辑。 */

function renderPileBadge({ className = '', dataAct = '', title = '', count = 0, cardBackHTML = '', suffix = '', cap = '' }, escAttr) {
  const safeTitle = typeof escAttr === 'function' ? escAttr(title) : title;
  // 数量附带牌堆名称；旧动作名仅用于兼容现有点击入口。
  const tag = dataAct ? 'button' : 'span';
  return `<${tag}${dataAct ? ` type="button" data-act="${dataAct}" aria-label="${safeTitle}"` : ''} class="bt-pile${className ? ` ${className}` : ''}"><span class="bt-pilecard" aria-hidden="true">${cardBackHTML}</span>${suffix}<b>${count}</b>${cap ? `<i class="bt-pile-cap">${cap}</i>` : ''}</${tag}>`;
}

function renderCombatPiles({ mode, drawCount, graveCount, pileTip, cardBackHTML, escAttr }) {
  const drawLabel = uiText('牌库', 'Draw Pile');
  const consumedLabel = battleConsumedLabel();
  const drawTitle = mode === 'boss'
    ? uiText(`牌库：${pileTip(drawCount)}（点击查看）`, `Draw Pile: ${drawCount.length} cards. Select to inspect.`)
    : uiText(`牌库：${drawCount.length} 张（仅抽牌效果取牌，回合开始不抽牌；点击查看）`, `Draw Pile: ${drawCount.length} cards. Only card effects draw from this deck. Select to inspect.`);
  const consumedTitle = uiText(`${consumedLabel}：${pileTip(graveCount)}（不自动洗回，仅由卡牌效果取回；点击查看）`,
    `${consumedLabel}: ${graveCount.length} cards. Only card effects retrieve these cards. Select to inspect.`);
  const draw = renderPileBadge({ className:'clickable', dataAct:'btDeck', title:drawTitle, count:drawCount.length, cardBackHTML, cap:drawLabel }, escAttr);
  const grave = renderPileBadge({ className:'clickable', dataAct:'btGrave', title:consumedTitle, count:graveCount.length, cardBackHTML:`<span class="down">${cardBackHTML}</span>`, suffix:'[[icon:consumed-pile]] ', cap:consumedLabel }, escAttr);
  return { draw, rest:grave };
}

export { renderCombatPiles };
