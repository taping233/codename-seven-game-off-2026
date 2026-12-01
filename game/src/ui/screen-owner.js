// Active presentation ownership is separate from game state and save data.
const owners = [];
function resolveOwner(ownsInput) {
  let active = null;
  for (let i = owners.length - 1; i >= 0; i--) {
    const owner = owners[i];
    let current = true;
    try { if (owner.isCurrent) current = owner.isCurrent(); } catch { current = false; }
    if (!owner.root.isConnected || owner.root.hidden || !current) {
      owners.splice(i, 1);
      continue;
    }
    // Covered owners stay registered and resume when the covering dialog releases them.
    if (owner.root.closest('[inert],[hidden],[aria-hidden="true"]')) continue;
    // Reverse registration order already gives the newest owner at equal priority.
    if (ownsInput(owner) && (!active || owner.priority > active.priority)) active = owner;
  }
  return active;
}
export function currentScreenOwner() { return resolveOwner(owner => !owner.focusOnly); }
export function currentFocusScreenOwner() { return resolveOwner(owner => typeof owner.onTab === 'function'); }

// Optional validity readers are quick and side-effect-free; stale owners never consume input.
/** @param {{root:HTMLElement, onBack?:()=>unknown, onTab?:(event:KeyboardEvent)=>void, priority?:number,
 * allowNavigation?:boolean, isCurrent?:()=>boolean, focusOnly?:boolean}} options */
export function registerScreenOwner({ root, onBack, onTab, priority = 10, allowNavigation = false, isCurrent = null, focusOnly = false }) {
  const owner = { root, onBack, onTab, priority, allowNavigation, isCurrent, focusOnly };
  owners.push(owner);
  return () => { const at = owners.indexOf(owner); if (at >= 0) owners.splice(at, 1); };
}
export function gameplayInputAllowed() { return !currentScreenOwner(); }
export function pageNavigationAllowed() { const owner = currentScreenOwner(); return !owner || owner.allowNavigation; }
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  const owner = currentScreenOwner();
  if (!owner) return;
  if (event.target instanceof Element && event.target.closest('[data-key-listening="true"]')) return;
  if (owner.onBack) {
    event.preventDefault(); event.stopImmediatePropagation();
    if (!event.repeat) owner.onBack();
  }
}, true);

// Native widgets and the battle loading shield handle their own keys before
// the highest registered focus scope wraps Tab.
document.addEventListener('keydown', event => {
  if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  currentFocusScreenOwner()?.onTab(event);
});
