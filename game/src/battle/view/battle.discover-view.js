import { uiText, translateGameText } from '../../ui/game-language.js';
import { displayCardName } from '../../cards/card-language.js';
import { battleText } from './battle-language.js';
import { discoveryActionsHTML } from '../../ui/discovery-selection.js';
import { esc, escAttr } from '../../core/shared.js';
import '../../../css/battle-discover.css';

// Presentation only. Candidate identity, order and selection effects stay in the battle flow.
export function battleDiscoverBodyHTML({ candidates, cardHTML, action, remaining, source = '', note = '', modifiers = [], pageToken = '', revealMs = 350 }) {
  const elapsed = 350 - Math.max(0, Math.min(350, Number(revealMs) || 0));
  const remainingLabel = uiText(`还需发现 ${remaining} 次`, `${remaining} more discoveries`);
  const options = candidates.map(({ card, sourceNote = '', equipmentNote = '', infusionNote = '' }, index) => {
    const name = displayCardName(card);
    const uninfused = infusionNote.startsWith('未注能');
    const infusionLabel = uninfused ? uiText('未注能', 'Uninfused') : translateGameText(infusionNote);
    const infusionDetail = infusionNote.startsWith('未注能，') ? battleText(infusionNote.slice(4)) : '';
    return `
    <div class="battle-discover-slot" style="--discover-reveal-delay:${Math.min(index, 4) * 15 - elapsed}ms"><button type="button" class="bt-card battle-discover-card" data-act="btDiscover" data-i="${index}" data-discover-page="${escAttr(pageToken)}" data-cancel="false"
      aria-label="${escAttr([name, action, sourceNote, infusionLabel, infusionDetail, equipmentNote].filter(Boolean).join(uiText('，', ', ')))}">
      ${cardHTML(card, 'lg')}
    </button><div class="battle-discover-comparison"><span class="battle-discover-candidate-name">${esc(name)}</span>${sourceNote ? `<span>${esc(sourceNote)}</span>` : ''}${equipmentNote ? `<span>${esc(equipmentNote)}</span>` : ''}${infusionLabel ? `<span class="battle-discover-critical">${esc(infusionLabel)}</span>` : ''}${infusionDetail ? `<span>${esc(infusionDetail)}</span>` : ''}</div></div>`;
  }).join('');
  const context = [action, source, note.replace(/[。.]$/, ''), ...modifiers, remainingLabel].filter(Boolean).join(uiText('。', '. '));
  return `<p class="ov-stats battle-discover-summary"><strong class="battle-discover-action">${esc(action)}</strong><span class="battle-discover-context">${source ? `<span>${esc(source)}</span>` : ''}<span>${remainingLabel}</span></span></p>
    <section class="battle-discover-panel" data-battle-discover data-discover-page="${escAttr(pageToken)}" aria-label="${escAttr(context)}">
      <div class="battle-discover-brief">${note ? `<p>${esc(note)}</p>` : ''}${modifiers.length ? `<p>${modifiers.map(esc).join(' · ')}</p>` : ''}<p class="battle-discover-instruction">${uiText("选中卡牌后确认，确认前可改选。", "Select a card and confirm. You can change your choice before confirming.")}</p></div>
      <div class="bt-hand battle-discover-options" data-selection-scroll role="group" aria-label="${escAttr(action)}">${options}</div>
    </section>${discoveryActionsHTML({ confirmAct:'btDiscoverConfirm', cancelAct:'btDiscoverCancel', cancelLabel:uiText('取消', 'Cancel'), confirmLabel:uiText('确认', 'Confirm') })}`;
}
