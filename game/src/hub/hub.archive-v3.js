import { bindRewardFeedback } from './hub.reward-feedback.js';
import { esc, escAttr } from '../core/shared.js';
import { collectionCardsHTML, bindCollectionCards } from './hub.collection-v4.js';
import { animateBaseSwitch } from './base-motion-v4.js';
import { captureOverlayReturnState, restoreOverlayReturnState } from '../ui/overlay-return-state.js';
import { syncViewChildren } from '../ui/view-children-sync.js';
import { isAvailableControl } from '../ui/action-dispatch.js';

// The legacy classes route now represents shared collection milestones, not a second character library.
const SECTIONS = [
  ['cards', '已收藏', 'card-library'],
  ['rewards', '奖励', 'pearl-box'],
  ['achievements', '成就目标', 'pin'],
  ['classes', '收藏里程碑', 'chart'],
  ['backs', '卡背', 'card-back'],
];
export const isArchiveView = view => SECTIONS.some(([key]) => key === view);
let slot, backId = '';
const recordSelection = new Map(), presentations = new Map();
const resetForSlot = base => {
  if (slot === base.slot) return;
  slot = base.slot; backId = '';
  recordSelection.clear(); presentations.clear();
};
const progressBar = (value, total, label) => `<div class="av3-progress" role="progressbar" aria-label="${escAttr(label)}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${value}"><i style="width:${total ? Math.min(100, value / total * 100).toFixed(1) : 0}%"></i></div>`;

function rewardHTML(achievement, cardById, backById) {
  const reward = achievement.reward || {};
  const card = reward.card && cardById.get(reward.card);
  const back = achievement.back && backById.get(achievement.back);
  return [reward.wood ? `[[icon:wood]] 木材 ×${reward.wood}` : '', reward.rations ? `[[icon:bread]] 口粮 ×${reward.rations}` : '', reward.keys ? `[[icon:key]] 钥匙 ×${reward.keys}` : '', reward.card ? `[[icon:cards]] ${esc(card?.name || '稀有卡牌')}` : '', back ? `[[icon:card-back]] 卡背 · ${esc(back.name)}` : ''].filter(Boolean).map(item => `<span>${item}</span>`).join('') || '<span>成就纪念</span>';
}

function inboxRewardHTML(label, name, condition, reward, action, id) {
  return `<article class="av3-inbox-reward"><div><small>${label}</small><h3>${name}</h3>${condition}<div class="av3-inbox-prize" role="group" aria-label="奖励内容">${reward}</div></div><button class="mini-btn ok base-command base-command-primary" data-act="${action}" data-id="${escAttr(id)}">领取奖励</button></article>`;
}
function selectedRecord(view, entries) {
  const previous = recordSelection.get(view);
  const index = entries.findIndex(item => item.id === previous?.id);
  const selected = index >= 0 ? index : Math.min(previous?.index || 0, Math.max(0, entries.length - 1));
  recordSelection.set(view, { id: entries[selected]?.id || '', index: selected });
  return selected;
}
function recordHTML(index, label, name, status, detail, id, selected) {
  return `<button type="button" id="archive-record-${escAttr(id)}" class="av12-record${selected ? ' on' : ''}" data-view-key="archive-record/${escAttr(id)}" data-act="archiveV12Record" data-id="${escAttr(id)}" data-index="${index}" aria-pressed="${selected}">${label ? `<small>${label}</small>` : ''}<b>${name}</b>${status ? `<span>${status}</span>` : ''}</button><template data-view-key="archive-source/${escAttr(id)}" data-record-source="${escAttr(id)}">${detail}</template>`;
}

export function selectAchievementReward(id, base) {
  resetForSlot(base);
  recordSelection.set('rewards', { id: `achievement-${id}`, index: 0 });
}

