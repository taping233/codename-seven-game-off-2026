import { isAvailableControl } from './action-dispatch.js';
import { captureOverlayPage, presentOverlayPage } from './overlay-page.js';

// Temporary overlay pages retain presentation state only, never game data or old DOM.
function identity(element) {
  if (!element) return null;
  return { tag: element.tagName, id: element.id,
    classes: [...element.classList],
    // Visual phases change during a return; they are not part of the control's identity.
    data: Object.entries(element.dataset).filter(([name]) => !name.startsWith('surface')
      && !['regionTransition','uiActivity','uiEnter','uiClosing','uiMotion','uiShell','uiTransition','visualPending'].includes(name)) };
}

function resolve(root, key) {
  if (!root || !key) return null;
  const matches = [root, ...root.querySelectorAll(key.tag)].filter(element =>
    element.tagName === key.tag && (!key.id || element.id === key.id) &&
    // An explicit ID survives selected/loading/entry classes changing on rebuild.
    // Domain data still distinguishes a reused control's category/card/source.
    (key.id || key.classes.every(name => element.classList.contains(name))) &&
    key.data.every(([name, value]) => element.dataset[name] === value));
  // Ambiguous elements are skipped instead of restoring an unrelated row by ordinal.
  return matches.length === 1 ? matches[0] : null;
}

/** Capture live scroll and a stable focus key before replacing a temporary page. */
export function captureOverlayReturnState(root, focusTarget, {
  readContext = () => null, scrollTargets = null,
} = {}) {
  if (!root) return { scroll: [], disclosures: [], focus: null };
  return {
    // Adapters return plain presentation values keyed by stable domain identities.
    context: readContext(),
    disclosures: [.../** @type {NodeListOf<HTMLDetailsElement>} */ (root.querySelectorAll('details'))].map(element => ({ key:identity(element), open:element.open })),
    scroll: (scrollTargets || [root, .../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('*'))])
      .filter(element => element && (scrollTargets || element.scrollTop || element.scrollLeft))
      .map(element => ({ key: identity(element), top: element.scrollTop, left: element.scrollLeft })),
    focus: identity(focusTarget || (root.contains(root.ownerDocument.activeElement) ? root.ownerDocument.activeElement : null)),
  };
}

export function restoreOverlayReturnState(root, snapshot, {
  applyContext = /** @type {(context: unknown) => void} */ (() => {}), isCurrent = /** @type {() => boolean} */ (() => true),
  resolveFocus = /** @type {(root: any, key: any, context: any) => any} */ (resolve),
} = {}) {
  if (!root || !snapshot || !isCurrent()) return;
  // Restore filters/category before resolving scroll, disclosures and focus identities.
  if (snapshot.context != null) applyContext(snapshot.context);
  if (!isCurrent()) return;
  // Expand before restoring scroll so layout changes do not displace the saved position.
  for (const saved of snapshot.disclosures || []) {
    const element = resolve(root, saved.key);
    if (element) element.open = saved.open;
  }
  for (const saved of snapshot.scroll) {
    const element = resolve(root, saved.key);
    if (element) { element.scrollTop = saved.top; element.scrollLeft = saved.left; }
  }
  const target = resolveFocus(root, snapshot.focus, snapshot.context);
  if (target && isCurrent() && isAvailableControl(target)) {
    target.focus({ preventScroll: true });
  }
}

/** Return once after actually leaving the temporary page that created this action.
 * The owner keeps its domain/session guard in back(). After asynchronous preparation,
 * back(commit) uses commit(render) for the synchronous target-page replacement.
 * Only the replacement explicitly committed by its owner can restore presentation.
 * @param {{ UI: any, source?: ReturnType<typeof captureOverlayPage>,
 *   isCurrent?: () => boolean,
 *   back?: (commit: (render: () => any) => any) => any,
 *   restore?: (current: () => boolean) => void,
 *   onFailure?: () => void,
 *   onSuccess?: (value: any, current: () => boolean) => void,
 *   onPage?: (current: () => boolean, resume: () => boolean) => void,
 *   reusePending?: boolean }} options
 */
