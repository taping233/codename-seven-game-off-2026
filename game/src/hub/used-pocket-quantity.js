import { planCountCredit, planCountDebit } from '../core/stack-count-arithmetic.js';
import { sameStoredCard } from './stored-card-identity.js';

/** Preserve ordered legacy addition while exactly displaying finite Number integers. */
export function summarizePocketCounts(pocket, readCount = entry => entry.count) {
  let exact = 0n;
  let allIntegers = true;
  const value = pocket.reduce((total, entry) => {
    const operand = readCount(entry);
    const next = total + operand;
    if (allIntegers) {
      if (typeof operand === 'number' && Number.isFinite(operand) && Number.isInteger(operand)) {
        exact += BigInt(operand);
      } else {
        allIntegers = false;
      }
    }
    return next;
  }, 0);
  let display = value;
  if (allIntegers) {
    display = exact >= BigInt(Number.MIN_SAFE_INTEGER) && exact <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(exact) : exact.toString();
  }
  return { value, display };
}

function rawQuantityGroupId(entry) {
  if (!entry || typeof entry !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(entry, 'quantityGroupId');
  return descriptor?.enumerable && Object.hasOwn(descriptor, 'value') && typeof descriptor.value === 'string'
    ? descriptor.value : undefined;
}

function quantityGroupId(entry) {
  const value = rawQuantityGroupId(entry);
  return typeof value === 'string' && /^pq1:[1-9][0-9]*$/.exec(value)?.[0] === value
    ? value : undefined;
}

function allocateQuantityGroupId(pocket) {
  const occupied = new Set(pocket.map(rawQuantityGroupId));
  let serial = 1n;
  while (occupied.has(`pq1:${serial}`)) serial += 1n;
  return `pq1:${serial}`;
}

/** @returns {{ok:true,next:number}|{ok:false,reason:'inexact-count-credit'}} */
function planEntryCredit(entry) {
  let count = entry.count;
  let beforeNumber;
  try {
    beforeNumber = count++;
  } catch {
    return { ok: false, reason: 'inexact-count-credit' };
  }
  return planCountCredit(beforeNumber);
}

/** Preserve one incoming source card, using Number segments when required. */
export function appendUsedPocketCard(pocket, card) {
  const target = pocket.find(entry => sameStoredCard(entry, { card }));
  if (!target) {
    pocket.push({ card: { ...card }, count: 1 });
    return;
  }
  const plan = planEntryCredit(target);
  if (plan.ok) {
    target.count = plan.next;
    return;
  }
  let groupId = quantityGroupId(target);
  if (groupId) {
    for (const entry of pocket) {
      if (entry === target || quantityGroupId(entry) !== groupId || !sameStoredCard(entry, target)) continue;
      const segmentPlan = planEntryCredit(entry);
      if (segmentPlan.ok) {
        entry.count = segmentPlan.next;
        return;
      }
    }
  } else {
    groupId = allocateQuantityGroupId(pocket);
    Object.defineProperty(target, 'quantityGroupId', {
      value: groupId, enumerable: true, configurable: true, writable: true,
    });
  }
  pocket.push({ card: { ...card }, count: 1, quantityGroupId: groupId });
}

/** @returns {{ok:true,next:number}|{ok:false,reason:'unrestorable-entry'|'inexact-count-debit'}} */
export function planPocketRestore(entry) {
  if (!entry?.card) return { ok: false, reason: 'unrestorable-entry' };
  const rawCount = entry.count;
  let beforeNumber;
  try {
    beforeNumber = +rawCount;
  } catch {
    return { ok: false, reason: 'unrestorable-entry' };
  }
  if (!Number.isFinite(beforeNumber) || beforeNumber <= 0) {
    return { ok: false, reason: 'unrestorable-entry' };
  }
  return planCountDebit(beforeNumber, 1);
}

/** Project one restorable member per logical source, in first-source order.
 * Both eligibility callbacks receive the actual pocket entry.
 */
export function projectPocketRestoreCandidates(pocket, { isRestorable, canReceive }) {
  const groups = [];
  const groupsById = new Map();
  for (const entry of pocket) {
    const groupId = quantityGroupId(entry);
    const bucket = groupsById.get(groupId);
    const group = bucket?.find(candidate => sameStoredCard(candidate.entries[0], entry));
    if (group) group.entries.push(entry);
    else {
      const nextGroup = { groupId, entries: [entry] };
      groups.push(nextGroup);
      if (groupId) {
        if (bucket) bucket.push(nextGroup);
        else groupsById.set(groupId, [nextGroup]);
      }
    }
  }
  const candidates = [];
  for (const group of groups) {
    for (const entry of group.entries) {
      const plan = planPocketRestore(entry);
      if (!plan.ok || !isRestorable(entry) || !canReceive(entry)) continue;
      candidates.push({ entry, next: plan.next });
      break;
    }
  }
  return candidates;
}
