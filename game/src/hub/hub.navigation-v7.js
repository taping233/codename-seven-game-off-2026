import { esc } from '../core/shared.js';
import { baseHomeIconV10 } from './hub.home-icons-v10.js';
import { linkedBackHTML } from '../ui/home-linked-interactions.js';
import { resourceStripHTML } from './hub.materials.js';
import { uiText } from '../ui/game-language.js';

export const baseRoomTitles = Object.freeze({
  deploy:'基地', classes:'人物', stash:'后勤', shop:'交易所', ach:'收藏室', upgrade:'建设', courtyard:'庭院',
});
const englishRoomTitles = {
  deploy: 'Base', classes: 'Characters', stash: 'Logistics', shop: 'Exchange',
  ach: 'Collection', upgrade: 'Facilities', courtyard: 'Courtyard',
};
const roomTitle = id => uiText(baseRoomTitles[id] || baseRoomTitles.deploy, englishRoomTitles[id] || englishRoomTitles.deploy);

const roomOrder = ['classes', 'stash', 'shop', 'ach', 'upgrade', 'courtyard'];

export function baseChapterNavigationHTML(pendingRewards) {
  return `<nav class="base-chapter-nav base-chapter-directory road-hub-deck" aria-label="${uiText('基地房间', 'Base Rooms')}">${roomOrder.map(id => {
    const rewards = id === 'ach' && pendingRewards;
    return `<button type="button" class="base-chapter-link road-hub-sign" data-room-directory="1" data-act="hubTab" data-tab="${id}">
      <span class="base-chapter-sign" aria-hidden="true">${baseHomeIconV10(id)}</span>
      <span class="road-sign-type"><b>${roomTitle(id)}</b></span>
      ${rewards ? `<em aria-label="${uiText(`${esc(rewards)}项奖励可领取`, `${esc(rewards)} rewards to claim`)}">${esc(rewards)}</em>` : ''}
    </button>`;
  }).join('')}</nav>`;
}

export function baseChapterShellHTML({ tab, slot, base, back, viewKey, motionViewKey, tabChanged, body, notice }) {
  const home = tab === 'deploy';
  const backLabel = back?.label || (home ? uiText('返回档位选择', 'Back to Save Selection') : uiText('返回基地', 'Back to Base'));
  const backAction = back?.action || (home ? 'closeBase' : 'hubHome');
  return `<div class="pg hub hub-${tab} base-camp base-frame-v7 ${home ? 'base-home' : 'base-subpage'}" id="hubMain" data-page="${tab}" data-base-layout="open-menu">
    <header class="hub-head hub-head-min">
      ${linkedBackHTML(backAction, backLabel, 'hub-back', 'button', { text:backLabel })}
      <div class="camp-brand"><h2>${roomTitle(tab)}</h2></div>
      <span class="hub-slot-label">${slot ? `${uiText('档位', 'Save')} / 0${slot}` : uiText('未选档', 'No Save Selected')}</span>
      ${home ? '' : '<div class="road-room-landmark" aria-hidden="true"><span></span></div>'}
      <span class="hub-res">${resourceStripHTML(base)}</span>
    </header>
    <div class="hub-body">
      <main class="hub-page${tabChanged ? ' page-in' : ''}" data-view="${esc(viewKey)}" data-motion-view="${esc(motionViewKey)}">${body}</main>
    </div>
    ${notice}
  </div>`;
}
