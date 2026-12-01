import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { beginRoomSave } from './room-footer.js';
import { captureOverlayPage, presentOverlayPage } from './overlay-page.js';

// One rendered room owns its callbacks. The room supplies its live-source and
// busy checks; transaction commands still validate the resources at commit.
export function createRoomActions(UI, current, { emptyData = false } = {}) {
  return (name, handler) => UI.act(name, data => {
    if (current()) return handler(emptyData ? data || {} : data);
  });
}

// The effect has already run. Retries save that result, then continue its page.
// A saved result only retries presentation; each intentional retry page adopts ownership.
export function createRoomCheckpoint({ UI, save, isCurrent, renderRetry, complete,
  initialSaved = false, pageRequired = true }) {
  const visible = () => !!UI.el?.overlay && !UI.el.overlay.hidden && !UI.el.overlay.dataset?.uiClosing
    && !UI.el.overlay.classList.contains('closing');
  const capture = () => ({ ...captureOverlayPage(UI), page:pageRequired || visible(), target:false });
  let owner = capture(), pending = null, saved = initialSaved, finished = false;
  const current = () => isCurrent() && owner.matches({ includeRoot:owner.page || owner.target,
    allowCleared:!!owner.target && owner.closing }) && (owner.page ? owner.current() : !visible());
  const present = render => presentOverlayPage(UI, render, { isCurrent,
    onTarget:page => { owner = { ...page, page:visible(), target:true }; },
  });
  const retryPage = () => {
    if (!current()) return false;
    try {
      present(() => renderRetry({ saved, run, isCurrent:current }));
    } catch (error) { console.warn('[room] 继续页面未完成', error); }
    return false;
  };
  function run() {
    if (pending) return pending;
    if (!current()) return Promise.resolve(false);
    if (finished) return Promise.resolve(true);
    let release = () => {};
    const work = Promise.resolve().then(async () => {
      if (!current()) return false;
      release = beginRoomSave(owner.page ? owner.root : null, null, saved ? '正在继续…' : '正在保存…');
      if (!saved) saved = await saveRunCheckpoint(save);
      if (!current()) return false;
      if (!saved) return retryPage();
      let committed = false, completing = true;
      // Explicit preparation owns its intermediate page while asynchronous work waits.
      // The final synchronous commit still runs once, and both ports expire together.
      const prepare = render => {
        if (!completing || committed || !current() || typeof render !== 'function') return false;
        return present(render);
      };
      const commit = render => {
        if (!completing || committed || !current() || typeof render !== 'function') return false;
        committed = true;
        return present(render);
      };
      try {
        let result;
        try {
          const continuation = complete(current, commit, prepare);
          result = continuation && typeof continuation.then === 'function' ? await continuation : continuation;
        }
        finally { completing = false; }
        if (result === false) return retryPage();
        finished = true;
        return true;
      } catch (error) {
        console.warn('[room] 进度已保存，继续呈现未完成', error);
        return retryPage();
      }
    }).finally(() => {
      try { release(); } catch (error) { console.warn('[room] 保存控件恢复未完成', error); }
      if (pending === work) pending = null;
    });
    pending = work;
    return work;
  }
  return { run, isCurrent:current, get saved() { return saved; }, get busy() { return pending !== null; } };
}
