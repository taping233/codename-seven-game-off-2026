const record = value => value !== null && typeof value === 'object' &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const ARRAY_COERCION_KEYS = [Symbol.toPrimitive, 'toString', 'valueOf', 'join'];

// Inspect ordinary saved data without invoking custom coercion or accessors.
// Array NaN becomes inert text during coercion; a root numeric NaN is invalid.
function hasNonFiniteStoredCount(count) {
  if (typeof count === 'number') return !Number.isFinite(count);
  const visited = new Set();
  while (Array.isArray(count)) {
    if (Object.getPrototypeOf(count) !== Array.prototype || visited.has(count) ||
        ARRAY_COERCION_KEYS.some(key => Object.hasOwn(count, key))) return false;
    visited.add(count);
    const length = Object.getOwnPropertyDescriptor(count, 'length');
    if (length?.value !== 1) return false;
    const first = Object.getOwnPropertyDescriptor(count, '0');
    if (!first || !Object.hasOwn(first, 'value')) return false;
    count = first.value;
  }
  const number = typeof count === 'string' ? Number(count) : count;
  return number === Infinity || number === -Infinity;
}

// Callers name one collection and retain ownership of their error contract.
export function findNonFiniteStoredCountPath(data, collection) {
  const stored = Object.getOwnPropertyDescriptor(data, collection);
  if (!stored || !Object.hasOwn(stored, 'value') || !Array.isArray(stored.value)) return null;
  const entries = stored.value;
  for (let index = 0; index < entries.length; index++) {
    const slot = Object.getOwnPropertyDescriptor(entries, String(index));
    if (!slot || !Object.hasOwn(slot, 'value') || !record(slot.value)) continue;
    const count = Object.getOwnPropertyDescriptor(slot.value, 'count');
    if (count?.enumerable && Object.hasOwn(count, 'value') && hasNonFiniteStoredCount(count.value)) {
      return `${collection}[${index}].count`;
    }
  }
  return null;
}