export function createOverlayReturn({ UI, source = captureOverlayPage(UI), isCurrent = () => true,
  back, restore = (_current) => { void _current; }, onFailure = () => {},
  onSuccess = (_value, _current) => { void _value; void _current; },
  onPage = (_current, _resume) => { void _current; void _resume; },
  reusePending = false }) {
  let consumed = false;
  let pending = null;
  let owner = source, retryRender = null;
  const owns = page => isCurrent() && page.matches({ allowCleared:!!(page.hidden || page.closing) })
    && (page.current() || (!!page.body?.isConnected && !!page.overlay?.isConnected
      && (page.hidden || page.closing)));
  const sourceCurrent = () => retryRender ? owns(owner) : source.current() && isCurrent();
  const showRetry = () => {
    try {
      presentOverlayPage(UI, () => {
        UI.showOverlay('返回页面未完成', '<section class="overlay-return-retry"><p class="ov-note" role="status">当前进度已保留，请重试返回页面。</p><button class="ov-btn ok" data-act="overlayReturnRetry" data-cancel="default">重试返回</button></section>', 'page');
        UI.act('overlayReturnRetry', action);
      }, { isCurrent, onTarget:target => { owner = target; } });
    } catch (error) { console.warn('返回重试入口未完成', error); }
    if (!sourceCurrent()) return false;
    try { onPage(() => !consumed && sourceCurrent(), action.resume); }
    catch (error) { console.warn('返回重试页面交接未完成', error); }
    return true;
  };
  const action = () => {
    if (consumed) return false;
    if (pending) return reusePending ? pending.promise || false : false;
    if (!sourceCurrent() || typeof back !== 'function') return false;
    const attempt = { committed:false, target:null, render:null, promise:null };
    pending = attempt;
    const commit = render => {
      if (pending !== attempt || attempt.committed || !sourceCurrent() || typeof render !== 'function') return false;
      attempt.committed = true;
      attempt.render = render;
      const before = captureOverlayPage(UI);
      return presentOverlayPage(UI, render, { isCurrent, onTarget:target => {
        if (!before.matches() && owns(target)) attempt.target = target;
      } });
    };
    const fail = () => {
      if (pending === attempt) pending = null;
      if (attempt.target && owns(attempt.target)) {
        owner = attempt.target;
        retryRender = attempt.render;
        showRetry();
      } else if (sourceCurrent()) {
        try { onFailure(); }
        catch (error) { console.warn('返回失败反馈未完成', error); }
      }
      return false;
    };
    const finish = value => {
      const target = attempt.target;
      if (value === false || !target || !owns(target)) return fail();
      consumed = true;
      pending = null;
      const targetCurrent = () => target.current() && isCurrent();
      try { onSuccess(value, () => owns(target)); }
      catch (error) { console.warn('返回完成状态清理未完成', error); }
      if (targetCurrent()) {
        try { restore(targetCurrent); }
        catch (error) { console.warn('返回页面状态恢复未完成', error); }
      }
      return value;
    };
    try {
      // A failed explicit render already holds its domain authorization. Replaying
      // it cannot depend on guards tied to the detached temporary source page.
      const value = retryRender ? commit(retryRender) : back(commit);
      if (value && typeof value.then === 'function') {
        const promise = Promise.resolve(value).then(finish, fail);
        attempt.promise = promise;
        return promise;
      }
      return finish(value);
    } catch {
      return fail();
    }
  };
  action.current = () => !consumed && sourceCurrent();
  // A repeated menu entry may repaint this recovery page, but never reclaims
  // a page replaced by an unrelated navigation or starts another return.
  action.resume = () => !consumed && !pending && !!retryRender && owns(owner) ? showRetry() : false;
  return action;
}