function rewardInboxHTML(meta, cards, renderContext) {
  const cardById = new Map(cards.all().map(card => [card.id, card]));
  const backById = new Map((cards.CARD_BACKS || []).map(back => [back.id, back]));
  const achievements = renderContext?.pendingAchievements ?? (meta.ACHIEVEMENTS || []).filter(item => meta.isUnlocked(item) && !meta.isClaimed(item.id));
  const collection = renderContext?.pendingCollection ?? (meta.COLL_MILESTONES || []).filter(item => meta.collMsReached(item) && !meta.isCollClaimed(item.id));
  const rows = achievements.map(item => inboxRewardHTML('成就', esc(item.name), `<p class="av3-condition">${esc(item.desc)}</p>`, rewardHTML(item, cardById, backById), 'claimAch', item.id))
    .concat(collection.map(item => inboxRewardHTML('收藏', meta.collMsNeed(item) === meta.collTotal() ? '收集完成' : `收集 ${meta.collMsNeed(item)} 张`, '', meta.collRewardText(item), 'claimColl', item.id)));
  const records = [...achievements.map(item => ({ id:`achievement-${item.id}`, name:item.name, label:'成就奖励' })), ...collection.map(item => ({ id:`collection-${item.id}`, name:meta.collMsNeed(item) === meta.collTotal() ? '收集完成' : `收集 ${meta.collMsNeed(item)} 张`, label:'收藏奖励' }))];
  const selected = selectedRecord('rewards', records);
  return `<section class="av3-reward-inbox av12-record-workspace" data-empty="${rows.length === 0}">${rows.length ? `<div class="av12-record-list"><header><h3>待领取</h3><b>${rows.length}</b></header>${records.map((item, index) => recordHTML(index, item.label, esc(item.name), '', rows[index], item.id, index === selected)).join('')}</div>` : ''}<aside class="av12-record-detail" aria-live="polite">${rows[selected] || '<div class="av3-inbox-empty"><h3>暂无待领取奖励</h3></div>'}</aside></section>`;
}

function collectionHTML(meta) {
  const progress = meta.collProgress(), total = meta.collTotal();
  const entries = meta.COLL_MILESTONES.map(milestone => {
    const need = meta.collMsNeed(milestone), reached = meta.collMsReached(milestone), claimed = meta.isCollClaimed(milestone.id);
    const name = need === total ? '收集完成' : `收集 ${need} 张`;
    const detail = `<div class="av12-milestone-detail"><h3>${name}</h3><div class="av12-milestone-value">${Math.min(progress, need)}<small> / ${need}</small></div>${progressBar(Math.min(progress, need), need, name)}<div class="av3-detail-rewards" role="group" aria-label="奖励内容">${meta.collRewardText(milestone)}</div>${claimed ? '<span class="av3-seal">[[icon:check]] 已领取</span>' : reached ? `<button type="button" class="mini-btn ok base-command base-command-primary" data-act="claimColl" data-id="${escAttr(milestone.id)}">领取奖励</button>` : '<span class="av3-seal pending">待完成</span>'}</div>`;
    return { id:`collection-${milestone.id}`, name, detail, status:claimed ? '已领取' : reached ? '可领取' : `未达成 · ${Math.min(progress, need)} / ${need}` };
  });
  const selected = selectedRecord('classes', entries);
  return `<section class="av3-collection-overview" aria-label="全员收藏奖励"><div class="av12-summary"><span>已收藏</span><strong>${progress}<small> / ${total}</small></strong>${progressBar(progress, total, '全员收藏进度')}</div><div class="av12-record-workspace"><div class="av12-record-list">${entries.map((item, index) => recordHTML(index, '', item.name, item.status, item.detail, item.id, index === selected)).join('')}</div><aside class="av12-record-detail" aria-live="polite">${entries[selected]?.detail || '<h3>暂无收藏里程碑</h3>'}</aside></div></section>`;
}

