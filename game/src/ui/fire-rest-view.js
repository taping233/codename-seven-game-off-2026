import { esc } from '../core/shared.js';
import { uiDisclosure } from './ui-disclosure.js';
import '../../css/fire-rest.css';
import { illustratedChoiceHTML } from './illustrated-node.js';

export function fireRestSceneHTML({ title, body, foot, music = '' }) {
  return `<div class="pg node-pg sc-fire event-scene campfire-scene"${music ? ` data-music-scene="${esc(music)}"` : ''}>
    <header class="campfire-title"><h2>${title}</h2></header>
    ${body}
    ${foot ? `<footer class="campfire-footer">${foot}</footer>` : ''}
  </div>`;
}

// Read-only presentation; each action's usage and persistence belong to the caller.
/** @param {{heal: number, chance: number, restorable: number, restorableText?: number|string, hasRestorable?: boolean, fits: boolean, restoreReason?: string, capacity: string, hp?: number, maxHp?: number, healUsed?: boolean, restoreUsed?: boolean, hpFull?: boolean, hpGain?: number, restoredCount?: number}} options */
export function fireRestDecisionHTML({ heal, chance, restorable, restorableText = restorable, hasRestorable = !!restorable, fits, restoreReason = '', capacity, hp = 0, maxHp = hp + heal, healUsed = false, restoreUsed = false, hpFull = false, hpGain = 0, restoredCount = 0 }, { receipt = '', notice = '', storyboard = false } = {}) {
  const actualHeal = Math.max(0, Math.min(heal, maxHp - hp));
  const healLabel = healUsed ? `已回复 ${hpGain} 点` : hpFull ? '生命已满' : `${hp} → ${hp + actualHeal} · 实际回复 ${actualHeal}`;
  const restoreLabel = restoreUsed ? `已复原 ${restoredCount} 张` : !hasRestorable ? '暂无可复原卡牌' : !fits ? '背包空间不足' : restoreReason || '随机复原最多 2 张';
  const readyLine = healUsed && restoreUsed ? '休整完毕' : '回复生命、复原卡牌各可用一次';
  const restorePreview = `${restoreLabel} · 消耗区 ${restorableText} 张可复原`;
  return `<section class="ui-design-system fire-rest-plan" aria-label="火堆操作">
    ${storyboard ? '' : '<div class="campfire-hearth" aria-hidden="true"><div class="campfire-illustration"></div></div>'}
    <section class="campfire-wing campfire-health" aria-label="生命与回复">
      <dl><dt>生命</dt><dd>${hp}<small> / ${maxHp}</small></dd></dl>
      <meter min="0" max="${Math.max(1,maxHp)}" value="${hp}" aria-label="生命"></meter>
      ${illustratedChoiceHTML({action:'fireHeal',label:'回复生命',detail:healLabel,art:'heal',className:`fire-rest-option${healUsed ? ' is-used' : ''}`,disabled:healUsed || hpFull,attrs:`data-fire-preview="${esc(healLabel)}"`})}
    </section>
    <section class="campfire-wing campfire-cards" aria-label="消耗区与复原">
      <dl><dt>可复原卡牌</dt><dd>${esc(restorableText)}<small> 张</small></dd></dl>
      <p class="campfire-capacity">背包 <b>${esc(capacity)}</b></p>
      ${illustratedChoiceHTML({action:'fireRestore',label:'复原卡牌',detail:restoreLabel,art:'cards',className:`fire-rest-option${restoreUsed ? ' is-used' : ''}`,disabled:restoreUsed || !hasRestorable || !fits || !!restoreReason,attrs:`data-fire-preview="${esc(restorePreview)}"`})}
    </section>
    <div class="campfire-ledger">
      <div class="fire-effect-preview"><p id="fire-effect-preview" role="status">${readyLine}</p><small>首次成功操作有 ${chance}% 概率额外获得职业卡。</small></div>
      ${receipt}${notice}
      ${uiDisclosure({ label:'休整说明', content:`<p>关闭面板或整理背包后仍可休整。前往下一地点后，剩余的休整机会将丢失。</p><p>职业卡奖励每处火堆只判定一次，背包装不下就无法获得。</p><p>从消耗区随机复原最多 2 张卡牌，道具和装备除外。无法复原时保留本次机会。</p>` })}
    </div>
  </section>`;
}

const previewBindings = new WeakMap();
export function initFireRestPreview(root) {
  if (!root) return;
  const output = root?.querySelector('#fire-effect-preview');
  if (!output) return;
  const idle = output.textContent;
  const reset = () => {
    const active = root.querySelector('[data-fire-preview]:not(:disabled):is(:hover,:focus)');
    output.textContent = active?.getAttribute('data-fire-preview') ?? idle;
  };
  for (const button of root.querySelectorAll('[data-fire-preview]')) {
    previewBindings.get(button)?.abort();
    const controller = new AbortController();
    previewBindings.set(button, controller);
    const show = () => { output.textContent = button.dataset.firePreview; };
    button.addEventListener('pointerenter', show, { signal:controller.signal });
    button.addEventListener('pointerleave', reset, { signal:controller.signal });
    button.addEventListener('focus', show, { signal:controller.signal });
    button.addEventListener('blur', reset, { signal:controller.signal });
  }
}
