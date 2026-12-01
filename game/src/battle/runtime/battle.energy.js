import { requireFiniteResult } from '../../core/finite-result.js';

/** Validate an already computed energy value without changing its numeric meaning.
 * @param {unknown} value
 * @param {string} field
 * @returns {number}
 */
export function requireFiniteBattleEnergy(value, field) {
  return requireFiniteResult(value, field);
}

/** Preserve legacy coercion and truthy fallback before any session fields change.
 * @param {{maxEnergy?: any, energy?: any}} data Legacy values retain unary-plus coercion.
 * @param {number} defaultMaxEnergy
 */
export function projectLegacyBattleEnergy(data, defaultMaxEnergy) {
  const result = inspectLegacyBattleEnergy(data, defaultMaxEnergy);
  if (result.ok === false) throw result.error;
  return result.value;
}

/** Inspect legacy coercion once, preserving the failing field and original thrown value.
 * @param {{maxEnergy?: any, energy?: any}} data
 * @param {number} defaultMaxEnergy
 * @returns {{ok: true, value: {maxEnergy: number, energy: number}} | {ok: false, field: 'maxEnergy' | 'energy', error: unknown}}
 */
export function inspectLegacyBattleEnergy(data, defaultMaxEnergy) {
  /** @type {'maxEnergy' | 'energy'} */
  let field = 'maxEnergy';
  try {
    const maxEnergy = requireFiniteBattleEnergy(+data.maxEnergy || defaultMaxEnergy, 'restore.maxEnergy');
    field = 'energy';
    const rawEnergy = +data.energy;
    const energy = requireFiniteBattleEnergy(Number.isFinite(rawEnergy) ? rawEnergy : maxEnergy, 'restore.energy');
    return { ok: true, value: { maxEnergy, energy } };
  } catch (error) {
    return { ok: false, field, error };
  }
}
