import { displayCardName } from '../cards/card-language.js';
import { uiText, translateGameText } from '../ui/game-language.js';
import '../../css/battle-decision.css';
import '../../css/container-store.css';
import '../../css/collection-workspace.css';
import { esc, escAttr } from '../core/shared.js';

// Shared presentation for the two actual backpack containers. Transfers remain caller-owned.
export function containerStoreHTML({ title, icon, prefix, count, cap, stored, available, type, cardHTML, reason, help, notice = '' }) {
  let index = 0;
  const displayTitle = translateGameText(title);
  const cards = (stacks, take) => stacks.map(st => {
    const i = index++, action = take ? uiText('整叠取出', 'Take Stack') : uiText('整叠存入', 'Store Stack');
    const blocked = reason(st, take, count, cap);
    const name = displayCardName(st.card);
    return `<div class="container-store-slot collection-item" data-view-key="${escAttr(JSON.stringify([take ? 'stored' : 'bag', st.card.id || st.card.name, st.card.variantKey || '', st.uids?.[0] || st.card.name]))}">
      <button type="button" class="bt-card pearl-store-card" data-act="${prefix}${take ? 'Take' : 'Put'}" data-name="${escAttr(st.card.name)}" ${take ? '' : `data-stack-index="${st.stackIndex}" data-stack-count="${st.count}"`} ${blocked ? 'disabled aria-disabled="true"' : ''}
        aria-label="${escAttr(uiText(`${name}，${st.count} 张，${action}${take ? '回背包' : title}${blocked ? `，${blocked}` : ''}`, `${name}, ${st.count} cards, ${action} ${take ? 'to Backpack' : `in ${displayTitle}`}${blocked ? `, ${translateGameText(blocked)}` : ''}`))}">
        <span class="pearl-store-art collection-art" aria-hidden="true">${cardHTML(st.card, 'sm')}</span>
        <span class="pearl-store-caption collection-label"><span>${action} · ${st.count}${uiText(' 张', ' cards')}</span></span></button>
      ${blocked ? `<p class="container-store-blocked">${esc(translateGameText(blocked))}</p>` : ''}
      <button type="button" class="battle-card-inspect" data-act="${prefix}Inspect" data-i="${i}" data-name="${escAttr(st.card.name)}" aria-label="${escAttr(uiText(`查看${name}详情`, `Inspect ${name}`))}">${uiText('查看详情', 'Inspect')}</button>
    </div>`;
  }).join('') || `<p class="ov-empty">${take ? uiText(`${title}是空的`, `${displayTitle} is empty`) : uiText(`背包里没有${type}卡`, `No ${translateGameText(type)} cards in the Backpack`)}</p>`;
  return `<section class="battle-decision battle-decision-unified pearl-store container-store collection-workspace" data-collection-variant="container" data-decision-kind="${prefix}-store">
    <header class="battle-decision-head"><div class="container-store-title"><h3>[[icon:${icon}]] ${esc(displayTitle)}</h3></div><span class="container-store-capacity" role="status" aria-live="polite"><b>${count}</b><span>/ ${cap}</span><i aria-hidden="true" style="--store-fill:${Math.min(100, count / Math.max(1, cap) * 100)}%"></i></span></header>
    <div class="battle-decision-summary"><p class="ov-note">${uiText('整叠存取 · 存入后不占背包格', 'Move whole stacks. Stored cards use no Backpack slots.')}</p></div>
    <div class="battle-decision-content pearl-store-columns collection-columns">
      <section><header class="container-column-head"><h4>${esc(uiText(`${title}中`, `In ${displayTitle}`))}</h4></header><div class="pearl-store-list collection-list">${cards(stored, true)}</div></section>
      <section><header class="container-column-head"><h4>${uiText('随身背包', 'Backpack')}</h4></header><div class="pearl-store-list collection-list">${cards(available, false)}</div></section>
    </div>
    <footer class="battle-decision-actions">${notice}<details class="container-store-help"><summary>${uiText('收纳说明', 'Storage Help')}</summary><p>${esc(help)}</p></details>
      <div class="ov-btns"><button type="button" class="ov-btn ok" data-act="${prefix}Back" data-cancel="true" aria-label="${escAttr(uiText(`收好${title}，返回背包`, `Close ${displayTitle} and return to Backpack`))}">${uiText('[[icon:arrow]] 返回背包', '[[icon:arrow]] Back to Backpack')}</button></div></footer>
  </section>`;
}

export function captureContainerView(root) {
  if (!root) return null;
  const active = root.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
  return {
    focused: active ? { .../** @type {HTMLElement} */ (active).dataset, summary: active.tagName === 'SUMMARY',
      order:[...root.querySelectorAll('button[data-act]:not(:disabled)')].filter(button => button.dataset.act === active.dataset.act).indexOf(active) } : null,
    helpOpen: !!root.querySelector('details')?.open,
    scroll: [root.parentElement, ...root.querySelectorAll('.battle-decision-content, .pearl-store-list')]
      .map(el => ({ top: el.scrollTop, left: el.scrollLeft })),
  };
}

export function restoreContainerFocus(root, state, back) {
  root?.querySelectorAll('.pearl-store-art [tabindex]').forEach(el => el.removeAttribute('tabindex'));
  if (!state || !root) return;
  const help = root.querySelector('details');
  if (help) help.open = state.helpOpen;
  [root.parentElement, ...root.querySelectorAll('.battle-decision-content, .pearl-store-list')].forEach((el, i) => {
    if (state.scroll[i]) { el.scrollTop = state.scroll[i].top; el.scrollLeft = state.scroll[i].left; }
  });
  const focused = state.focused;
  if (!focused) return;
  if (focused.summary) { help?.querySelector('summary')?.focus({ preventScroll:true }); return; }
  const buttons = [...root.querySelectorAll('button[data-act]:not(:disabled)')];
  const sameAction = buttons.filter(button => button.dataset.act === focused.act);
  (buttons.find(b => b.dataset.act === focused.act && b.dataset.name === focused.name
      && (focused.stackIndex == null || b.dataset.stackIndex === focused.stackIndex)
      && (focused.i == null || b.dataset.i === focused.i))
    || sameAction[Math.max(0, Math.min(focused.order ?? 0, sameAction.length - 1))]
    || buttons.find(b => b.dataset.act === back))?.focus({ preventScroll: true });
}
