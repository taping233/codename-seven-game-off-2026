import { translateGameText, uiText } from './game-language.js';

// Presentation reads settled records only. It never grants, retries or resolves choices.
export const REWARD_RECEIVED = '已入背包';
export const REWARD_FORFEITED = '已永久放弃';

export function rewardCardState(taken, lost, index) {
  return taken.has(index) ? 'received' : lost.has(index) ? 'forfeited' : 'pending';
}

export function rewardProgress(cards, taken, lost) {
  const received = [], pending = [];
  let forfeited = 0;
  cards.forEach((card, index) => {
    const state = rewardCardState(taken, lost, index);
    if (state === 'received') received.push(card);
    else if (state === 'forfeited') forfeited++;
    else pending.push(card);
  });
  return { received, pending, takenCount:received.length, lostCount:forfeited, cardCount:cards.length };
}

export function rewardCardStatus(state, choice = false) {
  return state === 'received'
    ? `${choice ? uiText('✓ 已选择 · ', '✓ Selected · ') : ''}${uiText(REWARD_RECEIVED, 'Added to Backpack')}`
    : state === 'forfeited' ? uiText(REWARD_FORFEITED, 'Permanently Forfeited') : '';
}

export function rewardBoxSummary({ takenCount = 0, lostCount = 0, cardCount = 0, completed = false, choice = false, rule = '' }) {
  if (!takenCount && !lostCount) return completed ? uiText('已结束', 'Ended') : translateGameText(rule);
  const parts = [];
  if (takenCount) parts.push(uiText(`已领取 ${takenCount} 张`, `${takenCount} claimed`));
  if (lostCount) parts.push(choice && takenCount
    ? uiText(`其余 ${lostCount} 张已放弃`, `${lostCount} other cards forfeited`)
    : uiText(`已放弃 ${lostCount} 张`, `${lostCount} forfeited`));
  const remaining = Math.max(0, cardCount - takenCount - lostCount);
  if (!completed && remaining) parts.push(uiText(`剩余 ${remaining} 张待处理`, `${remaining} remaining`));
  return parts.join(' · ');
}
