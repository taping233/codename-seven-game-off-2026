import { uiText, translateGameText } from '../ui/game-language.js';
import { esc } from '../core/shared.js';
import { baseHomeIconV10 } from './hub.home-icons-v10.js';
import { baseChapterNavigationHTML } from './hub.navigation-v7.js';

export function actionModeName(id) { return id === 'elite' ? uiText('直入敌腹', 'Deep Raid') : uiText('正常入城', 'Standard Raid'); }

const routeFactShapes = {
  floors: '<path fill="#6c98c4" d="m2 15 10 4 10-4v4l-10 4-10-4Zm0-6 10 4 10-4v3l-10 4-10-4Z"/><path fill="#c2deee" d="m2 6 10-5 10 5-10 4Z"/>',
  enemy: '<path fill="#a46e7e" d="m2 7 10-5 10 5-3 10-7 6-7-6Z"/><path fill="#f2c2ad" d="m16 5 3 1-1 4-7 7-2-2-3 3-2-2 3-3-2-2 2-2 3 3Z"/>',
  coin: '<path fill="#aa7a56" d="m13 2 7 3 3 6-3 7-7 4-7-2-4-5 2-7Z"/><path fill="#f0d19b" fill-rule="evenodd" d="m12 2 7 2 3 6-3 6-7 4-7-2-3-5 3-7Zm1 4-6 6 3 3 6-6Z"/>',
  experience: '<path fill="#568f87" d="m2 14 10-9 10 9-4 6-6 3-6-3Z"/><path fill="#c8e4c8" d="m12 1 9 8-3 4-6-5-6 5-3-4Zm0 13 4 3-4 4-4-4Z"/>',
  rarity: '<path fill="#8c71b5" d="m12 1 9 5 2 9-6 7H7l-6-7 2-9Z"/><path fill="#e7d8fb" d="m12 3 2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3Z"/>',
};

function routeFact(icon, value, label) {
  return `<span role="img" aria-label="${esc(label)}" tabindex="0" data-ui-tip data-ui-tip-title="${esc(label)}">
    <svg class="base-route-fact-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${routeFactShapes[icon]}</svg>
    <b aria-hidden="true">${value}</b>
  </span>`;
}

function routeFacts(mode, modes) {
  if (mode !== 'elite') {
    return `<p class="base-route-metrics">${routeFact('floors', '4', uiText('四层探索 · 基础难度', 'Four floors · Standard difficulty'))}</p>`;
  }
  const { enemyMul, coinMul, xpMul } = modes.elite;
  return `<p class="base-route-metrics">
    ${routeFact('floors', '4', uiText('四层探索', 'Four floors'))}
    ${routeFact('enemy', `×${enemyMul}`, uiText(`敌人与首脑 ×${enemyMul}`, `Enemies and bosses ×${enemyMul}`))}
    ${routeFact('coin', `×${coinMul}`, uiText(`战斗金币 ×${coinMul}`, `Combat coins ×${coinMul}`))}
    ${routeFact('experience', `×${xpMul}`, uiText(`人物经验 ×${xpMul}`, `Character XP ×${xpMul}`))}
    ${routeFact('rarity', '+20%', uiText('高稀有度掉率 +20%', 'Rare drops +20%'))}
  </p>`;
}
function baseAffairsHTML(base, pendingRewards) {
  const rows = [];
  const restore = (base.data.pocket || []).reduce((sum, item) => sum + item.count, 0);
  if (restore) rows.push(`<button type="button" class="base-home-affair" data-act="hubTab" data-tab="stash" data-view="pocket"><span class="base-home-affair-icon">${baseHomeIconV10('stash')}</span><span class="base-home-affair-copy"><b>${uiText('待复原', 'Awaiting Recovery')} <em>${restore}</em></b></span><span class="base-home-affair-arrow planar-forward-arrow" aria-hidden="true"></span></button>`);
  if (!base.data.ammoTaught && !restore) rows.push(`<button type="button" class="base-home-affair base-home-first-objective" data-act="deploy"><span class="base-home-affair-copy"><b>${uiText('首次目标 · 带回资源', 'First objective · Bring back resources')}</b></span><span class="base-home-affair-arrow planar-forward-arrow" aria-hidden="true"></span></button>`);
  if (!base.data.ammoTaught && !restore) rows.push(`<button type="button" class="base-home-affair base-home-first-objective" data-act="deploy"><span class="base-home-affair-copy"><b>首次目标 · 带回资源</b></span><span class="base-home-affair-arrow planar-forward-arrow" aria-hidden="true"></span></button>`);
  const facilities = [
    { id:'stash', ready:base.canUpgradeStash?.() },
    { id:'bag', ready:base.canUpgradeBag?.() },
  ].filter(item => item.ready);
  if (facilities.length) {
    const facility = facilities[0];
    rows.push(`<button type="button" class="base-home-affair" data-act="hubTab" data-tab="upgrade" data-facility="${facility.id}"><span class="base-home-affair-icon">${baseHomeIconV10('upgrade')}</span><span class="base-home-affair-copy"><b>${uiText('可扩建', 'Upgrades Available')} <em>${facilities.length}</em></b></span><span class="base-home-affair-arrow planar-forward-arrow" aria-hidden="true"></span></button>`);
  }
  const eggs = (base.data.stash || []).filter(stack => stack.card.id === base.PET_EGG_ID).reduce((sum, stack) => sum + stack.count, 0);
  if (eggs && base.data.coins >= base.HATCH_COST && base.ownedPets().length < base.PETS.length) {
    rows.push(`<button type="button" class="base-home-affair" data-act="hubTab" data-tab="classes" data-group="pets"><span class="base-home-affair-icon">[[icon:paw]]</span><span class="base-home-affair-copy"><b>${uiText('可孵化', 'Ready to Hatch')} <em>${eggs}</em></b></span><span class="base-home-affair-arrow planar-forward-arrow" aria-hidden="true"></span></button>`);
  }
  if (pendingRewards) rows.push(`<button type="button" class="base-home-affair" data-act="hubTab" data-tab="ach" data-view="rewards"><span class="base-home-affair-icon">${baseHomeIconV10('ach')}</span><span class="base-home-affair-copy"><b>${uiText('待领取', 'Ready to Claim')} <em>${pendingRewards}</em></b></span><span class="base-home-affair-arrow planar-forward-arrow" aria-hidden="true"></span></button>`);
  return rows.length ? `<aside class="base-home-affairs" aria-label="${uiText('基地待办', 'Base Objectives')}"><h3>${uiText('待办', 'Objectives')}</h3>${rows.join('')}</aside>` : '';
}

