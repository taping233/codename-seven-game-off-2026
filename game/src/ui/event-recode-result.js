import { esc } from '../core/shared.js';
import { beginRoomSave } from './room-footer.js';
import { captureOverlayReturnState, restoreOverlayReturnState } from './overlay-return-state.js';
import { displayCardName } from '../cards/card-language.js';
import { uiText } from './game-language.js';
import '../../css/event-recode-result.css';

// The caller owns the draw record and mutation. This screen only holds a
// frozen result for reading; leaving and reopening must never roll new cards.
export function showEventRecodeResult({ UI, Cards, cards, entries, nodeShell, setReturn, current, done, openBag = null }) {
  let finished = false, pending = null, presentation = null;
  const render = () => {
    if (finished || !current()) return;
    nodeShell({ tone:'event', asset:'scene-event-recode', icon:'[[icon:recycle]]', title:uiText('重编结果', 'Card Exchange Results'),
      sub:uiText('新卡已确定，确认后替换原卡。', 'Confirm to replace the original cards with the results shown.'),
      body:`<section class="recode-result" data-event-recode-result aria-label="${uiText('查看换牌结果', 'Review Card Exchange Results')}">${cards.map((card, i) => {
        const name = displayCardName(card);
        return `<article class="recode-result-item"><p class="recode-result-source">${esc(displayCardName(entries[i].card))} <span aria-hidden="true">→</span></p><button type="button" class="recode-result-card" data-act="eventRecodeInspect" data-i="${i}" aria-label="${esc(uiText(`查看${name}详情`, `Inspect ${name}`))}">${Cards.cardHTML(card)}</button></article>`;
      }).join('')}</section>`,
      foot:`${openBag ? `<button type="button" class="ov-btn" data-act="eventRecodeResultBag">${uiText('整理背包', 'Organize Backpack')}</button>` : ''}<button type="button" class="ov-btn ok" data-act="eventRecodeAccept">${uiText('确认更换，继续探索', 'Confirm Exchange and Continue')}</button><p class="reward-notice" data-recode-confirm-notice role="status" aria-live="polite"></p>`,
    });
    const root = /** @type {HTMLElement} */ (UI.el.ovBody.querySelector('[data-event-recode-result]'));
    const page = UI.el.ovBody.firstElementChild, revision = UI._overlayRevision;
    const ownsPage = () => !finished && current() && root?.isConnected && UI._overlayRevision === revision
      && UI.el.ovBody.firstElementChild === page && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing')
      && /** @type {HTMLElement} */ (UI.el.ovBody.querySelector('[data-event-recode-result]')) === root;
    const active = () => !pending && ownsPage();
    const registerReturn = () => setReturn(commit => {
      if (finished || pending || !current()) return false;
      return commit(render);
    });
    registerReturn();
    UI.act('eventRecodeInspect', data => {
      if (!active()) return;
      const card = cards[Number(data.i)];
      if (card) UI.showCardZoom(card, { returnFocus:root.querySelector(`[data-i="${Number(data.i)}"]`) });
    });
    UI.act('eventRecodeResultBag', () => {
      if (!active() || !openBag) return false;
      presentation = captureOverlayReturnState(page, page.querySelector('[data-act="eventRecodeResultBag"]'));
      registerReturn();
      return openBag();
    });
    UI.act('eventRecodeAccept', () => {
      if (pending) return pending;
      if (!active()) return false;
      let release = () => {};
      const work = Promise.resolve().then(async () => {
        if (!ownsPage()) return false;
        release = beginRoomSave(page, null, uiText('正在确认…', 'Confirming…'));
        let result;
        try { result = await done(); }
        catch (error) { console.warn('[event-recode] 更换尚未完成', error); result = false; }
        if (result === false) {
          if (ownsPage()) {
            registerReturn();
            page.querySelector('[data-recode-confirm-notice]').textContent = uiText('本次更换尚未完成，原卡和结果已保留；可整理背包后重试。',
              'The exchange is still pending. Your original cards and the results are safe. Make room in your backpack and try again.');
          }
          return false;
        }
        const clearReturn = ownsPage();
        finished = true;
        if (clearReturn) setReturn(null);
        return true;
      }).finally(() => { release(); if (pending === work) pending = null; });
      pending = work;
      return work;
    });
    restoreOverlayReturnState(page, presentation, { isCurrent:ownsPage });
    return true;
  };
  render();
}
