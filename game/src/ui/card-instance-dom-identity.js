/** @typedef {import('../battle/battle.play-submission.types.js').CardPlayUid} CardPlayUid */

/** @param {{uid?: CardPlayUid, uidKind?: string, [key: string]: CardPlayUid | undefined}} data */
export function readCardInstanceUid(data) {
  if (typeof data.uid === 'number') return data.uid;
  return data.uid !== undefined && data.uidKind === 'number' ? Number(data.uid) : data.uid;
}

/** Legacy absent identity still participates in presentation signatures.
 * @param {CardPlayUid | null | undefined} uid
 */
export function cardInstanceUidKey(uid) {
  return JSON.stringify([typeof uid, String(uid)]);
}

/** Preserve legacy null removal and undefined attribute text.
 * @param {HTMLElement} node
 * @param {CardPlayUid | null | undefined} uid
 */
export function setCardInstanceUid(node, uid) {
  if (uid === null) node.removeAttribute('data-uid');
  else if (node.getAttribute('data-uid') !== String(uid)) node.setAttribute('data-uid', String(uid));
  if (typeof uid === 'number') {
    if (node.getAttribute('data-uid-kind') !== 'number') node.setAttribute('data-uid-kind', 'number');
  } else node.removeAttribute('data-uid-kind');
}
