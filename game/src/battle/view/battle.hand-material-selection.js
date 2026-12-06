import { uiText } from '../../ui/game-language.js';
// In-place hand-selection draft. Only pickHandSelect applies the chosen effect.
import { cardInstanceUidKey } from '../../ui/card-instance-dom-identity.js';
export const isHandMaterialSelection = snapshot => !!snapshot?.handSelecting;
const faceKey = card => JSON.stringify(card);
const identity = snapshot => {
  const state = snapshot?.handSelecting;
  return isHandMaterialSelection(snapshot) ? JSON.stringify([snapshot.battleToken, state.selectionId,
    state.act, state.payment?.uid == null ? null : cardInstanceUidKey(state.payment.uid), state.srcCard?.id ?? null]) : null;
};
const progress = state => JSON.stringify([state.n, (state.selectedUids || []).map(cardInstanceUidKey)]);

function selectionFor(state, owner) {
  const uid = state.act === 'payment' ? state.payment.uid : `hand-material-source:${owner.serial}`;
  // Free plays resolve one at a time, allowing each card's nested choices to finish.
  const need = state.act === 'play' ? 1 : state.n;
  const card = state.payment?.card || state.srcCard || {
    id:'hand-material-effect', name:state.sourceCardName || uiText("消耗手牌", "Consume Cards"), type:'武术', cost:0, desc:uiText("选择手牌消耗", "Choose cards to consume"),
  };
  return { uid, card, need, picked:[...owner.picked.keys()], selectionId:owner.serial, targetIndex:null };
}

export function createHandMaterialSelection({ getSnapshot, commands, findCard, requestRender }) {
  let draft = null, serial = 0, submitting = false;
  function project(snapshot) {
    const key = identity(snapshot), state = snapshot?.handSelecting;
    if (!key) { if (!submitting) draft = null; return null; }
    if (submitting) return null;
    const currentProgress = progress(state);
    if (!draft || draft.key !== key || draft.progress !== currentProgress) {
      draft = { key, progress:currentProgress, serial: ++serial, picked: new Map() };
    }
    const owner = draft;
    const selection = selectionFor(state, owner);
    const { need } = selection;
    const hand = new Set(snapshot.hand);
    const candidates = new Set(state.candidateUids || []);
    const live = new Map([...new Set([...candidates, ...owner.picked.keys()])]
      .map(uid => [uid, hand.has(uid) ? findCard(uid) : null]));
    const reason = uid => !candidates.has(uid) || !live.get(uid)
      ? uiText("这张牌已不在当前可选手牌中", "This card is no longer eligible")
      : owner.picked.has(uid) && owner.picked.get(uid).face !== faceKey(live.get(uid).card)
        ? uiText("卡牌已变化，请撤回后重新选择", "The card changed. Deselect it and choose again.") : '';
    const entries = [...live].map(([uid, entry]) => entry || owner.picked.get(uid)?.entry).filter(Boolean);
    const isCurrent = now => !submitting && draft === owner && identity(now) === owner.key
      && progress(now.handSelecting) === owner.progress;
    const current = now => isCurrent(now) ? selectionFor(now.handSelecting, owner) : null;
    const toggle = uid => {
      const now = getSnapshot();
      if (!isCurrent(now)) return;
      if (owner.picked.has(uid)) owner.picked.delete(uid);
      else {
        const entry = findCard(uid);
        if (!entry || !now.handSelecting.candidateUids?.includes(uid) || !now.hand.includes(uid)
          || owner.picked.size >= need) return;
        owner.picked.set(uid, { entry, face:faceKey(entry.card) });
      }
      requestRender();
    };
    const confirm = () => {
      const now = getSnapshot();
      if (!isCurrent(now) || owner.picked.size !== need) return;
      const uids = [...owner.picked.keys()];
      const sameCard = uid => {
        const liveEntry = findCard(uid);
        return liveEntry && owner.picked.get(uid).face === faceKey(liveEntry.card);
      };
      if (uids.some(uid => !now.handSelecting.candidateUids?.includes(uid) || !now.hand.includes(uid) || !sameCard(uid))) {
        requestRender(); return;
      }
      submitting = true;
      try {
        for (let i = 0; i < uids.length; i++) {
          const active = getSnapshot();
          if (identity(active) !== owner.key || active.handSelecting.n !== now.handSelecting.n - i
            || !['player', 'targeting'].includes(active.phase)
            || !active.handSelecting.candidateUids?.includes(uids[i]) || !sameCard(uids[i])) break;
          commands.pickHandSelect(uids[i]);
        }
      } finally { submitting = false; if (draft === owner) draft = null; requestRender(); }
    };
    const cancel = () => {
      const now = getSnapshot();
      if (!isCurrent(now) || now.handSelecting.canCancel !== true) return false;
      draft = null; commands.skipHandSelect(); requestRender(); return true;
    };
    return { selection, entries, reason, isCurrent, current, toggle, confirm, cancel,
      canCancel:state.canCancel === true, canConfirm:selection.picked.length === selection.need && !selection.picked.some(reason),
      label:({ payment:uiText("选择消耗代价", "Choose Cards to Pay the Cost"), consume:uiText("选择消耗手牌", "Choose Cards to Consume"), play:uiText("选择免费施放的手牌", "Choose Cards to Play for Free"), copy:uiText("选择复制的手牌", "Choose Cards to Copy"), zero:uiText("选择变为零费的手牌", "Choose Cards to Make Free") })[state.act] || uiText("选择手牌", "Select Cards"), confirmLabel:uiText("确定", "Confirm") };
  }
  return { project, isSubmitting:() => submitting };
}
