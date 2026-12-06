/* 选角与角色卡池的纯展示模板；状态、动作和页面生命周期由调用方持有。 */
import { esc, escAttr } from '../core/shared.js';
import { linkedBackHTML } from './home-linked-interactions.js';
import { displayCardName } from '../cards/card-language.js';
import { battleText } from '../battle/view/battle-language.js';
import { translateGameText, uiText } from './game-language.js';

const characterLabel = name => name === '无' ? uiText('无', 'Wu') : translateGameText(name);

// 选人页机制简介（2026-09-12 留言：按各职业卡池真实机制写，键 = characters.js 的 id）
const CLASS_STORY = {
  wu: '擅长物理攻击，可以潜行，精通流血与连击。',
  changwuyu: '以法术伤害为核心，精通用火球与诅咒压制敌人。',
  baita: '精通奥术法术，擅长发现新法术与召唤帮手。',
  heixiang: '正面硬扛的战士，擅长叠护甲与施加流血。',
  xingyue: '擅长治疗与圣盾，用圣光法术守护自己。',
};
export function classChoiceHTML({ displaySel, sel, story, lv, xp, maxed, need, clsPct, skill, hp,
  baseAttack, roster, onCancel, onSelect, confirmLabel, poolCount, perkText, noticeHTML, Art }) {
  const mechanisms = {
    wu: ['物理进攻', '潜行 · 流血 · 连击'],
    changwuyu: ['法术压制', '火球 · 诅咒'],
    baita: ['奥术施法', '发现法术 · 召唤'],
    heixiang: ['正面防线', '护甲 · 流血'],
    xingyue: ['治疗护持', '治疗 · 圣盾 · 圣光'],
  };
  const mechanism = mechanisms[story?.id];
  const skins = Art.listSkins?.(displaySel) || [];
  return `
      <div class="pg cls2-page roster-reference" data-roster-desk data-base-departure="${!!onCancel}">
        <header class="roster-desk-head">
          ${linkedBackHTML('cls2Quit', onSelect ? uiText('返回基地', 'Back to Base') : onCancel ? uiText('返回出征整备', 'Back to Expedition Prep') : uiText('返回主菜单', 'Back to Main Menu'), '', 'button', { cancel:true })}
          <h2>${uiText('选择出征人物', 'Choose a Character')}</h2>
          ${onSelect ? `<nav class="camp-steps" aria-label="${uiText('出征步骤', 'Expedition Steps')}"><button data-act="cls2Quit">${uiText('01 模式', '01 Mode')}</button><b aria-current="step">${uiText('02 人物', '02 Character')}</b><span>${uiText('03 整备', '03 Prepare')}</span></nav>` : ''}
        </header>
        <div class="cls2-stage">
          ${displaySel ? `<div class="cls2-fullart" data-character="${escAttr(story?.id || '')}" data-skin="${escAttr(Art.getSkin?.(displaySel) || 'default')}"><div class="roster-art-surface">${Art.classFullArt(displaySel)}</div></div>` : ''}
          <aside class="cls2-panel" aria-label="${uiText('当前人物档案', 'Current Character Profile')}" style="--cls-color:${story ? story.color : '#69aec2'}" data-wm="${escAttr(story ? story.id : '')}">
            ${story ? `
              <div class="cls2-nameline">
                <h3 class="cls2-name">${esc(characterLabel(story.name))}</h3>
                <span>${esc(translateGameText(mechanism?.[0] || story.rulesetId))}</span>
              </div>
              <dl class="cls2-stats">
                <div><dt>${uiText('生命上限', 'Max HP')}</dt> <dd>${hp}</dd></div>
                <div><dt>${uiText('基础攻击', 'Base Attack')}</dt> <dd>${baseAttack ?? '—'}</dd></div>
              </dl>
              <section class="cls2-mechanism" aria-label="${uiText('人物打法与对策', 'Playstyle')}">
                <p class="roster-playstyle">${esc(translateGameText(mechanism?.[1] || CLASS_STORY[story.id] || '确认后以此人物进入远征。'))}</p>
                <div class="cls2-skill"><header><b>${esc(battleText(skill.name))}</b><span>${uiText('每回合一次', 'Once per Turn')}</span></header><p>${esc(battleText(skill.hint))}</p></div>
              </section>
              <details class="cls2-growth"><summary>${uiText(`熟练度 · ${lv} 级`, `Proficiency · Level ${lv}`)}</summary><div class="cls2-level">
                <div class="cls2-level-num"><i>LV</i>${lv}</div>
                <div class="cls2-level-meta">
                  <div class="cls2-xpbar"><span style="width:${clsPct}%"></span></div>
                  <div class="cls2-xptext">${maxed ? uiText('已达熟练度上限', 'Maximum Proficiency') : `${xp} / ${need} XP`}</div>
                  <div class="cls2-perk">[[icon:medal]] ${uiText('出征加成', 'Expedition Bonus')} ${esc(translateGameText(perkText))}</div>
                </div>
              </div>
              </details>
              ${skins.length ? `
                <div class="cls2-skins-wrap">
                  <div class="cls2-sub">${uiText('皮肤', 'Skins')} </div>
                  <div class="cls2-skins">
                    ${[{ id:'default', name:'标准' }, ...skins].map(s => `
                      <button class="cls2-skin-btn${Art.getSkin(displaySel) === s.id ? ' sel' : ''}" data-act="clsSkin" data-cls="${escAttr(displaySel)}" data-skin="${escAttr(s.id)}" aria-pressed="${Art.getSkin(displaySel) === s.id}" title="${escAttr(translateGameText(s.name))}"><span class="cls2-skin-preview"><img src="${escAttr(Art.skinUrl(displaySel, s.id))}" alt="" loading="lazy" decoding="async"></span><span class="cls2-skin-label">${esc(translateGameText(s.name))}</span></button>`).join('')}
                  </div>
                </div>` : ''}
              <button class="ov-btn cls2-pool-btn" data-act="clsPool" ${sel ? '' : 'disabled'}>[[icon:card-library]] ${uiText(`完整人物卡池（${poolCount} 张）`, `Full Character Card Pool (${poolCount})`)}</button>`
            : `<p class="cls2-hint">[[icon:medal]]<br>${uiText('选择人物', 'Choose a Character')}</p>`}
          </aside>
        </div>
        <footer class="roster-docket">
          <nav class="cls2-strip" aria-label="${uiText('出征人物', 'Expedition Characters')}">${roster.map(({ cl, c }) => `
            <button type="button" class="cls2-face${cl === sel ? ' sel' : ''}" data-act="selClass" data-cls="${escAttr(cl)}" aria-pressed="${cl === sel}">
              <span class="roster-face-art" aria-hidden="true">${Art.classAvatarArt ? Art.classAvatarArt(cl) : Art.classArt(cl, true)}</span><b>${esc(characterLabel(c.name))}</b>
            </button>`).join('')}</nav>
          <div class="roster-docket-actions">
            ${noticeHTML}
            <button type="button" class="cls2-confirm" data-act="pickClass" ${sel ? '' : 'disabled'}><span>${sel ? esc(translateGameText(confirmLabel)) : uiText('选择角色后出发', 'Choose a Character to Depart')}</span><span aria-hidden="true">→</span></button>
          </div>
        </footer>
      </div>`;
}

