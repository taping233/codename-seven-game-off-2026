// Compare persisted card snapshots without depending on object-key order.
/** @param {unknown} left @param {unknown} right @returns {boolean} */
export function sameCardSnapshot(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key =>
    Object.prototype.hasOwnProperty.call(right, key) && sameCardSnapshot(Reflect.get(left, key), Reflect.get(right, key)));
}
