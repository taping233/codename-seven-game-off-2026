// @ts-check
/** Plan one debit after the caller's existing numeric conversion/normalization.
 * BigInt is temporary arithmetic only; domain counts remain Numbers.
 * @param {number} beforeNumber
 * @param {number} quantityNumber
 * @returns {{ok:true, next:number} | {ok:false, reason:'inexact-count-debit'}}
 */
export function planCountDebit(beforeNumber, quantityNumber) {
  const next = beforeNumber - quantityNumber;
  if (Number.isFinite(beforeNumber) && Number.isInteger(beforeNumber)
      && Number.isFinite(quantityNumber) && Number.isInteger(quantityNumber)) {
    if (!Number.isFinite(next) || !Number.isInteger(next)
        || BigInt(beforeNumber) - BigInt(quantityNumber) !== BigInt(next)) {
      return { ok: false, reason: 'inexact-count-debit' };
    }
  }
  return { ok: true, next };
}

/** Plan one credit after the caller's existing ++ numeric conversion.
 * @param {number} beforeNumber
 * @returns {{ok:true, next:number} | {ok:false, reason:'inexact-count-credit'}}
 */
export function planCountCredit(beforeNumber) {
  if (!Number.isFinite(beforeNumber)) return { ok: false, reason: 'inexact-count-credit' };
  const next = beforeNumber + 1;
  if (!Number.isFinite(next)
      || (Number.isInteger(beforeNumber) && BigInt(beforeNumber) + 1n !== BigInt(next))) {
    return { ok: false, reason: 'inexact-count-credit' };
  }
  return { ok: true, next };
}