export function classPoolFilterHTML({ pool, poolFilter }) {
  const types = [...new Set(pool.map(card => card.type || '未分类'))];
  const items = [{ key: 'all', label: '全部', count: pool.length }, ...types.map(type => ({
    key: type, label: type, count: pool.filter(card => (card.type || '未分类') === type).length,
  }))];
  return items.map(({ key, label, count }) => `<button class="pool-filter${poolFilter === key ? ' active' : ''}" data-target-id="pool-filter-${escAttr(key)}" data-act="poolFilter" data-filter="${escAttr(key)}" aria-pressed="${poolFilter === key ? 'true' : 'false'}"><span>${esc(translateGameText(label))}</span><b>${count}</b></button>`).join('');
}

export function classPoolPagerHTML({ poolPage, totalPages, count }) {
  return `
      <button class="hs-btn sm" data-act="poolPrev"${poolPage <= 0 || totalPages <= 1 ? ' disabled' : ''}>${uiText('‹ 上一页', '‹ Previous')}</button>
      <span class="pool-pageinfo">${uiText('第', 'Page')} <b class="pool-page-now">${poolPage + 1}</b> / ${totalPages} ${uiText(`页 · 匹配 ${count} 张`, `· ${count} cards`)}</span>
      <button class="hs-btn sm" data-act="poolNext"${poolPage >= totalPages - 1 || totalPages <= 1 ? ' disabled' : ''}>${uiText('下一页 ›', 'Next ›')}</button>`;
}

