import { finiteNumber } from '../../core/shared.js';

// Snapshot the same own enumerable values consumed by legacy restore's spread.
// Defaults, guard and nested extension data remain owned by that consumer.
function inspectDefense(source, path) {
  if (!source) return { ok: true, value: source };
  const value = { ...source };
  for (const key of ['shield', 'armor']) {
    if (!Object.hasOwn(value, key)) continue;
    const supplied = value[key];
    if (supplied == null) continue;
    const number = finiteNumber(supplied);
    if (number === null) {
      const field = `${path}.${key}`;
      const ErrorType = typeof supplied === 'number' || typeof supplied === 'string' ? RangeError : TypeError;
      return { ok: false, field, error: new ErrorType(`battle.${field} must be a finite number`) };
    }
    value[key] = number;
  }
  return { ok: true, value };
}

/** Pure input projection for the admitted legacy runtime branch.
 * Field diagnostics are relative to battle. Non-array collections retain their
 * existing structural admission contract; callers do not gain a new validator.
 */
export function inspectLegacyBattleDefense(data) {
  const value = { ...data };
  if (Object.hasOwn(value, 'pdef')) {
    const defense = inspectDefense(value.pdef, 'pdef');
    if (!defense.ok) return defense;
    value.pdef = defense.value;
  }
  for (const key of ['foes', 'allies']) {
    const source = value[key];
    if (!Array.isArray(source)) continue;
    // slice keeps absent indices and captures inherited entries like restore's map.
    const projected = source.slice();
    for (let index = 0; index < projected.length; index++) {
      if (!(index in projected)) continue;
      const supplied = projected[index];
      if (supplied == null) continue;
      const item = { ...supplied };
      if (Object.hasOwn(item, 'defense')) {
        const defense = inspectDefense(item.defense, `${key}[${index}].defense`);
        if (!defense.ok) return defense;
        item.defense = defense.value;
      }
      projected[index] = item;
    }
    value[key] = projected;
  }
  return { ok: true, value };
}
