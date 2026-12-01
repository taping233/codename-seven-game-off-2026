import { storeGet, storeSet } from '../core/storage.js';

// Guide preferences follow the save slot independently of inventory and run transactions.
const fallback = new Map();
export const guidePreferenceEvent = 'sdt-run-guide-preference';
const valid = slot => Number.isInteger(slot) && slot > 0;
const key = slot => `sdt-run-guide-v1-slot${slot}`;

export function runGuideEnabled(slot) {
  if (!valid(slot)) return false;
  return (fallback.get(slot) ?? storeGet(key(slot))) !== 'off';
}

export function setRunGuideEnabled(slot, enabled, doc = document) {
  if (!valid(slot)) return;
  const value = enabled ? 'on' : 'off';
  if (storeSet(key(slot), value)) fallback.delete(slot);
  else fallback.set(slot, value);
  doc.dispatchEvent(new CustomEvent(guidePreferenceEvent, {detail:slot}));
}
