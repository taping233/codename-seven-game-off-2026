import { uiText } from '../../ui/game-language.js';
import { cardInstanceUidKey } from '../../ui/card-instance-dom-identity.js';
import { displayCardName } from '../../cards/card-language.js';
import { battleText } from './battle-language.js';
// Presentation identity only. Commands remain authoritative for eligibility,
// target rules, material costs and submission; this module never spends resources.
export function selectionState(snapshot, { clickUid = null, findCard = /** @type {(uid: string | number) => {card?: {name?: string}} | null} */ (() => null) } = {}) {
  if (!snapshot) return null;
  if (snapshot.infusing) return { kind:'infusion', uid:snapshot.infusing.uid, name:snapshot.infusing.card ? displayCardName(snapshot.infusing.card) : '', detail:uiText("选择材料，确认后才消耗", "Choose the materials. They are consumed when you confirm.") };
  if (snapshot.pendingTarget) {
    const target = snapshot.pendingTarget;
    return { kind:'card', uid:target.uid, name:target.card ? displayCardName(target.card) : '', step:target.excludedTargetIndex,
      selectionId:target.selectionId, canReturnToInfusion:!!target.fuelUids?.length,
      detail:battleText((target.hint || uiText("继续选择高亮目标", "Select a highlighted target")).replace(/\s*·\s*Esc 取消$/, '')) };
  }
  if (snapshot.pendingItem) return { kind:'item', uid:snapshot.pendingItem.uid, name:snapshot.pendingItem.card ? displayCardName(snapshot.pendingItem.card) : '', detail:uiText("点击一名敌人使用，或直接拖到敌人身上", "Select an enemy or drag the item onto one") };
  if (snapshot.slamPending || snapshot.dartPending) return { kind:snapshot.slamPending ? 'slam' : 'dart', detail:uiText("点击高亮敌人确认目标", "Select a highlighted enemy to confirm") };
  if (clickUid != null && snapshot.hand?.includes(clickUid)) {
    const card = findCard(clickUid)?.card;
    return { kind:'click', uid:clickUid, name:card ? displayCardName(card) : '', detail:uiText("点击高亮目标确认使用", "Select a highlighted target to use the card") };
  }
  return null;
}

export function selectionKey(snapshot, selection) {
  return selection ? JSON.stringify([snapshot.battleToken, selection.kind, selection.uid == null ? null : cardInstanceUidKey(selection.uid), selection.step ?? null, selection.selectionId ?? null]) : '';
}

export function cancelSelection({ snapshot, commands, hasAim = false, clickUid = null,
  clearAim = () => {}, clearClick = /** @type {(options: {restoreFocus: boolean}) => void} */ (() => {}), clearFeedback = () => {}, restoreFocus = false }) {
  const pending = snapshot.pendingTarget || snapshot.pendingItem || snapshot.slamPending || snapshot.dartPending;
  if (!hasAim && clickUid == null && !pending && !snapshot.infusing) return false;
  if (hasAim) clearAim();
  if (clickUid != null) clearClick({ restoreFocus });
  if (pending) commands.cancelPendingTarget();
  if (snapshot.infusing) commands.cancelInfusion();
  clearFeedback();
  return true;
}

// Target selection uses battlefield highlighting and existing keyboard cancellation.
// Remove any previously mounted strip during a live update; never create a replacement.
export function syncSelectionPrompt(stage, ..._options) {
  void _options; // Preserve the existing renderer call signature during live updates.
  stage?.querySelectorAll('[data-selection-prompt]').forEach(bar => bar.remove());
}
