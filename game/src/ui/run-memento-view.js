import { esc } from '../core/shared.js';
import { gameLanguage, translateGameText, uiText } from './game-language.js';
import '../../css/run-memento.css';

function displayMoment(line) {
  if (gameLanguage() !== 'en') return line;
  const encounter = line.match(/^途中遇见「(.+)」。$/);
  if (encounter) return `Encountered ${translateGameText(encounter[1])} along the way.`;
  const floor = line.match(/^你在(.+)留下了探索足迹。$/);
  if (floor) return `Explored ${translateGameText(floor[1])}.`;
  return translateGameText(line);
}

export function runMementoHTML(memento, { failed = false } = {}) {
  if (!memento || memento.version !== 1) return '';
  const trail = Array.isArray(memento.trail) ? memento.trail : [];
  const moments = Array.isArray(memento.moments) ? memento.moments.slice(0, 3) : [];
  if (!trail.length && !moments.length && !memento.representative) return '';
  return `<section class="run-memento" aria-label="${uiText('本局纪念', 'Expedition Keepsake')}">
    <header><h3>${uiText('本局纪念', 'Expedition Keepsake')}</h3><span>${failed ? uiText('脚步止于此，经历仍被记下', 'The journey ended here, but its story remains.') : uiText('把这段经历带回去', 'Bring the memory home.')}</span></header>
    ${trail.length ? `<ol class="run-memento-trail" aria-label="${uiText('各层首次探索足迹', 'Locations Explored by Floor')}">${trail.map(step => `<li><span>${uiText(`第 ${esc(step.layer)} 层`, `Floor ${esc(step.layer)}`)}</span><b>${esc(translateGameText(step.name))}</b><small>${uiText(`探索 ${esc(step.count)} 处`, `Explored ${esc(step.count)} locations`)}</small></li>`).join('')}</ol>` : ''}
    ${moments.length ? `<ul class="run-memento-moments">${moments.map(line => `<li>${esc(displayMoment(line))}</li>`).join('')}</ul>` : ''}
    ${memento.representative ? `<p class="run-memento-keepsake">${failed ? uiText('抢运回基地的一件纪念：', 'Recovered Keepsake: ') : uiText('本次入库的一件纪念：', 'Deposited Keepsake: ')}<b>${esc(translateGameText(memento.representative.name))}</b> ×${esc(memento.representative.count)}</p>` : ''}
  </section>`;
}