function backsHTML(base, meta, cards) {
  const backs = cards.CARD_BACKS || [];
  const selected = backs.find(back => back.id === backId) || backs.find(back => back.id === base.backSel()) || backs[0];
  if (!selected) return '<p class="av3-empty">暂无卡背档案</p>';
  backId = selected.id;
  const unlocked = base.isBackUnlocked(selected.id), equipped = base.backSel() === selected.id;
  const achievement = meta.ACHIEVEMENTS.find(item => item.back === selected.id);
  return `<div class="av3-backs"><div class="av12-back-stage"><div class="av3-back-display">${cards.cardBackHTML(selected.id)}</div></div><div class="av3-back-shelves">${backs.map(back => `<button type="button" class="av3-back${back.id === selected.id ? ' on' : ''}${base.isBackUnlocked(back.id) ? '' : ' locked'}" data-act="archiveV3Back" data-id="${escAttr(back.id)}" aria-pressed="${back.id === selected.id}" aria-label="预览${escAttr(back.name)}"><span>${cards.cardBackHTML(back.id)}</span><b>${esc(back.name)}</b><small>${base.isBackUnlocked(back.id) ? base.backSel() === back.id ? '使用中' : '已解锁' : '未解锁'}</small></button>`).join('')}</div><aside class="av3-back-detail"><h3>${esc(selected.name)}</h3>${selected.from ? `<p>${esc(selected.from)}</p>` : ''}${!unlocked && achievement ? `<div class="av3-back-condition"><b>${esc(achievement.name)}</b><p>${esc(achievement.desc)}</p><button type="button" class="mini-btn base-command" data-act="archiveLocate" data-id="${escAttr(achievement.id)}">查看解锁目标 →</button></div>` : ''}<button type="button" class="mini-btn ok base-command base-command-primary av3-primary" data-act="selBack" data-id="${escAttr(selected.id)}"${!unlocked || equipped ? ' disabled' : ''}>${equipped ? '使用中' : unlocked ? '应用卡背' : '未解锁'}</button></aside></div>`;
}

/** Presentation only. Rewards, card-back application and card preview stay in the parent hub. */
export function archiveV3HTML({ base, meta, cards, view = 'cards', renderContext = undefined }) {
  if (renderContext) {
    const source = meta, summary = renderContext.collection;
    meta = Object.assign(Object.create(source), {
      collTotal:() => summary.total, collProgress:() => summary.progress,
      collMsNeed:milestone => milestone.need === 'all' ? summary.total : milestone.need,
      collMsReached:milestone => summary.progress >= (milestone.need === 'all' ? summary.total : milestone.need),
    });
  }
  resetForSlot(base);
  const previous = /** @type {HTMLElement} */ (globalThis.document?.querySelector('#hubMain .hub-archive-v3'));
  if (previous?.dataset.archiveSlot === String(base.slot)) {
    const presentation = captureOverlayReturnState(previous);
    // The hub and reward receipt own focus; this adapter only restores inner scrolling.
    presentations.set(previous.dataset.archiveView, { ...presentation, focus: null });
  }
  const currentView = isArchiveView(view) && view !== 'achievements' ? view : 'cards';
  const content = currentView === 'cards' ? collectionCardsHTML(base, cards) : currentView === 'rewards' ? rewardInboxHTML(meta, cards, renderContext) : currentView === 'classes' ? collectionHTML(meta) : backsHTML(base, meta, cards);
  const navigation = `<nav class="av12-directory" aria-label="收藏室目录">${SECTIONS.map(([key, title, icon]) => `<button type="button" class="${currentView === key ? 'on' : ''}" data-view-key="archive-view/${key}" data-act="hubCollectionView" data-view="${key}" aria-pressed="${currentView === key}"><span class="folio-work-icon" aria-hidden="true">[[icon:${icon}]]</span><b>${title}</b></button>`).join('')}</nav>`;
  return `<section class="hub-archive-v3 archive-v12" aria-label="收藏室" data-view-key="archive/${escAttr(base.slot)}/${currentView}" data-archive-view="${currentView}" data-archive-slot="${escAttr(base.slot)}"><div class="av12-workspace">${navigation}<div class="av12-content">${content}</div></div></section>`;
}

/** Receipt destinations can reveal a newly unlocked back without applying it. */
export function selectArchiveBack(id, base, cards) {
  resetForSlot(base);
  if (!(cards.CARD_BACKS || []).some(back => back.id === id) || !base.isBackUnlocked(id)) return false;
  backId = id;
  return true;
}

