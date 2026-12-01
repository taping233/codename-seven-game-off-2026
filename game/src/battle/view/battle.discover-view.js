import { discoveryActionsHTML } from '../../ui/discovery-selection.js';
import { esc, escAttr } from '../../core/shared.js';
import '../../../css/battle-discover.css';

// Presentation only. Candidate identity, order and selection effects stay in the battle flow.
export function battleDiscoverBodyHTML({ candidates, cardHTML, action, remaining, source = '', note = '', modifiers = [], pageToken = '', revealMs = 350 }) {
  const elapsed = 350 - Math.max(0, Math.min(350, Number(revealMs) || 0));
  const options = candidates.map(({ card, sourceNote = '', equipmentNote = '', infusionNote = '' }, index) => `
    <div class="battle-discover-slot" style="--discover-reveal-delay:${Math.min(index, 4) * 15 - elapsed}ms"><button type="button" class="bt-card battle-discover-card" data-act="btDiscover" data-i="${index}" data-discover-page="${escAttr(pageToken)}" data-cancel="false"
      aria-label="${escAttr([card.name, action, sourceNote, infusionNote, equipmentNote].filter(Boolean).join('，'))}">
      ${cardHTML(card, 'lg')}
    </button><div class="battle-discover-comparison"><span class="battle-discover-candidate-name">${esc(card.name)}</span>${sourceNote ? `<span>${esc(sourceNote)}</span>` : ''}${equipmentNote ? `<span>${esc(equipmentNote)}</span>` : ''}${infusionNote ? `<span class="battle-discover-critical">${esc(infusionNote.startsWith('未注能') ? '未注能' : infusionNote)}</span>${infusionNote.startsWith('未注能，') ? `<span>${esc(infusionNote.slice(4))}</span>` : ''}` : ''}</div></div>`).join('');
  const context = [action, source, note.replace(/。$/, ''), ...modifiers, `还需发现 ${remaining} 次`].filter(Boolean).join('。');
  return `<p class="ov-stats battle-discover-summary"><strong class="battle-discover-action">${esc(action)}</strong><span class="battle-discover-context">${source ? `<span>${esc(source)}</span>` : ''}<span>还需发现 ${remaining} 次</span></span></p>
    <section class="battle-discover-panel" data-battle-discover data-discover-page="${escAttr(pageToken)}" aria-label="${escAttr(context)}">
      <div class="battle-discover-brief">${note ? `<p>${esc(note)}</p>` : ''}${modifiers.length ? `<p>${modifiers.map(esc).join(' · ')}</p>` : ''}<p class="battle-discover-instruction">选中卡牌后确认，确认前可改选。</p></div>
      <div class="bt-hand battle-discover-options" data-selection-scroll role="group" aria-label="${escAttr(action)}">${options}</div>
    </section>${discoveryActionsHTML({ confirmAct:'btDiscoverConfirm', cancelAct:'btDiscoverCancel' })}`;
}
