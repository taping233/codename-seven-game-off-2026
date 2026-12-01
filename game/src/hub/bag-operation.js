import { claimInputIsolation } from '../ui/input-isolation.js';
import { holdHubOperationControls } from './hub.presentation.js';

// One run owns a bag mutation until its checkpoint and presentation have settled.
// Domain commands keep their exact inventory/rollback tickets; DOM changes do not release a write.
const owners = new WeakMap();

export function isBagOperationPending(game) {
  const owner = owners.get(game);
  if (!owner) return false;
  if (owner.current()) return true;
  owner.release();
  return false;
}

// Rebuilt bag pages and portals project the existing operation instead of opening a second one.
export function projectBagOperation(game, UI) {
  if (!isBagOperationPending(game)) return false;
  owners.get(game).project(UI);
  return true;
}

/** @param {object} game
 * @param {{UI?:any, isCurrent:()=>boolean}} options */
export function claimBagOperation(game, { UI, isCurrent }) {
  const domainCurrent = () => {
    try { return !!isCurrent(); }
    catch (error) { console.warn('[bag] 操作来源已失效', error); return false; }
  };
  if (!domainCurrent() || isBagOperationPending(game) || !domainCurrent()) return null;
  let released = false, portal = null;
  const isolated = new Set(), held = new Set(), releases = [];
  const isolate = element => {
    if (!element || isolated.has(element)) return;
    isolated.add(element); releases.push(claimInputIsolation(element));
  };
  const owner = {
    current:() => !released && owners.get(game) === owner && domainCurrent(),
    project(ui) {
      if (!owner.current()) return;
      const body = ui?.el?.ovBody;
      const doc = body?.ownerDocument || (typeof document === 'undefined' ? null : document);
      const source = body?.firstElementChild;
      const zoom = doc?.getElementById('cardZoom');
      const controls = [...(source?.querySelectorAll('button') || []),
        ...(zoom?.querySelectorAll('.cz-foot button, .cz-list-nav button') || [])];
      const fresh = controls.filter(control => !held.has(control));
      if (fresh.length) {
        releases.push(holdHubOperationControls(fresh));
        for (const control of fresh) held.add(control);
      }
      isolate(source);
      // A pending write blocks portal actions while leaving its close control available.
      isolate(zoom?.querySelector('.cz-foot'));
      if (zoom) portal = zoom;
    },
    release() {
      if (released) return;
      released = true;
      for (const release of releases.splice(0).reverse()) {
        try { release(); }
        catch (error) { console.warn('[bag] 操作控件恢复未完成', error); }
      }
      held.clear(); isolated.clear();
      if (owners.get(game) === owner) owners.delete(game);
      // Browse eligibility is computed after both the controls and the shared admission are released.
      if (domainCurrent() && portal?.isConnected && portal.ownerDocument.getElementById('cardZoom') === portal
          && !portal.classList.contains('cz-out')) {
        try { portal._refreshCardZoomBrowse?.(); }
        catch (error) { console.warn('[bag] 详情浏览恢复未完成', error); }
      }
      portal = null;
    },
  };
  owners.set(game, owner);
  try { owner.project(UI); }
  catch (error) { owner.release(); throw error; }
  return owner;
}

// Small synchronous commands use the same admission without changing their return contract.
export function runBagOperation(game, options, run) {
  const owner = claimBagOperation(game, options);
  if (!owner) return false;
  try {
    const result = run(owner);
    if (result && typeof result.then === 'function') return Promise.resolve(result).finally(owner.release);
    owner.release();
    return result;
  }
  catch (error) { owner.release(); throw error; }
}
