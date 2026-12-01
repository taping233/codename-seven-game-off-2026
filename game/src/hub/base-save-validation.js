import { findNonFiniteStoredCountPath } from '../core/stored-asset-count.js';

const ECONOMY_FIELDS = ['coins', 'wood', 'rations', 'keys'];

// Inspect persisted root values before Base publishes them or an archive writes them.
export function validateBaseSaveNumbers(data) {
  for (const field of ECONOMY_FIELDS) {
    if (!Object.hasOwn(data, field)) continue;
    const value = data[field];
    if (typeof value === 'number' && !Number.isFinite(value)) {
      return { ok: false, code: 'INVALID_BASE_ARCHIVE',
        message: `基地存档字段 base.${field} 含非有限 number` };
    }
  }
  const stashField = findNonFiniteStoredCountPath(data, 'stash');
  if (stashField) {
    return { ok: false, code: 'INVALID_BASE_ARCHIVE',
      message: `基地存档字段 base.${stashField} 含非有限数量` };
  }
  return { ok: true, value: data };
}
