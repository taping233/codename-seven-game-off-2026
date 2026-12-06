import { esc, escAttr } from '../core/shared.js';
import { translateGameText, uiText } from './game-language.js';
import { choiceArtFor } from './illustrated-node.js';
import '../../css/event-option-state.css';

// Read-only admission: only an explicitly declared entry cost can block entry.
// Confirmation costs and capacity warnings still allow inspecting or organizing.
export function eventOptionState(choice, game) {
  const notes = [];
  let state = 'ready';
  let disabled = false, reason = '', coinShort = false;
  const healthCost = choice.healthCost;
  if (Number.isFinite(healthCost) && healthCost > 0 && Number.isFinite(game.hp)) {
    const remaining = game.hp - healthCost;
    state = remaining <= 0 ? 'lethal' : 'cost';
    notes.push(remaining <= 0
      ? uiText(`会致死：当前 ${game.hp} 生命，失去 ${healthCost} 点生命`, `Lethal: lose ${healthCost} HP with ${game.hp} HP left`)
      : uiText(`失去 ${healthCost} 点生命后剩余 ${remaining}`, `Lose ${healthCost} HP, leaving ${remaining} HP`));
  }
  if (choice.healthCostRange && Number.isFinite(game.hp)) {
    const [min, max] = choice.healthCostRange;
    const remaining = game.hp - max;
    state = remaining <= 0 ? 'lethal' : 'cost';
    if (remaining <= 0) {
      notes.push(game.hp <= min
        ? uiText(`会致死：当前 ${game.hp} 生命`, `Lethal at ${game.hp} HP`)
        : uiText(`可能致死：当前 ${game.hp} 生命`, `Could be lethal at ${game.hp} HP`));
    } else notes.push(uiText(`结算后剩余 ${remaining}–${game.hp - min} 点生命`, `Leaves ${remaining}–${game.hp - min} HP`));
  }
  const coinCost = choice.coinCost;
  if (Number.isFinite(coinCost) && coinCost > 0 && Number.isFinite(game.coins)) {
    if (game.coins < coinCost) {
      if (state !== 'lethal') state = 'limited';
      coinShort = true;
      const shortage = uiText(`金币不足：还差 ${coinCost - game.coins} 币（当前 ${game.coins}）`,
        `Need ${coinCost - game.coins} more Gold (have ${game.coins})`);
      notes.push(shortage);
      if (choice.costTiming === 'entry') { disabled = true; reason = shortage; }
    } else notes.push(uiText(`支付 ${coinCost} 币后剩余 ${game.coins - coinCost}`, `Pay ${coinCost} Gold, leaving ${game.coins - coinCost}`));
  }
  if (choice.capacityCard && typeof choice.canRun === 'function') {
    const fits = choice.canRun();
    if (!fits && state !== 'lethal') state = 'limited';
    notes.push(fits ? uiText('背包可容纳本次奖励', 'The reward fits in your backpack')
      : uiText('当前背包装不下，选择后可整理背包', 'Backpack full. You can make room after choosing.'));
  }
  const stateLabel = disabled || state === 'limited' && coinShort ? '金币不足'
    : { ready:'可选择', cost:'有代价', limited:'需整理', lethal:'致命风险' }[state];
  return { state, note: notes.join(uiText('；', '; ')), disabled, reason, stateLabel: translateGameText(stateLabel) };
}

export function eventOptionHTML(choice, index, game) {
  const { state, note, disabled, reason, stateLabel } = eventOptionState(choice, game);
  // Keep one detail span so the existing selection summary includes the live warning.
  const detail = [translateGameText(choice.detail), note].filter(Boolean).join(uiText('；', '; '));
  return `<button type="button" class="evt-opt ${escAttr(choice.tone || '')}" data-act="evtChoice" data-i="${index}" data-option-state="${state}" data-choice-art="${choiceArtFor(`${choice.label} ${choice.detail || ''}`)}"${disabled ? ` disabled aria-disabled="true" title="${escAttr(reason)}"` : ''}><span class="evt-opt-index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span><span class="evt-opt-copy"><b>${esc(translateGameText(choice.label))}</b>${detail ? `<span class="evt-opt-detail">${esc(detail)}</span>` : ''}</span><span class="evt-opt-state">${stateLabel}</span></button>`;
}
