import { uiText } from '../ui/game-language.js';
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
    { id: 'bag', name: uiText('出征背包', 'Expedition Backpack'), have: base.bagCap(), max: rules.bagMax, slots: 1, cost: rules.bagUpgradeWood, can: base.canUpgradeBag(), act: 'upBag', note: uiText('永久增加出征背包容量，每次出征均生效。', 'Permanently increases backpack capacity for every expedition.') },
    { id: 'stash', name: uiText('基地仓库', 'Base Warehouse'), have: base.stashCap(), max: rules.stashMax, slots: rules.stashUpgradeSlots, cost: rules.stashUpgradeWood, can: base.canUpgradeStash(), act: 'upStash', note: uiText('每张卡牌占一个仓库格。', 'Each card occupies one warehouse slot.') },
  ];
  const facility = facilities.find(item => item.id === selected);
  const maxed = facility.have >= facility.max;
  const target = Math.min(facility.max, facility.have + (maxed ? 0 : facility.slots));
  const buildState = maxed ? 'maxed' : facility.can ? 'ready' : 'blocked';
  const runes = base.data.runes?.length || 0;
  const runeCost = facility.id === 'stash' && !maxed && facility.have >= (rules.stashRuneSlotFrom || 50) ? (rules.stashRuneSlotCost || 2) : 0;
  const missingWood = facility.cost - base.data.wood;
  const missingRunes = runeCost - runes;
  const why = maxed ? '' : [
    missingWood > 0 ? uiText(`木材不足，还需 ${missingWood}`, `Need ${missingWood} more wood.`) : '',
    missingRunes > 0 ? uiText(`符文不足，还需 ${missingRunes}`, `Need ${missingRunes} more rune${missingRunes === 1 ? '' : 's'}.`) : '',
  ].filter(Boolean).join(' · ');
  const unit = uiText('格', 'slots');
  const currentCapacity = uiText(`当前 ${facility.have} / ${facility.max} 格`, `Current capacity: ${facility.have} / ${facility.max} slots`);
  const upgradeCapacity = maxed ? '' : uiText(`，扩建后 ${target} 格`, ` · After upgrade: ${target} slots`);
  const costs = [{name:uiText('木材', 'Wood'), icon:'wood', have:base.data.wood, need:facility.cost}];
  if (runeCost) costs.push({name:uiText('符文', 'Runes'), icon:'rune', have:runes, need:runeCost});
  return `<div class="facilities-v2 facilities-v12" data-facility="${facility.id}" data-build-state="${buildState}">
    <header class="camp-section-head"><h2>${uiText('建设', 'Facilities')}</h2></header>
    <div class="facility-layout">
      <nav class="facility-map" aria-label="${uiText('可扩建设施', 'Upgradeable Facilities')}">
        ${facilities.map(item => `<button type="button" class="facility-tile${selected === item.id ? ' on' : ''}" data-act="campFacility" data-view-key="facility/${item.id}" data-id="${item.id}" aria-pressed="${selected === item.id}">
          <h3>${baseIcon(item.id === 'bag' ? 'expedition' : 'warehouse')}${item.name}</h3>
        </button>`).join('')}
      </nav>
      <div class="facility-spread">
        <section class="facility-v12-stage" aria-label="${facility.name}">
          <h3 class="facility-plan-name">${facility.name}</h3>
          <div class="facility-v12-object">${facilityIllustration(facility.id)}</div>
          <div class="facility-v12-caption">
            <div class="facility-ruler-label"><span>${uiText('容量刻度', 'Capacity Scale')}</span><span>0 — ${facility.max} ${unit}</span></div>
            <p class="facility-description">${facility.note}</p>
            <div class="facility-track" data-capacity-preview aria-hidden="true" title="${currentCapacity}${upgradeCapacity}">
              <i style="width:${facility.have / facility.max * 100}%"></i>
              <i class="facility-plan-segment" style="left:${facility.have / facility.max * 100}%;width:${(target - facility.have) / facility.max * 100}%"></i>
            </div>
          </div>
        </section>
        <aside class="facility-details" aria-label="${uiText(`${facility.name}扩建详情`, `${facility.name} Upgrade Details`)}">
          <div class="facility-benefit">
            <div class="facility-capacity-heading"><h4>${uiText('容量', 'Capacity')}</h4>${maxed ? '' : `<span>${uiText('上限', 'Max')} ${facility.max} ${unit}</span>`}</div>
            <div class="facility-capacity"><span>${uiText('当前', 'Current')}</span><b>${facility.have}<small> ${unit}</small></b></div>
            ${maxed ? '' : `<span class="facility-change-arrow" aria-hidden="true">→</span><div class="facility-capacity facility-capacity-next"><span>${uiText('扩建后', 'After Upgrade')}</span><b>${target}<small> ${unit}</small></b></div>`}
          </div>
          ${maxed ? '' : `<div class="facility-v12-costs">
            <div class="facility-cost-heading"><h4>${uiText('施工用料', 'Materials Required')}</h4><span>${uiText('持有 / 需要', 'Owned / Required')}</span></div>
            ${linkedCostsHTML(costs, '', row => baseIcon(row.icon))}
          </div>`}
          <div class="facility-v12-confirm">
            ${why ? `<p class="hint" id="facility-upgrade-reason" role="status">${esc(why)}</p>` : ''}
            <button type="button" class="mini-btn ok base-command base-command-primary" data-act="${facility.act}"${why ? ' aria-describedby="facility-upgrade-reason"' : ''}${facility.can ? '' : ' disabled'}>
              ${maxed ? '<span aria-hidden="true">✓</span>' : baseHomeIconV10('upgrade')}
              <span class="base-command-label">${maxed ? uiText('已达上限', 'Fully Upgraded') : uiText('确认扩建', 'Confirm Upgrade')}</span>
            </button>
            ${base.data.wood < facility.cost && !maxed ? `<p class="hint">${uiText('可在基地交易所补充木材。', 'Buy wood at the Exchange.')}</p>` : ''}
          </div>
        </aside>
      </div>
    </div>
  </div>`;
}
