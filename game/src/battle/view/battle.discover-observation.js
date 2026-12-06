import { uiText } from '../../ui/game-language.js';
// Keep the decision DOM mounted while the player inspects its retained battlefield.
export function bindDiscoverObservation({ page, isCurrent, onRestore }) {
  const layer = page?.closest('.battle-secondary-layer');
  if (!layer) return;
  const observe = document.createElement('button');
  observe.type = 'button';
  observe.className = 'ov-btn battle-discover-observe';
  observe.textContent = uiText("查看战场", "View Battlefield");
  observe.setAttribute('aria-label', uiText("暂时隐藏发现界面，查看战场", "Temporarily hide Discover and view the battlefield"));
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'ov-btn battle-discover-return';
  back.textContent = uiText("返回发现", "Back to Discover");
  back.hidden = true;
  layer.append(observe, back);
  let observing = false, focus;
  const restore = () => {
    if (!observing) return;
    observing = false;
    page.hidden = false;
    observe.hidden = false;
    back.hidden = true;
    layer.classList.remove('battle-observing');
    if (!isCurrent()) return;
    onRestore?.();
    (focus?.isConnected ? focus : observe).focus({ preventScroll:true });
  };
  observe.addEventListener('click', () => {
    if (!isCurrent()) return;
    focus = document.activeElement;
    observing = true;
    page.hidden = true;
    observe.hidden = true;
    back.hidden = false;
    layer.classList.add('battle-observing');
    back.focus({ preventScroll:true });
  });
  back.addEventListener('click', restore);
  const onKey = event => {
    if (!observing || event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    restore();
  };
  document.addEventListener('keydown', onKey, true);
  const lifetime = new MutationObserver(() => {
    if (page.isConnected && layer.isConnected && !page.closest('#overlay[hidden]')) return;
    lifetime.disconnect();
    document.removeEventListener('keydown', onKey, true);
    back.remove();
    observe.remove();
    layer.classList.remove('battle-observing');
  });
  lifetime.observe(document.body, { childList:true, subtree:true, attributes:true, attributeFilter:['hidden'] });
}
