import { esc, escAttr } from '../core/shared.js';
import '../../css/archive-back.css';
import { decorateIllustratedChoices, illustratedNodeLayout } from './illustrated-node.js';
import { fireRestSceneHTML } from './fire-rest-view.js';
import { navigationExitIcon } from './navigation-exit-icon.js';
import { translateGameText, uiText } from './game-language.js';

function removeRepeatedOptionDescription(choices, narrative) {
  const options = /** @type {NodeListOf<HTMLElement>} */ (choices.content.querySelectorAll('.evt-opt'));
  if (options.length !== 1) return;
  const detail = /** @type {HTMLElement} */ (options[0].querySelector(':scope > span'));
  if (!detail) return;
  const prose = document.createElement('template');
  prose.innerHTML = narrative;
  const normalise = text => text.trim().replace(/[。.!！?？]+$/, '').trim();
  const text = normalise(prose.content.textContent);
  if (text && text === normalise(detail.textContent)) detail.remove();
}

// Pure presentation only: callers own choices, rewards, guards and storage.
export function eventSceneHTML({ tone, icon = '', title, sub = '', body = '', foot = '', asset, music, region, layer, exitAction = 'eventExit', showExit = true, confirmChoices = tone === 'event', fireStoryboard = false }) {
  const fire = tone === 'fire';
  if (fire && !fireStoryboard) return fireRestSceneHTML({ title: translateGameText(title), body, foot, music });
  const entry = tone === 'entry';
  const classes = `pg node-pg sc-${escAttr(tone)} event-scene event-replica`;
  const source = `${music ? ` data-music-scene="${escAttr(music)}"` : ''}${asset ? ` data-asset-key="${escAttr(asset)}"` : ''}`;
  const eyebrow = entry ? `<div class="event-eyebrow">${uiText('启程 · 随行补给', 'Departure · Entry Supplies')}</div>` : '';
  const story = `${eyebrow}<header class="pg-head"><h2>${icon} ${translateGameText(title)}</h2></header>${sub ? `<div class="event-narrative" role="region" aria-label="${entry ? uiText('入城说明', 'Entry Briefing') : uiText('事件叙述', 'Encounter Story')}">${translateGameText(sub)}</div>` : ''}`;
  if (fire || ['event', 'entry', 'pickup'].includes(tone) || (tone === 'altar' && exitAction !== 'eventExit')) {
    const choices = document.createElement('template');
    choices.innerHTML = body;
    removeRepeatedOptionDescription(choices, sub);
    const choiceCount = decorateIllustratedChoices(choices, { confirm:confirmChoices });
    const confirmation = confirmChoices && choiceCount > 1 ? `<div class="event-choice-state">
      <div class="event-choice-announcement" role="status" aria-live="polite"><b data-event-choice-name>${uiText('未选择', 'No Selection')}</b><small data-event-choice-detail></small></div>
      <button type="button" class="event-choice-clear" disabled>${uiText('取消选择', 'Clear Selection')}</button>
      <button type="button" class="event-inline-confirm event-choice-confirm" aria-label="${uiText('确认选择', 'Confirm Selection')}" disabled><small>${uiText('确认选择', 'Confirm Selection')}</small><span aria-hidden="true">✓</span></button>
    </div>` : '';
    const storyboard = (tone === 'event' || entry || fire || tone === 'altar') && !choices.content.querySelector('.emergency-exit-story');
    const context = storyboard ? '<div class="event-storyboard-art" aria-hidden="true"></div>' : '';
    const topbar = showExit ? `<div class="event-topbar">
      <button type="button" class="archive-back" data-act="${escAttr(exitAction)}" data-cancel="default" aria-label="${uiText('返回地图', 'Back to Map')}">${navigationExitIcon}</button>
    </div>` : '';
    return `<div class="${classes} event-themed illustrated-node${storyboard ? ' event-storyboard' : ''}${entry ? ' entry-scene' : ''}"${choiceCount ? ` data-event-choice-count="${choiceCount}"` : ''}${source}>${topbar}${illustratedNodeLayout({story,content:choices.innerHTML,footer:confirmation + foot,context})}</div>`;
  }
  const areaLabel = (region || '远征节点').replace(/^第\s*\d+\s*层\s*[·・•—-]?\s*/, '') || '远征节点';
  return `<div class="${classes}"${source}>
    <div class="node-panel">
      <div class="event-context"><div class="node-kicker">${esc(translateGameText(areaLabel))} <span>${uiText(`第 ${layer + 1} 层`, `Floor ${layer + 1}`)}</span></div>
      </div>
      <section class="event-story" aria-label="${uiText('地点说明', 'About This Location')}">${story}</section>
      <section class="event-decisions" aria-label="${uiText('可用操作', 'Available Actions')}">
        <div class="node-main"><div class="node-summary">${body}</div></div>
        ${foot ? `<footer class="node-foot">${foot}</footer>` : ''}
      </section>
    </div>
  </div>`;
}
