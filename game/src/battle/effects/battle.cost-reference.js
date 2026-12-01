/** Inspect the existing printed-cost coercion without changing the stored card.
 * Consumers decide whether an invalid reading neutralizes one reference or a batch.
 * @param {*} cost
 * @returns {{valid: true, value: number} | {valid: false}}
 */
export function inspectCardCostReference(cost) {
  try {
    const value = Math.max(0, +(cost || 0));
    return Number.isFinite(value) ? { valid: true, value } : { valid: false };
  } catch {
    return { valid: false };
  }
}

/** A bad fuel reference neutralizes the complete batch, as the old NaN sum did.
 * Observe every material before deciding whether an otherwise finite batch overflowed.
 * @param {Iterable<*>} costs
 */
export function sumFuelCostReferences(costs) {
  let total = 0;
  let invalid = false;
  for (const cost of costs) {
    const reading = inspectCardCostReference(cost);
    if (reading.valid) total += reading.value;
    else invalid = true;
  }
  if (invalid) return 0;
  if (!Number.isFinite(total)) throw new TypeError('注能材料费用合计超出有限数值范围');
  return total;
}

/** @param {*} fuelCost
 * @param {number} multiplier
 */
export function scaleFuelCostReference(fuelCost, multiplier) {
  const reading = inspectCardCostReference(fuelCost);
  const amount = (reading.valid ? reading.value : 0) * multiplier;
  if (!Number.isFinite(amount)) throw new TypeError('注能材料费用折算超出有限数值范围');
  return amount;
}
