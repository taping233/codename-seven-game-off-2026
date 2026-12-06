import { translateGameText, uiText } from './game-language.js';
import { esc } from '../core/shared.js';
import { Random } from '../core/random.js';
import { eventDieHTML, animateEventDie } from './event-dice-visual.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { eventDiceOutcome } from '../core/event-dice-outcome.js';
import '../../css/event-dice.css';

// Outcomes and the result live in the caller's run record, never in animation state.
export function diceStep(owner, key, outcomes, sides = 6, perFace = false) {
  owner.dice ||= {};
  if (!owner.dice[key]) owner.dice[key] = { sides, outcomes, result:null };
  const step = owner.dice[key];
  if (!perFace && (step.sides !== 6 || step.outcomes.length > 6)) {
    // Preserve a legacy roll's reward while moving its display to a six-sided die.
    const chosen = eventDiceOutcome(step);
    if (step.outcomes.length > 6) {
      const pool = step.outcomes.filter(outcome => outcome !== chosen);
      const candidates = chosen ? [chosen] : [];
      while (candidates.length < 6 && pool.length) {
        candidates.push(pool.splice(Math.floor(Random.random('event') * pool.length), 1)[0]);
      }
      step.outcomes = candidates;
    }
    step.sides = 6;
    if (chosen) step.result = Math.ceil(step.outcomes.indexOf(chosen) * 6 / step.outcomes.length) + 1;
  }
  return owner.dice[key];
}

export function createEventDiceController({ UI, SDT, save, show, bind, onLeave, setReturn = undefined }) {
  let sequence = 0;
  const persist = async () => await saveRunCheckpoint(save);
  async function open({ owner, key, title, outcomes, sides = undefined, perFace = false, done, beforeRoll = () => true, current:context = () => true, openingCurrent = () => true }) {
    if (!context() || !openingCurrent()) return false;
    const step = diceStep(owner, key, outcomes, sides, perFace);
    const token = ++sequence;
    let rolling = false, continued = false;
    const selected = () => eventDiceOutcome(step);
    function render(notice = '') {
      if (token !== sequence || continued || !context()) return;
      const result = selected();
      show({ title, sub:uiText('当前节点可返回重进，投骰结果不变；前往下一节点后事件结束。', 'You can return to this location and keep the same roll. Traveling to another location ends this encounter.'),
        body:`<div class="event-dice-panel">${eventDieHTML(step.sides, result ? step.result : null)}
          <p class="event-dice-result" role="status">${result ? uiText(`${step.result} 点 · ${esc(result.label)}`, `Rolled ${step.result} · ${esc(translateGameText(result.label))}`) : uiText(`D${step.sides} · 等待投骰`, `D${step.sides} · Awaiting Roll`)}</p>
          <details class="event-dice-rules" open><summary>${uiText('点数与结果', 'Roll Outcomes')}</summary>${step.outcomes.map((o,i) => {
            if (step.outcomes[i - 1]?.label === o.label && step.outcomes[i - 1]?.value === o.value) return '';
            let end = i + 1;
            while (step.outcomes[end]?.label === o.label && step.outcomes[end]?.value === o.value) end++;
            const from = Math.ceil(i * step.sides / step.outcomes.length) + 1;
            const to = Math.ceil(end * step.sides / step.outcomes.length);
            return `<p><b>${uiText(`${from === to ? from : `${from}～${to}`} 点`, from === to ? String(from) : `${from}–${to}`)}</b><span>${esc(translateGameText(o.label))}</span></p>`;
          }).join('')}</details><p role="status">${esc(notice)}</p>
          <button type="button" class="ov-btn ok" data-act="eventDiceRoll"${result ? ' hidden' : ''}>${uiText('投掷骰子', 'Roll Dice')}</button>
          <button type="button" class="ov-btn ok" data-act="eventDiceContinue"${result ? '' : ' hidden'}>${uiText('确认结果，继续', 'Confirm and Continue')}</button>
          <button type="button" class="ov-btn" data-act="eventDiceLeave" data-cancel="default">${uiText('返回地图', 'Back to Map')}</button></div>` });
      const active = bind('eventDiceRoll');
      const current = () => token === sequence && !continued && context() && active();
      setReturn?.(commit => token === sequence && !continued && !rolling && context() ? commit(() => render()) : false);
      const leave = () => { if (current() && !rolling) { sequence++; return onLeave(); } };
      UI.act('eventDiceLeave', leave);
      UI.act('eventExit', leave);
      UI.act('eventDiceContinue', async () => {
        if (!current() || rolling || !selected()) return;
        rolling = true;
        const saved = await persist();
        rolling = false;
        if (!current()) return;
        if (!saved) { render(uiText('保存未成功，请重试确认；本次结果不会改变。', 'Could not save. Confirm again to retry. The result stays the same.')); return; }
        continued = true;
        if (await done(selected().value) === false) {
          continued = false;
          // 下游可能已打开保存重试页；只重绘仍由本次骰子持有的页面。
          if (current()) render(uiText('奖励尚未承接，请重试确认；本次结果不会改变。', 'Reward is still pending. Confirm again to retry. The result stays the same.'));
        }
      });
      UI.act('eventDiceRoll', async () => {
        if (!current() || rolling || step.result != null) return;
        rolling = true;
        if (!await beforeRoll()) { rolling = false; if (current()) render(uiText('当前无法投骰，请检查货币。', 'Cannot roll. Check your Gold.')); return; }
        if (!current()) { rolling = false; return; }
        step.result = 1 + Math.floor(Random.random('event') * step.sides);
        // Persist payment and roll together before revealing the outcome.
        if (!await persist()) {
          rolling = false;
          if (current()) render(uiText('保存未成功，结果已保留在本局；请先重试保存。', 'Could not save. The result is kept in this run. Retry saving first.'));
          return;
        }
        if (!current()) { rolling = false; return; }
        SDT.Sound?.sfx?.('scene');
        const die = /** @type {HTMLElement} */ (UI.el?.ovBody?.querySelector('[data-event-die]'));
        /** @type {NodeListOf<HTMLButtonElement>} */ (UI.el?.ovBody?.querySelectorAll('button') || []).forEach(button => button.disabled = true);
        if (die && !SDT.Motion?.reduceMotion?.()
            && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
            && !document.body.classList.contains('reduce-motion')) await animateEventDie(die, step.sides, step.result);
        rolling = false;
        if (current()) render();
      });
    }
    const saved = await persist();
    if (token !== sequence || !context() || !openingCurrent()) return false;
    if (!saved) { await onLeave(); return false; }
    render();
    return true;
  }
  return { open };
}