export function baseHomeV3HTML({ base, meta, modes, mode, prepared, character, portrait = '', picks, renderContext = undefined }) {
  const pendingRewards = renderContext?.pendingRewards ?? (meta.pendingColl().length + meta.pendingAch().length);
  return `<div class="base-home-v7" data-mode="${mode === 'elite' ? 'elite' : 'standard'}" data-pending-rewards="${pendingRewards}">
    <section class="base-chapter-hero" aria-label="${uiText('基地总览', 'Base Overview')}">
      <div class="base-chapter-plate" aria-hidden="true"><div class="base-chapter-portrait">${portrait}</div></div>
      <div class="base-chapter-index">
        ${baseChapterNavigationHTML(pendingRewards)}
        <section class="base-home-preparation" aria-label="${uiText('出征整备', 'Expedition Preparation')}">
          <div class="base-home-operations">
            <h3 class="base-home-heading">${uiText('行动路线', 'Expedition Route')}</h3>
            <dl class="base-home-ready-facts" data-prepared="${Boolean(prepared)}">
              <div><dt>${baseHomeIconV10('classes')}<span>${uiText('人物', 'Characters')}</span></dt><dd>${prepared ? esc(translateGameText(character?.name) || uiText('待选择', 'Not Selected')) : uiText('待选择', 'Not Selected')}</dd></div>
              <div><dt><svg class="base-home-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" opacity=".55" d="M2 5l14-3 4 17-14 3Z"/><path fill="currentColor" fill-rule="evenodd" d="M8 4h14v18H8Zm7 4-3 5 3 5 3-5Z"/></svg><span>${uiText('携带卡牌', 'Cards to Bring')}</span></dt><dd>${prepared ? uiText(`${Number(picks) || 0} 张`, `${Number(picks) || 0} cards`) : uiText('待配置', 'Not Configured')}</dd></div>
            </dl>
            <div class="base-home-mode">
              <div role="group" aria-label="${uiText('行动难度', 'Difficulty')}">
                <span class="base-mode-indicator" aria-hidden="true"></span>
                ${Object.values(modes).map(item => `<button type="button" class="${item.id === mode ? 'on' : ''}" data-act="selMode" data-mode="${item.id}" aria-pressed="${item.id === mode}"><span class="base-route-art" aria-hidden="true"></span><b>${actionModeName(item.id)}</b></button>`).join('')}
              </div>
              ${routeFacts(mode, modes)}
            </div>
            <div class="base-home-launch${prepared ? ' has-draft' : ''}"><button type="button" id="btnDeploy" data-act="deploy">${baseHomeIconV10('deploy')}<b>${prepared ? uiText('继续整备', 'Continue Preparing') : uiText('出征整备', 'Expedition Preparation')}</b><span class="base-command-arrow planar-forward-arrow" aria-hidden="true"></span></button></div>
          </div>
          ${base.data.nestUnlocked ? `<nav class="base-home-services" aria-label="${uiText('其他整备操作', 'More Expedition Options')}"><button type="button" id="btnNest" data-act="nestDeploy">${uiText('研究所远征', 'Research Lab Expedition')} <span class="planar-forward-arrow" aria-hidden="true"></span></button></nav>` : ''}
        </section>
      </div>
      ${baseAffairsHTML(base, pendingRewards)}
    </section>
    </div>`;
}
