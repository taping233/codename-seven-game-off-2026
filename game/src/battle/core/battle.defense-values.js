import { requireFiniteResult } from '../../core/finite-result.js';

/** Validate every provided candidate before committing this defense change.
 * @param {import('./battle.core-ports.types.js').Defense} defense
 * @param {{shield?: number, armor?: number, guard?: boolean}} changes
 */
export function commitDefenseValues(defense, changes) {
  const hasShield = Object.hasOwn(changes, 'shield');
  const hasArmor = Object.hasOwn(changes, 'armor');
  const shield = hasShield ? requireFiniteResult(changes.shield, 'defense.shield') : 0;
  const armor = hasArmor ? requireFiniteResult(changes.armor, 'defense.armor') : 0;
  if (hasShield) defense.shield = shield;
  if (hasArmor) defense.armor = armor;
  if (Object.hasOwn(changes, 'guard')) defense.guard = /** @type {boolean} */ (changes.guard);
  return defense;
}