export function classPoolPreviewHTML({ card:c, Cards }) {
  if (!c) return `<div class="pv-empty">[[icon:cards]]</div><p class="pv-hint">${uiText('请选择卡牌', 'Select a Card')}</p>`;
  return Cards.cardHTML(c, 'lg');
}

export function classPoolGridHTML({ cards, sel, Cards }) {
  if (!cards.length) return `<div class="pool-grid pool-grid-empty" id="poolGrid"><p>${uiText('没有匹配的卡牌', 'No Matching Cards')}</p></div>`;
  return `<div class="pool-grid" id="poolGrid">${cards.map(({ card: c, index }, i) => {
    const ro = Cards.rarityOf(c);   // 衍生牌全量扫卡库，单卡只调一次
    const name = displayCardName(c);
    return `<div class="pool-cell" data-card-id="${escAttr(c.id || `${sel}:${index}`)}"><span class="pool-rarity-tag${ro === '棱彩' ? ' prism' : ''}">${esc(translateGameText(ro))}</span><button class="lib-cardwrap pool-card-button${i === 0 ? ' selected' : ''}" data-act="poolZoom" data-i="${index}" aria-label="${escAttr(uiText(`查看 ${name} 详情`, `Inspect ${name}`))}">${Cards.cardHTML(c)}</button></div>`;
  }).join('')}</div>`;
}

export function classPoolHTML({ onCancel, story, name, poolCount, filteredCount, previewIndex, previewCard,
  confirmLabel, previewHTML, filterHTML, gridHTML, pagerHTML }) {
  return `
      <div class="pg cls-pool-page" data-base-departure="${!!onCancel}" style="--cls-color:${story ? story.color : '#69aec2'}">
        <header class="pg-head">
          ${linkedBackHTML('clsBack', uiText('返回人物选择', 'Back to Character Selection'), 'pool-back', 'button', { text:uiText('返回', 'Back'), cancel:true })}
          <div class="pool-archive-title"><h2>${uiText('人物卡池', 'Character Card Pool')}</h2></div>
          <div class="pool-head-stats"><span class="pool-head-caption">${esc(characterLabel(name))}</span><span class="pool-head-badge"><b>${poolCount}</b><small>${uiText('张', 'cards')}</small></span></div>
        </header>
        <div class="pool-main">
          <aside class="pool-index" aria-label="${uiText('卡牌筛选', 'Card Filters')}"><div class="pool-index-head"><b>${uiText('卡牌类型', 'Card Type')}</b></div><nav class="pool-filters" id="poolFilters" aria-label="${uiText('按卡牌类型筛选', 'Filter by Card Type')}">${filterHTML}</nav><p>${uiText('聚焦卡牌可预览，点击可查看详情。', 'Focus a card to preview it. Select it to open details.')}</p></aside>
          <section class="pool-catalog" aria-label="${uiText('卡牌列表', 'Card List')}">
            <div class="pool-catalog-head"><div><b>${uiText('卡牌列表', 'Card List')}</b></div><div class="pool-result-summary">${uiText('匹配', 'Matches')} <strong id="poolResultCount">${filteredCount}</strong> ${uiText('张', 'cards')}</div></div>
            ${gridHTML}
          </section>
          <aside class="pool-side">
            <div class="pv-head">
              <b class="pv-name">${uiText('卡牌预览', 'Card Preview')}</b>
            </div>
            <div class="pv-body" id="poolPreview" data-card-index="${previewIndex}" data-card-id="${escAttr(previewCard?.id || '')}" aria-live="polite">${previewHTML}</div>
          </aside>
        </div>
        <footer class="cls-foot cls-foot-pool">
          <div class="pool-pager" id="poolPager">${pagerHTML}</div>
          <button class="ov-btn ok" data-act="pickClass">${translateGameText(confirmLabel)}</button>
        </footer>
      </div>`;
}

export function classChoiceRetryHTML({ title, noticeHTML, buttonLabel }) {
  return `<div class="pg"><h2>${translateGameText(title)}</h2>${noticeHTML}<button class="ov-btn ok" data-act="retryClassConfirmation">${translateGameText(buttonLabel)}</button></div>`;
}
