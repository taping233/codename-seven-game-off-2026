import { esc } from '../core/shared.js';
import { MAP } from '../run/game.session.js';
import { baseIcon, facilityIllustration } from './hub.visuals.js';
import { baseHomeIconV10 } from './hub.home-icons-v10.js';
import { linkedCostsHTML } from '../ui/home-linked-interactions.js';

let selected = 'bag';
export function selectFacility(id) { if (id === 'bag' || id === 'stash') selected = id; }
export function facilitiesHTML() {
  const base = window.SDT.Base, rules = MAP.rules;
  const facilities = [
    { id: 'bag', name: '出征背包', unit: '格', have: base.bagCap(), max: rules.bagMax, slots: 1, cost: rules.bagUpgradeWood, can: base.canUpgradeBag(), act: 'upBag', note: '永久增加出征背包容量，每次出征均生效。' },
    { id: 'stash', name: '基地仓库', unit: '格', have: base.stashCap(), max: rules.stashMax, slots: rules.stashUpgradeSlots, cost: rules.stashUpgradeWood, can: base.canUpgradeStash(), act: 'upStash', note: '每张卡牌占一个仓库格。' },
  ];
  const facility = facilities.find(item => item.id === selected);
  const maxed = facility.have >= facility.max;
  const target = Math.min(facility.max, facility.have + (maxed ? 0 : facility.slots));
  const buildState = maxed ? 'maxed' : facility.can ? 'ready' : 'blocked';
  const runes = base.data.runes?.length || 0;
  const runeCost = facility.id === 'stash' && !maxed && facility.have >= (rules.stashRuneSlotFrom || 50) ? (rules.stashRuneSlotCost || 2) : 0;
  const why = maxed ? '' : [base.data.wood < facility.cost ? `木材不足，还需 ${facility.cost - base.data.wood}` : '', runes < runeCost ? `符文不足，还需 ${runeCost - runes}` : ''].filter(Boolean).join(' · ');
  const costs = [{name:'木材', icon:'wood', have:base.data.wood, need:facility.cost}];
  if (runeCost) costs.push({name:'符文', icon:'rune', have:runes, need:runeCost});
  return `<div class="facilities-v2 facilities-v12" data-facility="${facility.id}" data-build-state="${buildState}">
    <header class="camp-section-head"><h2>建设</h2></header>
    <div class="facility-layout">
      <nav class="facility-map" aria-label="可扩建设施">
        ${facilities.map(item => `<button type="button" class="facility-tile${selected === item.id ? ' on' : ''}" data-act="campFacility" data-view-key="facility/${item.id}" data-id="${item.id}" aria-pressed="${selected === item.id}">
          <h3>${baseIcon(item.id === 'bag' ? 'expedition' : 'warehouse')}${item.name}</h3>
        </button>`).join('')}
      </nav>
      <div class="facility-spread">
        <section class="facility-v12-stage" aria-label="${facility.name}">
          <h3 class="facility-plan-name">${facility.name}</h3>
          <div class="facility-v12-object">${facilityIllustration(facility.id)}</div>
          <div class="facility-v12-caption">
            <div class="facility-ruler-label"><span>容量刻度</span><span>0 — ${facility.max} 格</span></div>
            <p class="facility-description">${facility.note}</p>
            <div class="facility-track" data-capacity-preview aria-hidden="true" title="当前 ${facility.have} / ${facility.max} 格${maxed ? '' : `，扩建后 ${target} 格`}">
              <i style="width:${facility.have / facility.max * 100}%"></i>
              <i class="facility-plan-segment" style="left:${facility.have / facility.max * 100}%;width:${(target - facility.have) / facility.max * 100}%"></i>
            </div>
          </div>
        </section>
        <aside class="facility-details" aria-label="${facility.name}扩建详情">
          <div class="facility-benefit">
            <div class="facility-capacity-heading"><h4>容量</h4>${maxed ? '' : `<span>上限 ${facility.max} 格</span>`}</div>
            <div class="facility-capacity"><span>当前</span><b>${facility.have}<small> ${facility.unit}</small></b></div>
            ${maxed ? '' : `<span class="facility-change-arrow" aria-hidden="true">→</span><div class="facility-capacity facility-capacity-next"><span>扩建后</span><b>${target}<small> ${facility.unit}</small></b></div>`}
          </div>
          ${maxed ? '' : `<div class="facility-v12-costs">
            <div class="facility-cost-heading"><h4>施工用料</h4><span>持有 / 需要</span></div>
            ${linkedCostsHTML(costs, '', row => baseIcon(row.icon))}
          </div>`}
          <div class="facility-v12-confirm">
            ${why ? `<p class="hint" id="facility-upgrade-reason" role="status">${esc(why)}</p>` : ''}
            <button type="button" class="mini-btn ok base-command base-command-primary" data-act="${facility.act}"${why ? ' aria-describedby="facility-upgrade-reason"' : ''}${facility.can ? '' : ' disabled'}>
              ${maxed ? '<span aria-hidden="true">✓</span>' : baseHomeIconV10('upgrade')}
              <span class="base-command-label">${maxed ? '已达上限' : '确认扩建'}</span>
            </button>
            ${base.data.wood < facility.cost && !maxed ? '<p class="hint">可在基地交易所补充木材。</p>' : ''}
          </div>
        </aside>
      </div>
    </div>
  </div>`;
}
