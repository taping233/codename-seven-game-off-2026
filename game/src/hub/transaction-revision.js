// @ts-check
/** @param {unknown} value @returns {value is number} */
export function isStoredRevision(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** @param {unknown} value @returns {number|null} */
export function nextRevision(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER
    ? value + 1 : null;
}

/** Read the persisted base revision, including legacy saves without metadata. */
export function metadataRevision(value) {
  if (!Object.hasOwn(value, '_m01')) return 0;
  const metadata = value._m01;
  return metadata && typeof metadata === 'object' && !Array.isArray(metadata) && isStoredRevision(metadata.revision)
    && metadata.requests && typeof metadata.requests === 'object' && !Array.isArray(metadata.requests) ? metadata.revision : null;
}
