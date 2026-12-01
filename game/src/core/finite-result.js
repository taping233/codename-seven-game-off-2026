const finiteResultErrors = new WeakSet();

/** @param {unknown} value @param {string} field @returns {number} */
export function requireFiniteResult(value, field) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const error = typeof value === 'number'
    ? new RangeError(`${field} must be finite`) : new TypeError(`${field} must be a number`);
  finiteResultErrors.add(error);
  throw error;
}

/** Only failures created by this module carry this identity.
 * @param {unknown} error
 */
export function isFiniteResultError(error) {
  return error !== null && typeof error === 'object' && finiteResultErrors.has(error);
}
