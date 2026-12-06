import { translateGameText, uiText } from './game-language.js';
import { esc, escAttr } from '../core/shared.js';
import '../../css/chest-reward-overview.css';
import { illustratedChoiceContent, illustratedNodeLayout } from './illustrated-node.js';

import { rewardBoxSummary } from './reward-state.js';
import { rewardReturnHTML } from './reward-scene-view.js';
import { roomFooterHTML } from './room-footer.js';
import { syncViewElement } from './view-children-sync.js';

// Art, summary, footer, and picker are rendered HTML supplied by the reward flow.
// This module owns presentation only; opening, claiming, and parking remain commands.
export function chestRewardOverviewHTML({ boxes = [], coins = null, source = '', title = '本次收获', footer = '', complete = false, primaryAction = null, notice = '' } = {}) {
  const primaryBox = primaryAction && boxes.find(box => box.index === primaryAction.index);
  const primaryLabel = translateGameText(primaryAction?.label || '');
  const primaryName = translateGameText(primaryBox?.name || '搜刮点');
  const nextButton = primaryAction && primaryBox
    ? `<button type="button" class="cqo-button cqo-button-primary" data-act="chestNext" data-i="${escAttr(String(primaryAction.index))}" aria-label="${escAttr(uiText(`${primaryLabel}：${primaryName}`, `${primaryLabel}: ${primaryName}`))}">${esc(primaryLabel)} <span aria-hidden="true">→</span></button>` : '';
  const actions = complete
    ? `<button type="button" class="cqo-button cqo-button-primary" data-act="chestFinish" data-cancel="default">${uiText('继续探索', 'Continue Exploring')} <span aria-hidden="true">→</span></button>`
    : `<button type="button" class="cqo-button cqo-button-quiet" data-act="chestReturn" data-cancel="default" aria-description="${uiText('仍可在当前地点领取；前往下一地点后，未领取的奖励将丢失。', 'You can claim rewards at this location. Traveling onward forfeits unclaimed rewards.')}">${uiText('返回地图', 'Back to Map')}</button><button type="button" class="cqo-button" data-act="chestOverviewBag">${uiText('整理背包', 'Organize Backpack')}</button>${boxes.length === 1 ? '' : nextButton}`;
  const pending = boxes.filter(box => !box.completed).length;
  const boxHTML = boxes.map(box => {
    const name = box.name ? translateGameText(box.name) : uiText(`搜刮点 ${box.index + 1}`, `Loot Site ${box.index + 1}`);
    const rule = translateGameText(rewardBoxSummary(box));
    const status = box.completed ? '已结束' : (box.takenCount || box.lostCount) ? '领取中' : box.status || (box.opened ? '待领取' : '待开启');
    const action = translateGameText(box.completed ? status : box.actionLabel || (box.opened ? '继续领取' : '搜刮物资'));
    const label = uiText(`${name}，${box.choice ? '只选一张' : '全部可领'}，${action}`, `${name}, ${box.choice ? 'choose one' : 'claim all'}, ${action}`);
    return `<button type="button" class="illustrated-choice cqo-box${box.completed ? ' cqo-box-complete' : ''}${box.active ? ' cqo-box-active' : ''}" data-act="chestOpen" data-i="${escAttr(String(box.index))}" data-claim-mode="${box.choice ? 'one' : 'all'}" aria-label="${escAttr(label)}" aria-pressed="${box.active ? 'true' : 'false'}"${box.completed ? ' disabled' : ''}>
      ${illustratedChoiceContent({label:name,labelClass:'cqo-box-name',detailClass:'cqo-box-rule',art:box.choice ? 'cards' : 'chest',detail:`${esc(rule)}<span class="cqo-box-action">${esc(action)}</span>`})}
    </button>`;
  }).join('');
  const heading = translateGameText(title);
  const story = `<div class="cqo-intro"><header class="cqo-heading" aria-label="${escAttr(uiText(`${heading}，${pending} 个搜刮点待领取`, `${heading}, ${pending} loot sites to claim`))}"><div class="cqo-heading-copy"><h3 class="cqo-title">${esc(heading)}</h3>${source ? `<p class="cqo-source">${esc(translateGameText(source))}</p>` : ''}</div>
    </header>
    <p class="cqo-notice" role="status" aria-live="polite">${esc(notice || (complete ? '' : uiText('仍可在当前地点领取。前往下一地点后，未领取的奖励将丢失。', 'You can claim rewards at this location. Traveling onward forfeits unclaimed rewards.')))}</p>
    </div>`;
  const content = `<div class="cqo-rewards">
      ${coins?.total ? `<section class="cqo-coins" aria-label="${uiText('金币奖励', 'Gold Reward')}"><span class="cqo-coin-art" aria-hidden="true">[[icon:coin]]</span><b>×${esc(String(coins.pending || coins.total))}</b>${coins.pending ? `<button type="button" class="cqo-button" data-act="chestOverviewCoins">${uiText('收下', 'Claim')}</button>` : '<span>✓</span>'}</section>` : ''}
      <div class="cqo-boxes" aria-label="${uiText('物资箱奖励', 'Supply Crate Rewards')}">${boxHTML || `<p class="cqo-empty">${uiText('本批没有待领取的搜刮点', 'No loot sites left to claim')}</p>`}</div>
    </div>`;
  const foot = `${roomFooterHTML({ className:'cqo-footer', info:footer ? `<div class="cqo-footer-note">${footer}</div>` : '', actions:`<nav class="cqo-actions" aria-label="${uiText('奖励操作', 'Reward Actions')}">${actions}</nav>` })}`;
  return `<section class="cqo-overview illustrated-node" aria-label="${uiText('奖励总览', 'Reward Overview')}">${illustratedNodeLayout({story,content,footer:foot})}</section>`;
}

