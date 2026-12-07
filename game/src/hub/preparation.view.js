import { translateGameText, uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';
import { esc as escRaw } from '../core/shared.js';
import { preparationStacks, previewDeployment } from './preparation.commands.js';
import { departureStackKey } from './base-departure.commands.js';
import { getSources } from './preparation.sources.js';
import { syncViewChildren } from '../ui/view-children-sync.js';
import { decisionSummaryHTML } from '../ui/decision-summary.js';

// 空值容错（?? ''）是本域展示策略，叠在 core/shared.js 权威转义之上
const esc = value => escRaw(value ?? '');

const optionList = (items, selected, emptyLabel) => `<option value="">${esc(emptyLabel)}</option>${(items || []).map(item => `<option value="${esc(item.id)}"${item.id === selected ? ' selected' : ''}>${esc(item.name || item.id)}</option>`).join('')}`;
const statusText = item => item.status === 'ready' ? uiText(`仓库有 ${item.availableCount} 张`, `${item.availableCount} in the Warehouse`) : item.status === 'forbidden' ? uiText('职业卡不可带入', 'Class Cards Cannot Be Taken') : uiText(`缺少 ${Math.max(0, item.requestedCount - item.availableCount)} 张`, `Missing ${Math.max(0, item.requestedCount - item.availableCount)}`);
const snapshotLabel = card => [card.name ? displayCardName(card) : card.id, translateGameText(card.rarity), Number.isFinite(card.cost) ? uiText(`${card.cost} 费`, `${card.cost} Energy`) : ''].filter(Boolean).join(' · ');

function renderPick(pick, model, preview) {
  const matches = item => item.card.cardId === pick.card.cardId && (item.card.variantKey || '') === (pick.card.variantKey || '');
  const hit = preview?.resolvedPicks?.find(matches);
  const option = model.cardOptions?.find(matches);
  const name = option?.label || displayCardName({ id:pick.card.cardId, name:hit?.name || pick.name || pick.card.cardId });
  const allocation = hit?.allocations?.map(item => `${snapshotLabel(item.card)} ×${item.count}`).join(uiText('；', '; '));
  return `<div class="prep-pick ${esc(hit?.status || '')}"><span><b>${esc(name)}</b> ×${pick.count}</span><small>${hit ? esc(statusText(hit)) : uiText('尚未预览', 'Preview Pending')}${pick.card.variantKey ? uiText(' · 指定版本', ' · Specific Variant') : uiText(' · 基础优先', ' · Base Variant Preferred')}${allocation ? uiText(` · 实配 ${esc(allocation)}`, ` · Assigned ${esc(allocation)}`) : ''}</small><button class="ui-control" data-ui-action="secondary" data-action="preset-pick-remove" data-card-id="${esc(pick.card.cardId)}" data-variant-key="${esc(pick.card.variantKey || '')}" aria-label="${esc(uiText(`移除 ${name}`, `Remove ${name}`))}">${uiText('移除', 'Remove')}</button></div>`;
}

// 预设摘要的资格提示：canStart 还卡在人物/宠物的收录与拥有上时给出一行原因，
// 否则玩家只看到「需要处理 · 0 缺失 · 0 禁带」无从修复
function qualificationHints(q) {
  if (!q) return '';
  const hints = [];
  if (q.characterId) {
    if (!q.characterKnown) hints.push(uiText('找不到该人物', 'Character Not Found'));
    else if (!q.characterOwned) hints.push(uiText('尚未解锁该人物', 'Character Locked'));
  }
  if (q.petId) {
    if (!q.petKnown) hints.push(uiText('找不到该伙伴', 'Companion Not Found'));
    else if (!q.petOwned) hints.push(uiText('尚未获得该伙伴', 'Companion Not Acquired'));
  }
  return hints.length ? `<small class="prep-qual-hint">${esc(hints.join(' · '))}</small>` : '';
}

function renderPreset(preset, model) {
  const preview = preset.preview;
  const character = model.characterOptions?.find(item => item.id === preset.characterId)?.name || uiText('未选择人物', 'No Character Selected');
  const effectivePet = model.petOptions?.find(item => item.id === preview?.effectivePetId)?.name || uiText('无伙伴', 'No Companion');
  const pet = preset.petId ? effectivePet : uiText(`沿用当前伙伴（${effectivePet}）`, `Keep current companion (${effectivePet})`);
  const slots = preview && `${preview.costs.slotsUsed}${Number.isFinite(preview.costs.bagCapacity) ? `/${preview.costs.bagCapacity}` : ''}`;
  const facts = preview ? [
    uiText(`带入 ${preview.costs.stashCards} 张`, `Cards to bring: ${preview.costs.stashCards}`),
    uiText(`占 ${slots} 格${preview.costs.extraStackSlots ? `（同名超限多占 ${preview.costs.extraStackSlots} 格）` : ''}`, `Slots used: ${slots}${preview.costs.extraStackSlots ? ` (${preview.costs.extraStackSlots} extra for stack overflow)` : ''}`),
    uiText(`缺少 ${preview.missing.length} 种卡牌`, `Missing card types: ${preview.missing.length}`),
    uiText(`${preview.forbidden.length} 种卡牌不可带入`, `Ineligible card types: ${preview.forbidden.length}`),
  ] : [uiText('请先预览方案', 'Preview This Preset First')];
  return `<section class="prep-preset" data-preset="${esc(preset.id)}">
    <header class="prep-preset-head"><div><h3>${esc(preset.name || uiText('出征方案', 'Expedition Preset'))}</h3><p>${esc(character)} · ${esc(pet)} · ${uiText(`${preset.picks.length} 种卡牌`, `${preset.picks.length} distinct ${preset.picks.length === 1 ? 'card' : 'cards'}`)}</p></div></header>
    <details class="prep-preset-editor" data-preset-editor="${esc(preset.id)}"><summary>${uiText('编辑人物与卡牌', 'Edit Character and Cards')}</summary><div class="prep-editor-body"><label class="prep-name">${uiText('方案名', 'Preset Name')}<input maxlength="24" data-field="name" value="${esc(preset.name)}"></label>
    <div class="prep-fields"><label>${uiText('人物', 'Characters')}<select data-field="characterId">${optionList(model.characterOptions, preset.characterId, uiText('未选择人物', 'No Character Selected'))}</select></label><label>${uiText('伙伴', 'Companion')}<select data-field="petId">${optionList(model.petOptions, preset.petId, uiText('沿用当前伙伴', 'Keep Current Companion'))}</select></label></div>
    <div class="prep-picks">${preset.picks.length ? preset.picks.map(pick => renderPick(pick, model, preview)).join('') : `<p class="prep-empty">${uiText('还没有选择带入卡牌。', 'No cards selected for the expedition.')}</p>`}</div>
    <div class="prep-add"><select data-role="card-add">${optionList(model.cardOptions, null, uiText('选择仓库卡牌', 'Choose a Warehouse Card'))}</select><input data-role="count-add" type="number" min="1" max="99" value="1" aria-label="${uiText('数量', 'Quantity')}"><button class="ui-control" data-ui-action="secondary" data-action="preset-pick-add">${uiText('加入预设', 'Add to Preset')}</button></div>
    </div></details>
    ${decisionSummaryHTML({status:preview?.canStart ? uiText('可以应用', 'Ready to Apply') : preview ? uiText('需要处理', 'Needs Attention') : uiText('尚未预览', 'Preview Pending'),facts,ready:!!preview?.canStart,className:'prep-summary',actions:`<button class="ui-control" data-ui-action="secondary" data-action="preset-preview"${model.busy ? ' disabled' : ''}>${uiText('重新预览', 'Preview Again')}</button><button class="ui-control prep-apply" data-ui-action="primary" data-action="preset-apply"${preview?.canStart && !model.busy ? '' : ' disabled'}>${uiText('应用到整备', 'Apply to Expedition')}</button>`})}
    ${preview ? qualificationHints(preview.qualification) : ''}
    ${preview?.errors?.includes('BAG_CAPACITY_EXCEEDED') ? `<p class="prep-qual-hint">${preview.costs.ordinarySlots > preview.costs.baseCapacity ? uiText('普通背包容量不足。珍珠盒只收资源卡。', 'Not enough backpack space. The Pearl Box only holds resource cards.') : uiText('背包容量不足，请减少携带卡牌或扩建背包。', 'Not enough backpack space. Bring fewer cards or upgrade your backpack.')}</p>` : ''}
    <p class="prep-empty prep-next-step">${uiText('应用后，在出征整备确认人物、伙伴和卡牌。', 'After applying, confirm your character, companion and cards in Expedition Preparation.')}</p>
  </section>`;
}

function sourceLabel(source) {
  const english = {
    'random-obtainable-pool': 'May appear in random rewards, discoveries or shops that use the general card pool.',
    'matching-class-pool': 'May appear at Campfires, Loot Sites or Altars that draw from your class pool.',
    'matching-ability-pool': 'May appear in your class’s ability reward pool.',
  };
  return source.certainty === 'known' ? uiText(source.conditions, english[source.sourceId] || 'Source Unknown') : uiText('来源未确认', 'Source Unknown');
}

function render(model) {
  return `<section class="preparation-module" aria-label="${uiText('收藏目标与出征预设', 'Collection Goals and Expedition Presets')}">
    <header class="prep-goals-head"><h3>${uiText('收藏目标', 'Collection Goals')}</h3><span class="prep-count">${uiText(`追踪 ${(model.goals || []).length}/3`, `Tracking ${(model.goals || []).length}/3`)}</span></header>
    ${model.error ? `<p class="prep-error" role="alert">${esc(model.error)}</p>` : ''}
    <div class="prep-goals">${(model.goals || []).map(goal => `<article><div><b>${esc(goal.name || goal.id)}</b><p>${esc(goal.sourceLabel || uiText('来源未确认', 'Source Unknown'))}</p></div><button class="ui-control" data-ui-action="secondary" data-action="goal-remove" data-target-id="${esc(goal.id)}">${uiText('取消追踪', 'Stop Tracking')}</button></article>`).join('') || `<p class="prep-empty">${uiText('未追踪目标', 'No Tracked Goals')}</p>`}</div>
    <div class="prep-goal-add"><select data-role="goal-add">${optionList(model.targetOptions, null, uiText('选择收藏目标', 'Choose a Collection Goal'))}</select><button class="ui-control" data-ui-action="secondary" data-action="goal-add"${(model.goals || []).length >= 3 ? ' disabled' : ''}>${uiText('加入追踪', 'Track Goal')}</button></div>
    <div class="prep-presets">${(model.presets || []).map(preset => renderPreset(preset, model)).join('')}</div>
  </section>`;
}

/** @param {import('./preparation.types.js').ViewOptions} [options] */
export function buildPreparationViewModel({ baseSnapshot, preparation, cardCatalog = [], characters = [], pets = [], catalogVersion = 'unknown', mode = baseSnapshot?.selMode || 'standard', bagCapacity = Infinity, starterCount = 5, starterCard, busy = false, error = '' } = {}) {
  const prep = preparation || { tracked: [], presets: [] };
  const byId = new Map(cardCatalog.map(card => [card.id, card]));
  const goals = (prep.tracked || []).map(id => {
    const card = byId.get(id); const source = getSources(id, catalogVersion, cardCatalog)[0];
    return { id, name: card ? displayCardName(card) : id, sourceLabel: sourceLabel(source), source };
  });
  const characterOptions = characters.map(item => ({ id: item.id, name: translateGameText(item.name) || item.id, owned: !!baseSnapshot?.characters?.[item.id] }));
  const petOptions = pets.map(item => ({ id: item.id, name: translateGameText(item.name) || item.id, owned: !!baseSnapshot?.pets?.[item.id] }));
  const stacks = preparationStacks(baseSnapshot), options = new Map(), versions = new Map(), totalsById = new Map();
  for (const stack of stacks) {
    const cardId = stack.card.id, variantKey = stack.variantKey || stack.card.variantKey || '';
    if (stack.card.rarity !== '职业') totalsById.set(cardId, (totalsById.get(cardId) || 0) + stack.count);
    const key = JSON.stringify([cardId, variantKey]), prior = options.get(key);
    if (prior) { prior.count += stack.count; continue; }
    const version = (versions.get(cardId) || 0) + 1;
    versions.set(cardId, version);
    const details = variantKey ? uiText(`版本 ${version}`, `Variant ${version}`) : uiText('基础优先', 'Base Variant Preferred');
    const label = uiText(`${snapshotLabel(stack.card)}（${details}）`, `${snapshotLabel(stack.card)} (${details})`);
    options.set(key, { id: departureStackKey(stack), card: { cardId, ...(variantKey ? { variantKey } : {}) }, label, name: '', count: stack.count });
  }
  const cardOptions = [...options.values()].map(option => ({ ...option, name: `${option.label} · ${uiText('库存', 'In stock')} ${option.card.variantKey ? option.count : totalsById.get(option.card.cardId) || 0}` }));
  const presets = (prep.presets || []).map(preset => ({ ...preset, picks: preset.picks || [], preview: previewDeployment({ baseSnapshot, preset, mode, cardCatalog, characters, pets, bagCapacity, starterCount, starterCard }) }));
  return Object.freeze({ goals, targetOptions: cardCatalog.map(card => ({ id: card.id, name: card.name ? displayCardName(card) : card.id })), presets, characterOptions, petOptions, cardOptions, busy, error });
}

/** @param {HTMLElement} root @param {{model?: ReturnType<typeof buildPreparationViewModel>, onIntent?: (intent: import('./preparation.types.js').Intent) => void}} [options] */
export function mountPreparationView(root, { model, onIntent = () => {} } = {}) {
  if (!root || typeof root.addEventListener !== 'function') throw new TypeError('mountPreparationView 需要 DOM root');
  let current = model || { goals: [], presets: [], cardOptions: [], busy: false };
  const emit = (type, payload = {}) => onIntent({ type, payload });
  const click = event => {
    const button = event.target.closest?.('[data-action]'); if (!button || !root.contains(button) || button.disabled || current.busy) return;
    const presetRoot = button.closest('[data-preset]'); const presetId = presetRoot?.dataset.preset;
    const action = button.dataset.action;
    if (action === 'goal-add') emit(action, { targetId: /** @type {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} */ (root.querySelector('[data-role="goal-add"]'))?.value || '' });
    else if (action === 'goal-remove') emit(action, { targetId: button.dataset.targetId });
    else if (action === 'preset-pick-add') {
      const key = presetRoot.querySelector('[data-role="card-add"]')?.value;
      const option = current.cardOptions?.find(item => item.id === key);
      emit(action, { presetId, cardId: option?.card.cardId || '', variantKey: option?.card.variantKey || '', count: Number(presetRoot.querySelector('[data-role="count-add"]')?.value || 1) });
    }
    else if (action === 'preset-pick-remove') emit(action, { presetId, cardId: button.dataset.cardId, variantKey: button.dataset.variantKey || '' });
    else emit(action, { presetId });
  };
  const change = event => { const field = event.target.dataset?.field; const presetId = event.target.closest?.('[data-preset]')?.dataset.preset; if (field && presetId && !current.busy) emit('preset-field', { presetId, field, value: event.target.value }); };
  const paint = () => {
    const expanded = new Set([...root.querySelectorAll('details[data-preset-editor][open]')].map(item => item.getAttribute('data-preset-editor')));
    const template = root.ownerDocument.createElement('template');
    template.innerHTML = render(current);
    if (current.busy) for (const control of template.content.querySelectorAll('[data-field], [data-action]')) control.setAttribute('disabled', '');
    syncViewChildren(root, template.content, { preserveValue: element => element.hasAttribute('data-role') });
    for (const item of /** @type {NodeListOf<HTMLDetailsElement>} */ (root.querySelectorAll('details[data-preset-editor]'))) item.open = expanded.has(item.getAttribute('data-preset-editor'));
    root.setAttribute('aria-busy', /** @type {typeof current & {busy?:boolean}} */ (current).busy ? 'true' : 'false');
  };
  root.addEventListener('click', click); root.addEventListener('change', change); paint();
  return { update(nextModel) { current = nextModel || { goals: [], presets: [], cardOptions: [], busy: false }; paint(); }, dispose() { root.removeEventListener('click', click); root.removeEventListener('change', change); root.replaceChildren(); } };
}
