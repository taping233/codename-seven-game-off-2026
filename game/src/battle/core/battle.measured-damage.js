import { projectDamageHp } from './battle.damage-hp-values.js';
import { requireFiniteResult } from '../../core/finite-result.js';

/** Commit final measured damage, retaining support for injected legacy ports.
 * The caller supplies a copy for previews and the live target for actual damage.
 * Optional isCurrent follows options and guards legacy adapter work before its target HP commit. */
export function dealMeasuredDamage(Combat, attacker, target, amount, type, options = {}, isCurrent = () => true) {
  if (!target.heartsMode) return Combat.dealDamage(attacker, target, amount, type, options);
  if (typeof Combat.dealHeartsDamage === 'function') return Combat.dealHeartsDamage(attacker, target, amount, type, options);
  Combat.ensureStatus(target);
  if (!isCurrent()) return { dealt: 0, log: [] };
  const probe = Combat.dealDamage(attacker, { status: target.status, defense: target.defense }, amount, type, options);
  if (!isCurrent()) return { dealt: 0, log: [] };
  let loss = type === Combat.TYPES.TRUE || target.status.abreak > 0
    ? probe.dealt : probe.dealt >= 8 ? 2 : probe.dealt > 0 ? 1 : 0;
  if (options.nonLethal) loss = Math.min(loss, Math.max(0, target.hp - 1));
  const next = projectDamageHp(target.hp, loss, { clampAtZero: false, field: 'hearts.legacy' });
  const result = { ...probe, dealt: next.dealt, hearts: true };
  if (result.overkill != null) requireFiniteResult(result.overkill, 'hearts.legacy.overkill');
  if (next.hasHp) target.hp = next.hp;
  return result;
}
