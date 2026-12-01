import { esc } from '../core/shared.js';
import { baseHomeIconV10 } from './hub.home-icons-v10.js';
import { linkedBackHTML } from '../ui/home-linked-interactions.js';
import { resourceStripHTML } from './hub.materials.js';

export const baseRoomTitles = Object.freeze({
  deploy:'基地', classes:'人物', stash:'后勤', shop:'交易所', ach:'收藏室', upgrade:'建设', courtyard:'庭院',
});

const roomOrder = ['classes', 'stash', 'shop', 'ach', 'upgrade', 'courtyard'];

export function baseChapterNavigationHTML(pendingRewards) {
  return `<nav class="base-chapter-nav base-chapter-directory road-hub-deck" aria-label="基地房间">${roomOrder.map(id => {
    const rewards = id === 'ach' && pendingRewards;
    return `<button type="button" class="base-chapter-link road-hub-sign" data-room-directory="1" data-act="hubTab" data-tab="${id}">
      <span class="base-chapter-sign" aria-hidden="true">${baseHomeIconV10(id)}</span>
      <span class="road-sign-type"><b>${baseRoomTitles[id]}</b></span>
      ${rewards ? `<em aria-label="${esc(rewards)}项奖励可领取">${esc(rewards)}</em>` : ''}
    </button>`;
  }).join('')}</nav>`;
}

export function baseChapterShellHTML({ tab, slot, base, back, viewKey, motionViewKey, tabChanged, body, notice }) {
  const home = tab === 'deploy';
  const backLabel = back?.label || (home ? '返回档位选择' : '返回基地');
  const backAction = back?.action || (home ? 'closeBase' : 'hubHome');
  return `<div class="pg hub hub-${tab} base-camp base-frame-v7 ${home ? 'base-home' : 'base-subpage'}" id="hubMain" data-page="${tab}" data-base-layout="open-menu">
    <header class="hub-head hub-head-min">
      ${linkedBackHTML(backAction, backLabel, 'hub-back', 'button', { text:backLabel })}
      <div class="camp-brand"><h2>${baseRoomTitles[tab] || '基地'}</h2></div>
      <span class="hub-slot-label">${slot ? `档位 / 0${slot}` : '未选档'}</span>
      ${home ? '' : '<div class="road-room-landmark" aria-hidden="true"><span></span></div>'}
      <span class="hub-res">${resourceStripHTML(base)}</span>
    </header>
    <div class="hub-body">
      <main class="hub-page${tabChanged ? ' page-in' : ''}" data-view="${esc(viewKey)}" data-motion-view="${esc(motionViewKey)}">${body}</main>
    </div>
    ${notice}
  </div>`;
}