/** Update card-back contents without remounting the archive's glass panels. */
export function refreshArchiveBacks({ base, meta, cards, direction = 0 }) {
  const root = document.querySelector('#hubMain .hub-archive-v3[data-archive-view="backs"]');
  if (!root) return false;
  const focused = /** @type {HTMLElement} */ (root.ownerDocument.activeElement);
  const focusInDetail = !!root.querySelector('.av3-back-detail')?.contains(focused);
  const source = document.createElement('template');
  source.innerHTML = backsHTML(base, meta, cards);
  // Retain the glass panels, directory and matching controls while syncing their contents.
  for (const selector of ['.av3-back-display', '.av3-back-detail']) {
    const target = root.querySelector(selector), next = source.content.querySelector(selector);
    if (target && next && target.innerHTML !== next.innerHTML) {
      syncViewChildren(target, next);
      if (direction && selector === '.av3-back-display') animateBaseSwitch(target, direction);
    }
  }
  root.querySelectorAll('[data-act="archiveV3Back"]').forEach(button => {
    const on = /** @type {HTMLElement} */ (button).dataset.id === backId;
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', String(on));
    button.querySelector('small').textContent = base.isBackUnlocked(/** @type {HTMLElement} */ (button).dataset.id)
      ? base.backSel() === /** @type {HTMLElement} */ (button).dataset.id ? '使用中' : '已解锁' : '未解锁';
  });
  if (focusInDetail && (!focused.isConnected || !isAvailableControl(focused))) {
    /** @type {HTMLElement} */ (root.querySelector('[data-act="archiveV3Back"][aria-pressed="true"]'))?.focus({ preventScroll:true });
  }
  return true;
}

export function bindArchiveV3({ ui, base = window.SDT.Base, meta = window.SDT.Meta, cards }) {
  const root = /** @type {HTMLElement} */ (document.querySelector('#hubMain .hub-archive-v3'));
  if (!root) return;
  let recordMarkup = root.querySelector('.av12-record-detail')?.innerHTML || '';
  bindRewardFeedback({ root, base, meta, cards, ui });
  bindCollectionCards({ root, base, cards, ui });
  ui.act('archiveV12Record', data => {
    const records = [...root.querySelectorAll('[data-act="archiveV12Record"]')];
    const button = records.find(item => data.id ? /** @type {HTMLElement} */ (item).dataset.id === data.id : item.getAttribute('data-index') === String(data.index));
    const id = /** @type {HTMLElement} */ (button)?.dataset.id;
    const source = [...root.querySelectorAll('template[data-record-source]')].find(item => /** @type {HTMLElement} */ (item).dataset.recordSource === id);
    const detail = root.querySelector('.av12-record-detail');
    if (!source || !detail) return;
    const from = records.findIndex(button => button.getAttribute('aria-pressed') === 'true');
    const to = records.indexOf(button);
    recordSelection.set(root.dataset.archiveView, { id, index: to });
    root.querySelectorAll('[data-act="archiveV12Record"]').forEach(button => {
      const on = /** @type {HTMLElement} */ (button).dataset.id === id;
      button.classList.toggle('on', on); button.setAttribute('aria-pressed', String(on));
    });
    if (recordMarkup !== source.innerHTML) {
      recordMarkup = source.innerHTML;
      detail.innerHTML = recordMarkup;
      animateBaseSwitch(detail, to - from);
    }
  });
  ui.act('archiveV3Back', data => {
    if (!(cards.CARD_BACKS || []).some(back => back.id === data.id) || backId === data.id) return;
    const ids = (cards.CARD_BACKS || []).map(back => back.id);
    const direction = Math.sign(ids.indexOf(data.id) - ids.indexOf(backId)) || 1;
    backId = data.id;
    refreshArchiveBacks({ base, meta, cards, direction });
  });
  restoreOverlayReturnState(root, presentations.get(root.dataset.archiveView), {
    isCurrent: () => root.isConnected && slot === base.slot && (!ui.isCurrent || ui.isCurrent()),
  });
}
