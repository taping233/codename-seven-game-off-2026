import { explorationReceiptHTML } from './exploration-loot-view.js';
import '../../css/reward-completion-receipt.css';
import { showRewardResultFeedback } from './card-result-feedback.js';

// Caller supplies only cards already granted successfully. This never grants or retries.
/** @param {HTMLElement} stage @param {{id?: string, name?: string}[]} cards @param {{mode?: string, token?: unknown, sceneSelector?: string, isCurrent?:()=>boolean}} [options] */
export function showRewardCardFeedback(stage, cards, { mode = 'chest', token,
  sceneSelector = '.reward-replica,.cqo-overview', isCurrent = () => true } = {}) {
  if (!cards?.length || !isCurrent()) return;
  const groups = new Map();
  for (const card of cards) {
    if (!card?.name) continue;
    const key = card.id || card.name;
    const item = groups.get(key);
    if (item) item.count++;
    else groups.set(key, { name:card.name, card:{ ...card }, count:1 });
  }
  showRewardResultFeedback(stage, [...groups.values()], { mode, token, sceneSelector, isCurrent });
}

// Non-modal acknowledgment after a completed reward queue has returned control.
// It never grants, delays continuation, or captures input.
let receipt = null, receiptTimer = null;
export function clearRewardCompletionReceipt() {
  clearTimeout(receiptTimer); receiptTimer = null;
  receipt?.remove(); receipt = null;
}
export function showRewardCompletionReceipt(cards) {
  clearRewardCompletionReceipt();
  const names = cards?.map(card => card?.name).filter(Boolean);
  if (!names?.length) return;
  const currentReceipt = document.createElement('aside');
  receipt = currentReceipt;
  currentReceipt.className = 'reward-completion-receipt exploration-receipt';
  currentReceipt.setAttribute('role', 'status'); currentReceipt.setAttribute('aria-live', 'polite');
  currentReceipt.innerHTML = explorationReceiptHTML(cards);
  document.body.append(currentReceipt);
  receiptTimer = setTimeout(() => { if (receipt === currentReceipt) clearRewardCompletionReceipt(); }, 1800);
}
document.addEventListener('sdt-overlay-mode', clearRewardCompletionReceipt);
if (import.meta.hot) import.meta.hot.dispose(() => {
  clearRewardCompletionReceipt();
  document.removeEventListener('sdt-overlay-mode', clearRewardCompletionReceipt);
});