export function chestRewardFrameHTML({ overview = '', picker = '', label = '搜刮点收获' } = {}) {
  return `<div class="cqo-frame reward-replica ui-design-system${picker ? ' cqo-picker-open' : ''}">
    <div class="cqo-background"${picker ? ' inert aria-hidden="true"' : ''}>${overview}</div>
    ${picker ? `<div class="cqp-shade">
      <section class="cqp-dialog" role="dialog" aria-modal="true" aria-label="${escAttr(translateGameText(label))}" tabindex="-1">
        <header class="cqp-toolbar">${rewardReturnHTML({ action:"chestClosePicker", className:"cqp-close", arrow:true })}</header>
        <div class="cqp-scroll">${picker}</div>
      </section>
    </div>` : ''}
  </div>`;
}

// Update the current overview without replacing its frame, scrollport or box art.
// Opening/closing a picker remains a full surface transition owned by the caller.
export function patchChestRewardOverview(host, html) {
  const frame = host?.querySelector(':scope > .cqo-frame:not(.cqo-picker-open)');
  const current = frame?.querySelector('.cqo-overview');
  if (!current) return false;
  const template = document.createElement('template');
  template.innerHTML = html;
  const next = template.content.querySelector('.cqo-frame:not(.cqo-picker-open) .cqo-overview');
  const boxes = current.querySelector('.cqo-boxes'), freshBoxes = next?.querySelector('.cqo-boxes');
  const rewards = current.querySelector('.cqo-rewards'), freshRewards = next?.querySelector('.cqo-rewards');
  if (!next || !boxes || !freshBoxes || !rewards || !freshRewards) return false;
  syncViewElement(current, next, {
    key: element => element.matches('.cqo-box[data-i]') ? `chest:${element.getAttribute('data-i')}` : null,
    // Animation owners add these attributes outside the overview renderer.
    preserveAttribute: (current, next, name) => !next.hasAttribute(name)
      && (name === 'style' || name.startsWith('data-ui') || name.startsWith('data-surface')),
  });
  return true;
}
