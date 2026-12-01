import { requireFiniteResult } from '../../core/finite-result.js';

/** Prepare final damage and HP values without mutating a combatant.
 * @param {number | null | undefined} hp
 * @param {number} dealt
 * @param {{clampAtZero?: boolean, field?: string}} [options]
 * @returns {{dealt: number, hasHp: false, rawHp: undefined, hp: undefined, overkill: number} |
 * {dealt: number, hasHp: true, rawHp: number, hp: number, overkill: number}}
 */
export function projectDamageHp(hp, dealt, { clampAtZero = true, field = 'combat' } = {}) {
  requireFiniteResult(dealt, `${field}.dealt`);
  if (hp == null) return { dealt, hasHp: false, rawHp: undefined, hp: undefined, overkill: 0 };
  const rawHp = requireFiniteResult(hp - dealt, `${field}.rawHp`);
  const overkill = requireFiniteResult(clampAtZero && rawHp < 0 ? -rawHp : 0, `${field}.overkill`);
  const nextHp = requireFiniteResult(clampAtZero && rawHp < 0 ? 0 : rawHp, `${field}.hp`);
  return { dealt, hasHp: true, rawHp, hp: nextHp, overkill };
}
