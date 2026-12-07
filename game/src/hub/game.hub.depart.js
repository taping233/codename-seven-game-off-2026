import { displayCardName } from '../cards/card-language.js';
import { uiText, translateGameText } from '../ui/game-language.js';
/* 由 game.hub.js 拆出（2026-09-22 六文件重构批3）：出发页与出征整备流
 * （hubDeployHTML / openDepartPrep / renderDepartPrep + deployPick 暂存态）。
 * renderHub 回调经 game.hub.bridge.js 的 slots 间接调用，本文件不 import 壳。 */
const SDT = window.SDT;
const UI = window.SDT.UI;
import { characterFor } from '../core/characters.js';
import { esc } from '../core/shared.js';
import { MAP } from '../run/game.session.js';
import { escAttr } from '../core/shared.js';
import { MODES, game, newRun, requestClassChoice } from '../run/game.session.js';
import { Sfx, _set_cardPageOpen } from './game.cardslib.js';
import { slots as hubBridge } from './game.hub.bridge.js';   // 别名防局部 slots（槽位数）遮蔽——实机 depBack 曾因此 TypeError
import { bindDepartureFilters, updateDepartureView } from './departure.view-updates.js';
import { departurePickAvailability, departurePickAvailabilities, departureSummary, previewRecommendedDeparture } from './departure.summary.js';
import { actionModeName, baseHomeV3HTML } from './hub.home-v3.js';
import { enterDepartureCut, enterDepartureStep, startDepartureHandoff } from '../ui/departure-transition.js';
import { linkedBackHTML } from '../ui/home-linked-interactions.js';
import '../../css/departure-selected.css';
import { bindDepartureDrag } from './departure.drag.js';
import { createDepartureStackLookup, departureStackKey, findDepartureStack } from './base-departure.commands.js';
import { deployPick, replaceDeployPick } from './departure.selection-state.js';
import { stackCapOf } from '../core/card-capacity.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { captureBattleContext } from '../battle/battle-loader.js';
import { createHubOperationScope, runHubOperation } from './hub.presentation.js';
import { createOperationNotice } from '../ui/operation-notice.js';
import '../../css/roster-reference.css';
const departureFaces = new WeakMap();
const recommendationViews = new WeakMap();
function renderDepartureCard(card) {
  let signature;
  try { signature = JSON.stringify(card); }
  catch { return SDT.Cards.cardHTML({ ...card }, 'sm'); }
  let face = departureFaces.get(card);
  if (!face || face.signature !== signature) {
    face = { signature, card:{ ...card } };
    departureFaces.set(card, face);
  }
  return SDT.Cards.cardHTML(face.card, 'sm');
}
  // 基地首页：房间入口、行动难度与出征整备。
  function hubDeployHTML(renderContext = undefined, viewedCharacter = 'wu') {
    const B = SDT.Base;
    const prepared = !!(deployCharacter && deploymentCurrent(B));
    const character = characterFor(prepared ? deployCharacter : viewedCharacter) || characterFor('wu');
    return baseHomeV3HTML({ renderContext, base:B, meta:SDT.Meta, modes:MODES,
      mode:MODES[B.data.selMode] ? B.data.selMode : 'standard', prepared,
      character, portrait:SDT.Art.classArt(character.id),
      picks:deploymentCurrent(B) ? Object.values(deployPick || {}).reduce((sum, count) => sum + count, 0) : 0 });
  }

  // ---------- 出征整备：先选择人物，再选择从仓库携带的卡牌 ----------
  // 带入背包的卡牌才能在战斗中使用；「初始攻击」固定携带、不入库也不会出现在这里。
  // 共享选择引用归纯状态模块；本页仍负责规范化和完整整备生命周期。
  let deployPickFresh = false;   // 整备入口刚注入过预设选择（随后打开整备页时保留）
  async function setDeployPick(v, { characterId = null, petId = null } = {}, isCurrent = () => true) {
    if (deploymentCurrent(SDT.Base) && (deployRecovery || deploySubmitting)) return false;
    const character = characterId ? characterFor(characterId) : null;
    if (characterId && !character) return false;
    const base = SDT.Base, slot = base.slot, generation = departureGeneration, baseGeneration = base._selectionGeneration;
    if (petId && !await base.setPet(petId)) return false;
    if (SDT.Base !== base || base.slot !== slot || base._selectionGeneration !== baseGeneration || generation !== departureGeneration || !isCurrent()) return false;
    departureGeneration++;
    replaceDeployPick(v == null ? null : Object.fromEntries(Object.entries(v).map(([key, count]) => {
      const stack = findDepartureStack(SDT.Base.data.stash, key);
      return [stack ? departureStackKey(stack) : key, count];
    })));
    deployPickFresh = true; deploymentSlot = base.slot; deploymentBase = base; deploymentBaseGeneration = baseGeneration;
    deployCharacter = character?.rulesetId || null; deployStart = null;
    return true;
  }
  let deployCharacter = null;
  let deployStart = null;
  let deploymentSlot = null;
  let deploymentBase = null, deploymentBaseGeneration = null;
  const deploymentCurrent = base => deploymentBase === base && deploymentSlot === base.slot && deploymentBaseGeneration === base._selectionGeneration;
  let deploySubmitting = false;
  let deployRecovery = null;
  let deployHint = '';      // 页内提示（容量不足等）
  let hintOwner = null;
  const hintSurfaces = new WeakMap();
  const setDeployHint = (html, owner = null) => { deployHint = html; hintOwner = owner; };
  let deployRecommendation = null, deployUndo = null;
  let deployFilters = { rarity: '', type: '', cost: '' }; // 筛选只属于本次整备，不写存档。
  let departureGeneration = 0;
  let departureEntry = null;
  let deployJustOpened = false;   // 出发准备页刚打开（只播一次入场动画）

  function openDepartPrep({ chooseAgain = false, isCurrent:sourceCurrent = /** @type {() => boolean} */ (() => true) } = {}) {
    if (!sourceCurrent()) return false;
    if (departureEntry?.slot === SDT.Base.slot && departureEntry.current() && !departureEntry.picked) return departureEntry.promise;
    if ((!chooseAgain || deployRecovery) && deploymentCurrent(SDT.Base) && deployCharacter && deployStart && deployPick) {
      deploySubmitting = false;
      deployJustOpened = true; renderDepartPrep();
      enterDepartureCut(document.getElementById('depMain'));
      return !!document.getElementById('depMain') && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing');
    }
    const generation = ++departureGeneration;
    const base = SDT.Base, slot = base.slot, baseGeneration = base._selectionGeneration;
    const current = () => departureGeneration === generation && SDT.Base === base && base._selectionGeneration === baseGeneration && base.slot === slot && deploymentCurrent(base);
    if (!deploymentCurrent(base)) {
      deploymentSlot = slot; deploymentBase = base; deploymentBaseGeneration = baseGeneration;
      replaceDeployPick(null); deployCharacter = null; deployStart = null; deployPickFresh = false;
      deployRecovery = null;
    }
    deploySubmitting = false;
    game.state = 'modal';
    setDeployHint('');
    deployRecommendation = null; deployUndo = null;
    if (deployPickFresh || !deployPick) deployFilters = { rarity: '', type: '', cost: '' };
    // 预设应用链路（applyPicks → openDeparture）刚注入的选择必须保留：
    // 此前无条件清空，应用预设后确认出发只携带初始攻击（09-30 深审 ROOT-01）
    if (!deployPick) replaceDeployPick({});
    deployPickFresh = false;
    deployJustOpened = true;   // 页面初次打开时播放入场动画
    // 2026-09-07 留言：仓库卡牌不再自动塞进背包——全部留在左侧，由玩家自己拖
    let entry;
    const choice = requestClassChoice({
      onPresented: () => {
        if (!current()) return;
        const page = document.querySelector('#overlay .cls2-page');
        if (chooseAgain) enterDepartureStep(page, -1);
        else enterDepartureCut(page);
      },
      isCurrent: current,
      isConfirmationCurrent: () => current() && !!document.getElementById('depMain') && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing'),
      initialCharacter: deployCharacter,
      onCancel: () => current() ? hubBridge.renderHub() : false,
      onSelect: (cl, start) => {
        if (!current()) return false;
        deployCharacter = cl;
        deployStart = start;
        renderDepartPrep();
        const stage = document.getElementById('depMain');
        if (!current() || !stage?.isConnected || UI.el.overlay.hidden || UI.el.overlay.classList.contains('closing')) return false;
        if (entry) entry.picked = true;
        enterDepartureStep(stage, 1);
        return true;
      },
      beforeConfirm: async () => {
        const stage = document.getElementById('depMain');
        if (!current() || !deployStart || !stage || UI.el.overlay.hidden || UI.el.overlay.classList.contains('closing')) return false;
        if (!deployRecovery && Object.entries(deployPick || {}).some(([key, count]) => {
          if (!(count > 0)) return false;
          const stack = findDepartureStack(SDT.Base.data.stash, key);
          return !stack || stack.count < count;
        })) {
          deploySubmitting = false;
          setDeployHint(uiText('[[icon:cross]] 仓库库存或卡堆身份已变化，请重新检查携带选择后出发。', '[[icon:cross]] Your warehouse or card stacks changed. Review your selection before departing.'));
          deployJustOpened = true; renderDepartPrep();
          return false;
        }
        if (!deployRecovery && !departurePreview().capacityOk) {
          deploySubmitting = false;
          setDeployHint(uiText('普通卡牌占用基础格，额外容量仅放资源。请移出超出容量的卡牌后出发。', 'Regular cards use standard slots. The extra slots only hold resources. Remove excess cards before departing.'));
          renderDepartPrep();
          return false;
        }
        const mode = deployRecovery?.mode || SDT.Base.data.selMode;
        const picks = { ...(deployPick || {}) };
        const confirmedOptions = departureOptions();
        const started = await newRun(mode, picks, { skipClassChoice: true,
          characterId: characterFor(deployCharacter)?.id || null,
          onRecoveryRequired: snapshot => {
            if (!current() || !stage.isConnected || document.getElementById('depMain') !== stage || UI.el.overlay.hidden || UI.el.overlay.classList.contains('closing')) return;
            deployRecovery ||= { ...snapshot, stash: confirmedOptions.stash.map(stack => ({ ...stack, card:{ ...stack.card } })),
              pet:confirmedOptions.pet, capacity:confirmedOptions.capacity };
            replaceDeployPick({ ...deployRecovery.picks });
          },
          isCurrent: () => current() && stage.isConnected && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing'),
          isPublicationCurrent:current,
        });
        if (!current() || !stage.isConnected) return false;
        if (started === false) {
          deploySubmitting = false;
          document.getElementById('depMain')?.classList.remove('dep-tearing');
          const button = document.querySelector('#depMain [data-act="confirmDeploy"]');
          if (button) /** @type {HTMLButtonElement} */ (button).disabled = false;
          setDeployHint(deployRecovery
            ? uiText('[[icon:cross]] 本次出征已开始保存，原人物与携带已固定；请继续本次出征，或返回选档恢复。', '[[icon:cross]] Expedition saving has started and your loadout is locked. Continue the expedition or recover it from Save Selection.')
            : uiText('[[icon:cross]] 出征存档尚未完成，携带选择已保留；可调整后重试。', '[[icon:cross]] Could not finish saving. Your loadout was kept. Adjust it or try again.'));
          renderDepartPrep();
          return false;
        }
        const finishPublishedDeparture = async ownsPage => {
          if (!current() || !ownsPage()) return false;
          replaceDeployPick(null);
          deployRecovery = null;
          deployStart = null;
          // 已发布远征的后续只处理教学和提示，人物确认沿原入口继续。
          const runCurrent = captureBattleContext(game);
          try {
            if (!base.data.ammoTaught) {
              const taught = await saveRunCheckpoint(() => base.markAmmoTaught?.());
              if (!current() || !ownsPage() || !runCurrent()) return false;
              if (!taught) UI.log(uiText('教学记录未保存，远征已保留；下次进入时可重试。', 'Tutorial progress could not be saved. Your expedition was kept. Try again next time.'), 'warn');
            }
          } catch (error) { console.warn('[departure] 出征已保存，教学提示未完成', error); }
          if (!current() || !ownsPage() || !runCurrent()) return false;
          try { SDT.Sound.sfx('deployStart'); }
          catch (error) { console.warn('[departure] 出征音效未完成', error); }
          return true;
        };
        if (started?.status === 'departure-pending' && started.committed === true) {
          const publicationCurrent = () => current() && started.isCurrent();
          let completion = null, completed = false;
          return {
            status:'departure-pending', committed:true, isCurrent:publicationCurrent,
            retry:() => {
              if (completion) return completion;
              if (!publicationCurrent() || completed) return Promise.resolve(completed && publicationCurrent());
              const body = UI.el.ovBody, overlay = UI.el.overlay;
              const page = body.firstElementChild, revision = UI._overlayRevision;
              const ownsPage = () => publicationCurrent() && UI.el.ovBody === body && UI.el.overlay === overlay &&
                body.firstElementChild === page && UI._overlayRevision === revision && !overlay.hidden && !overlay.classList.contains('closing');
              const work = Promise.resolve().then(() => started.retry()).then(async opened => {
                if (opened !== true || !ownsPage()) return false;
                completed = await finishPublishedDeparture(ownsPage);
                return completed;
              }).finally(() => { if (completion === work) completion = null; });
              completion = work;
              return work;
            },
          };
        }
        return finishPublishedDeparture(() => stage.isConnected && document.getElementById('depMain') === stage &&
          !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing'));
      },
    });
    entry = { slot, current, picked:false, promise: null };
    departureEntry = entry;
    entry.promise = Promise.resolve(choice).then(opened => {
      if (opened === false || !current()) return false;
      return true;
    }).finally(() => { if (departureEntry === entry) departureEntry = null; });
    return entry.promise;
  }

  function deployPickRowsHTML(options, availabilityByKey) {
    const stash = options.stash;
    if (!stash.length) {
      return `<p class="ov-empty" style="margin:6px 0 0">${uiText('仓库暂无可携带卡牌。撤离后把战利品入库，下次出征即可携带。', 'No eligible cards in the Warehouse. Store loot after extraction to bring it on your next expedition.')}</p>`;
    }
    // 玩家从仓库候选挑选携带牌。卡面显示库存剩余和已选数量。
    // 需求 #6：职业卡带出后无法带入——不显示在可带列表里
    return stash.filter(s => s.card.rarity !== '职业').map(s => {
      const key = departureStackKey(s);
      const n = deployPick[key] || 0;
      const left = Math.max(0, s.count - n);
      const availability = availabilityByKey.get(key);
      const description = availability.canAdd ? uiText(`还可带 ${left} 张`, `${left} more available`) : `${availability.reason}${uiText('；点击查看详情', ' Click to view details.')}`;
      return `<div class="dep-card${n > 0 ? ' picked' : ''}${left <= 0 ? ' drained' : ''}${availability.canAdd ? '' : ' unavailable'}"${availability.canAdd ? ' draggable="true"' : ''} data-can-add="${availability.canAdd}" role="button" tabindex="0" aria-pressed="${n > 0 ? 'true' : 'false'}"
          data-act="pickAdd" data-name="${escAttr(s.card.name)}" data-stack-key="${escAttr(key)}"
          aria-label="${escAttr(displayCardName(s.card))}${uiText('，', ', ')}${escAttr(description)}"
          title="${escAttr(displayCardName(s.card))} · ${escAttr(description)}">
        <div class="dep-card-face">${renderDepartureCard(s.card)}</div>
        <div class="dep-quantity"><span>${uiText('剩余', 'Remaining')} <b class="dep-own">${left}</b></span><span>${uiText('已带', 'Selected')} <b class="dep-picked-count">${n}</b></span></div>
      </div>`;
    }).join('') +
      (stash.some(s => s.card.rarity === '职业')
        ? `<p class="ov-empty" style="margin:4px 0 0">${uiText('（职业卡不能带入对局——可在仓库归档培养或出售）', 'Class cards stay in the Warehouse. Archive them for training or sell them.')}</p>`
        : '');
  }

  function renderDepartPrep() {
    const B = SDT.Base;
    const options = departureOptions();
    const findStack = createDepartureStackLookup(options.stash);
    const preview = departureSummary(options, findStack);
    const slots = preview.slots;
    const full = slots >= preview.capacity;
    game.state = 'modal';
    _set_cardPageOpen(true);
    const renderCell = cell => {
      if (!cell) return '<div class="bag-cell empty" aria-hidden="true"></div>';
      const { card, count, fixed, stackKey, fixedCount = 0, selectableCount = 0, sources = [] } = cell;
      const removable = selectableCount > 0 && !deployRecovery, removeKey = sources[0]?.stackKey;
      const description = `${fixedCount ? uiText(`含固定初始牌 ${fixedCount} 张；`, `Includes ${fixedCount} starter cards. `) : ''}${removable ? uiText('点击查看，拖回仓库移除 1 张自选卡', 'Click to inspect. Drag to the Warehouse to remove one selected card.') : uiText('点击查看详情', 'Click to Inspect')}`;
      return `<div class="bag-cell ${fixed ? 'fixed' : 'filled'}"${removable ? ' draggable="true"' : ''} role="button" tabindex="0" data-act="bagZoom" data-name="${escAttr(card.name)}"${stackKey ? ` data-stack-key="${escAttr(stackKey)}"` : ''}${removeKey ? ` data-remove-key="${escAttr(removeKey)}"` : ''}
        aria-label="${escAttr(displayCardName(card))} ×${count}${uiText('，', ', ')}${escAttr(description)}" title="${escAttr(displayCardName(card))} ×${count} · ${escAttr(description)}">
        ${renderDepartureCard(card)}<b class="dep-n on">×${count}</b></div>`;
    };
    const capacityHtml = `[[icon:bag]] ${esc(preview.capacityText)}${!preview.capacityOk ? uiText(' · 请调整超出容量的卡牌', ' · Remove excess cards to fit the backpack') : ''}`;
    const selectedPet = options.pet;
    const petEffect = selectedPet ? esc(translateGameText(selectedPet.desc).replace(/^携带效果：/, '伙伴效果：')) : uiText('未携带伙伴', 'No Companion Equipped');
    const summaryHtml = `<b>${esc(actionModeName(deployRecovery?.mode || B.data.selMode))}</b> · ${esc(displayCardName(preview.starter))} ×${preview.starterCount} · ${uiText(`额外 ${preview.extraCount} 张`, `${preview.extraCount} extra cards`)}<br>${petEffect}${B.safeCap ? uiText(` · 安全格 ${B.safeCap()} 格`, ` · ${B.safeCap()} safe slots`) : ''}${preview.resourceBonus ? uiText(` · 珍珠盒额外 ${preview.resourceBonus} 格仅放资源卡`, ` · Pearl Box: ${preview.resourceBonus} resource-only slots`) : ''}`;
    const availability = deployRecovery ? new Map(options.stash.map(stack => {
      const key = departureStackKey(stack); return [key, pickAvailability(options, key)];
    })) : departurePickAvailabilities(options, findStack);
    const currentStage = document.getElementById('depMain');
    if (!deployJustOpened && currentStage?.dataset.departureView === 'cover-v3'
      && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing')) {
      const updated = updateDepartureView(currentStage, {
        stash: options.stash, picks: deployPick, cells:preview.cells, renderCell, renderCard:renderDepartureCard, availability, selectionLocked:!!deployRecovery,
        slots, capacity: preview.capacity, capacityHtml, hint: deployHint,
        summaryHtml, petId: selectedPet?.id || '', rich: html => SDT.Icons.rich(html),
      });
      if (updated !== false) { syncDepartureActions(currentStage, preview); return; }
    }
    // Pet markup is only needed when mounting a new page; retained views update selection in place.
    const ownedPets = B.ownedPets(), carriedPet = B.carriedPet();
    const petStrip = B.PETS.filter(p => ownedPets.includes(p.id)).map(p => {
      const on = carriedPet?.id === p.id;
      return `<button class="pet-chip${on ? ' on' : ''}" data-act="depPet" data-id="${p.id}"
          title="${escAttr(translateGameText(p.desc))}">
        [[icon:${p.icon}]] <b>${esc(translateGameText(p.name))}</b><span class="pet-chip-lv">Lv.${B.petLevel(p.id)}</span>
      </button>`;
    }).join('');
    const bagCells = Array.from({ length:Math.max(preview.capacity, preview.cells.length) }, (_, i) => renderCell(preview.cells[i])).join('');
    UI.showOverlay('', `
      <div class="pg hub departure-cover departure-glass camp-detail camp-depart-detail ui-scale-system" id="depMain" data-departure-view="cover-v3">
        ${linkedBackHTML('depBack', uiText('返回人物选择', 'Back to Character Selection'), 'ak-back-tl', 'button', { cancel:true })}
        <header class="hub-head">
          <div class="camp-detail-heading"><h2>${uiText('出征整备', 'Expedition Preparation')}</h2></div>
          <nav class="camp-steps" aria-label="${uiText('出征步骤', 'Expedition Steps')}"><button data-act="depMode">${uiText('01 模式', '01 Mode')}</button><button data-act="depBack">${uiText('02 人物', '02 Character')}</button><b aria-current="step">${uiText('03 整备', '03 Loadout')}</b></nav>
          <span class="pg-spacer"></span>
        </header>
        <div class="dep-body${deployJustOpened ? ' page-in' : ''}">
          <section class="hub-card dep-storage" aria-labelledby="depStorageTitle">
            <header class="dep-source-heading">
              <h3 id="depStorageTitle">${uiText('仓库候选', 'Warehouse Selection')}</h3>
              <div class="dep-filters">
                <label>${uiText('稀有度', 'Rarity')}<select id="depFilterRarity" aria-label="${uiText('按稀有度筛选仓库卡牌', 'Filter Warehouse Cards by Rarity')}"></select></label>
                <label>${uiText('类型', 'Type')}<select id="depFilterType" aria-label="${uiText('按类型筛选仓库卡牌', 'Filter Warehouse Cards by Type')}"></select></label>
                <label>${uiText('费用', 'Cost')}<select id="depFilterCost" aria-label="${uiText('按费用筛选仓库卡牌', 'Filter Warehouse Cards by Cost')}"></select></label>
                <span id="depFilterCount" aria-live="polite"></span>
                <button type="button" id="depFilterReset" aria-label="${uiText('重置仓库筛选', 'Reset Warehouse Filters')}">${uiText('重置', 'Reset')}</button>
              </div>
            </header>
            <div class="dep-cards" id="depPool">${deployPickRowsHTML(options, availability)}<p class="dep-no-results" id="depNoResults" hidden>${uiText('没有匹配的卡牌', 'No Matching Cards')}</p></div>
          </section>
          <section class="hub-card dep-pack" aria-labelledby="depLoadTitle">
            <div class="dep-manifest">
              <h3 id="depLoadTitle">${uiText('本次携带', 'Expedition Loadout')}</h3>
              <p class="dep-summary" id="depSummary" aria-live="polite">${summaryHtml}</p>
              <details class="dep-survival"${B.data.ammoTaught ? '' : ' open'}><summary>${uiText('用过的牌去哪了？', 'Where Do Used Cards Go?')}</summary><p>${uiText('用过的卡牌进入', 'Used cards enter the ')}<b>${uiText('消耗区', 'Spent Pile')}</b>${uiText('，复原后可再次使用。出发后可在背包查看。', '. Recover them to use them again. Check the Backpack after departing.')}</p></details>
            </div>
            <div class="dep-load-tray">
              <p class="dep-capacity" id="depCapacity" aria-live="polite">${capacityHtml}</p>
              <div class="bag-grid${full ? ' full' : ''}" id="depBag" tabindex="0" aria-label="${uiText('出征背包库位', 'Expedition Backpack Slots')}">${bagCells}</div>
              ${petStrip ? `<div class="pet-strip"><span class="pet-strip-label">${uiText('[[icon:paw]] 随行伙伴', '[[icon:paw]] Active Companion')}</span>${petStrip}</div>` : ''}
            </div>
          </section>
        </div>
        <footer class="dep-foot">
          <div class="dep-depart-notes">
            <p class="dep-status" id="depStatus" role="status"${deployHint ? '' : ' hidden'}>${deployHint}</p>
            ${B.data.pocket.length ? `<span class="camp-depart-next warning">${uiText('待复原卡牌', 'Cards Awaiting Recovery')} ${B.data.pocket.reduce((n, s) => n + s.count, 0)}${uiText(' 张 · 出发后清空', ' · cleared on departure')}</span>` : ''}
          </div>
          <button id="btnDeploy" class="ui-control" data-act="confirmDeploy">${uiText('出发', 'Depart')} <span aria-hidden="true">→</span></button>
        </footer>
      </div>`, 'page');
    const stage = document.getElementById('depMain'), slot = B.slot, generation = departureGeneration, baseGeneration = B._selectionGeneration;
    const renderedStatus = stage.querySelector('#depStatus');
    if (renderedStatus) hintSurfaces.set(renderedStatus, hintOwner);
    syncDepartureActions(stage, preview);
    const current = () => generation === departureGeneration && SDT.Base === B && B._selectionGeneration === baseGeneration && B.slot === slot && stage?.isConnected
      && document.getElementById('depMain') === stage && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing');
    const act = (name, handler) => UI.act(name, data => {
      if (current() && (!deployRecovery || ['confirmDeploy', 'bagZoom', 'pickAdd'].includes(name))) return handler(data);
    });
    const signature = recommendationSignature;
    act('depRecommendPreview', async () => {
      const before = signature();
      let previewDeployment;
      try { ({ previewDeployment } = await import('./preparation.commands.js')); }
      catch { if (current()) { setDeployHint(uiText('推荐预览暂不可用，可继续手动整备或再次预览。', 'Recommendations are unavailable. Continue preparing manually or try again.')); renderDepartPrep(); } return; }
      if (!current() || before !== signature()) return;
      const plan = previewRecommendedDeparture({ ...departureOptions(), previewDeployment });
      deployRecommendation = { ...plan, signature: signature() };
      setDeployHint(plan.added.length ? uiText(`推荐补充：${plan.added.map(esc).join('、')}各 1 张。预览占 ${plan.summary.slots}/${plan.summary.capacity} 格；点击「应用预览」后仍可调整，当前未扣仓。`,
        `Recommended, one copy each: ${plan.added.map(name => esc(translateGameText(name))).join(', ')}. Preview uses ${plan.summary.slots}/${plan.summary.capacity} slots. You can still adjust after applying.`)
        : uiText('当前库存或剩余容量没有可补充的推荐；已选卡牌保持不变。建议留 3 格接收战利品与入城职业卡。', 'No recommendations fit your inventory and free space. Leave three slots for loot and the class card granted on entry.'));
      renderDepartPrep();
    });
    act('depRecommendApply', () => {
      if (!deployRecommendation || deployRecommendation.signature !== signature()) {
        setDeployHint(uiText('请先预览推荐；若库存或选择有变化，请重新预览。', 'Preview recommendations first. Preview again if your inventory or selection changes.')); renderDepartPrep(); return;
      }
      const before = { ...deployPick };
      replaceDeployPick({ ...deployRecommendation.picks });
      deployUndo = { before, after: JSON.stringify(deployPick) };
      deployRecommendation = null;
      setDeployHint(uiText('已应用，尚未扣仓；可调整或撤销。', 'Recommendation applied. Nothing was taken from the Warehouse. Adjust or undo your selections.')); renderDepartPrep();
    });
    act('depRecommendUndo', () => {
      if (!deployUndo || deployUndo.after !== JSON.stringify(deployPick)) {
        setDeployHint(uiText('没有可撤销的推荐，或你已继续调整；保留当前选择。', 'There is no recommendation to undo. Your current selection was kept.')); renderDepartPrep(); return;
      }
      replaceDeployPick({ ...deployUndo.before }); deployUndo = null; deployRecommendation = null;
      setDeployHint(uiText('已撤销推荐，恢复应用前的携带选择；仓库未扣卡。', 'Recommendation undone. Your previous selection was restored.')); renderDepartPrep();
    });
    bindDepartureFilters(stage, B.data.stash, {
      cells:preview.cells, renderCard:renderDepartureCard,
      filters: deployFilters, rarities: SDT.Cards.RARITIES, types: SDT.Cards.TYPES,
      rarityOf: card => SDT.Cards.rarityOf(card),
      onFiltersChange: filters => { if (current()) deployFilters = filters; },
    });
    const addPick = (key) => {
      if (!current() || deployRecovery || deploySubmitting) return;
      const B2 = SDT.Base;
      const stack = findDepartureStack(B2.data.stash, key);
      if (!stack) return;
      key = departureStackKey(stack);
      if (stack.card.rarity === '职业') {
        setDeployHint(uiText('[[icon:cross]] 职业卡不能带入对局——可在仓库归档培养或出售。', '[[icon:cross]] Class cards stay in the Warehouse. Archive them for training or sell them.'));
        renderDepartPrep();
        return;
      }
      const cur = deployPick[key] || 0;
      if (cur >= stack.count) return;
      const availability = pickAvailability(departureOptions(), key);
      if (!availability.canAdd) {
        setDeployHint(esc(availability.reason));
        renderDepartPrep();
        return;
      }
      setDeployHint('');
      deployPick[key] = cur + 1;
      renderDepartPrep();
    };
    const subPick = (key) => {
      if (!current() || deployRecovery || deploySubmitting) return;
      const stack = findDepartureStack(SDT.Base.data.stash, key);
      key = stack ? departureStackKey(stack) : key;
      const cur = deployPick[key] || 0;
      if (cur <= 0) return;
      const before = departurePreview();
      const next = departureSummary({ ...departureOptions(), picks:{ ...deployPick, [key]:cur - 1 } });
      if (next.capacity < before.capacity && !next.capacityOk) {
        setDeployHint(uiText('移出容器会减少资源专用格，请先移出超出的资源卡。', 'Removing the container reduces resource slots. Remove excess resource cards first.'));
        renderDepartPrep();
        return false;
      }
      deployPick[key] = cur - 1;
      setDeployHint('');
      renderDepartPrep();
    };
    act('pickAdd', d => {
      const key = d.stackKey || d.name;
      if (pickAvailability(departureOptions(), key).canAdd) return addPick(key);
      const stack = findDepartureStack(departureOptions().stash, key);
      const candidates = /** @type {NodeListOf<HTMLElement>} */ (stage.querySelectorAll('#depPool [data-act="pickAdd"]'));
      let from, fallback;
      for (const node of candidates) {
        const data = node.dataset;
        if (data === d) {
          from = node;
          break;
        }
        if (!fallback && data.stackKey === key) fallback = node;
      }
      from ||= fallback;
      if (stack && from) return UI.showCardZoom(stack.card, { footer:'', from, returnFocus:from });
      return false;
    });
    // 需求 #4：出发时携带的宠物（即时保存，出发后生效）
    // The shared status also carries selection hints; keep its DOM outside this notice's timers.
    const petNotice = createOperationNotice();
    let petHintOwner = null;
    const noticePet = (message, tone = 'ok') => {
      const release = petNotice.set(message, tone);
      petHintOwner = petScope.captureCommit();
      setDeployHint(esc(message), petHintOwner);
      const status = /** @type {HTMLElement} */ (stage.querySelector('#depStatus'));
      if (status) {
        status.textContent = message; status.hidden = !message;
        status.dataset.noticeTone = petNotice.tone;
        hintSurfaces.set(status, petHintOwner);
      }
      return release;
    };
    const petScope = createHubOperationScope({ isCurrent:current, notice:noticePet,
      log:(message, tone) => UI.log(message, tone),
      onSettled:() => {
        // A remounted page may still display this attempt's hint; another attempt never inherits ownership.
        if (petHintOwner && hintOwner === petHintOwner) {
          const owner = petHintOwner;
          setDeployHint(esc(petNotice.text));
          const status = /** @type {HTMLElement} */ (document.querySelector('#depMain #depStatus'));
          if (status?.isConnected && hintSurfaces.get(status) === owner) {
            status.textContent = petNotice.text; status.hidden = !petNotice.text;
            status.dataset.noticeTone = petNotice.tone;
            hintSurfaces.set(status, null);
          }
        }
        if (!current()) return;
        delete stage.dataset.petSaving;
        syncDepartureActions(stage);
      },
    });
    act('depPet', (d) => petScope.run(() => {
      stage.dataset.petSaving = 'true';
      const pet = B.petById(d.id);
      return runHubOperation({
          scope:petScope, throwCommandErrors:true,
          run:() => B.setPet(d.id), isCurrent:current,
          notice:noticePet,
          pending:uiText('正在保存伙伴选择…', 'Saving companion selection…'),
          success:() => uiText(`已携带「${pet.name}」 · 安全格 ${B.safeCap()} 格`, `Equipped ${translateGameText(pet.name)} · ${B.safeCap()} safe slots`),
          failure:uiText('伙伴选择未保存，请重试。', 'Could not save the selected companion. Try again.'),
          onSuccess:() => { Sfx.tick(); UI.log(uiText(`[[icon:paw]] 本局携带伙伴<b>「${esc(pet.name)}」</b>：${esc(pet.desc)}`, `[[icon:paw]] Equipped <b>${esc(translateGameText(pet.name))}</b>. ${esc(translateGameText(pet.desc))}`), 'ok'); },
          refresh:renderDepartPrep,
        });
    }, { controls:stage.querySelectorAll('[data-act="depPet"], [data-act="confirmDeploy"]') }));
    // 放大层只展示卡面；额外携带卡拖回左侧移除。
    act('bagZoom', (d) => {
      const sameContext = captureBattleContext(game), baseGeneration = B._selectionGeneration;
      const picks = deployPick, picked = JSON.stringify(picks);
      const zoomCurrent = () => current() && sameContext() && SDT.Base === B
        && B._selectionGeneration === baseGeneration && deploymentSlot === slot
        && deployPick === picks && JSON.stringify(deployPick) === picked;
      const carried = () => {
        if (!zoomCurrent()) return [];
        const preview = departurePreview();
        const selected = Object.entries(deployPick || {}).flatMap(([key, count]) => {
          const stack = findDepartureStack(departureOptions().stash, key);
          return Math.floor(Number(count) || 0) > 0 && stack?.count > 0 && stack.card.rarity !== '职业'
            ? [{ key:departureStackKey(stack), card:stack.card }] : [];
        });
        // 整备格按同名合并；浏览仍保留每个正式卡堆的 variant 身份，顺序沿当前格序。
        const groups = new Map();
        for (const cell of preview.cells) {
          const name = cell.card.name;
          if (!groups.has(name)) groups.set(name, []);
        }
        for (const row of selected) groups.get(row.card.name)?.push(row);
        const rows = [];
        for (const [name, selectedRows] of groups) {
          if (name === preview.starter.name && preview.starterCount > 0) rows.push({ key:null, card:preview.starter });
          for (const row of selectedRows) rows.push(row);
        }
        return rows;
      };
      const sourceFor = row => {
        const cells = /** @type {NodeListOf<HTMLElement>} */ (stage.querySelectorAll('#depBag [data-act="bagZoom"]'));
        let keyed, named;
        for (const cell of cells) {
          const data = cell.dataset;
          const matches = row.key
            ? data.stackKey === row.key
            : !data.stackKey && data.name === row.card.name;
          if (matches) {
            if (data === d) return cell;
            if (!keyed) keyed = cell;
          }
          if (!keyed && !named && data.name === row.card.name) named = cell;
        }
        return keyed || named;
      };
      const open = key => {
        if (!zoomCurrent()) return false;
        const rows = carried(), row = rows.find(item => item.key === key);
        if (!row) return false;
        const from = sourceFor(row);
        if (!from?.isConnected) return false;
        UI.showCardZoom(row.card, {
          // 初始攻击与额外携带均只读；移除继续使用原有拖回仓库操作。
          footer:'', from, returnFocus:from,
          getBrowseState:() => {
            const entries = carried();
            return { items:entries.map(item => item.card), index:entries.findIndex(item => item.key === key) };
          },
          canNavigate:zoomCurrent,
          onBrowse:(card, index) => {
            const next = carried()[index];
            if (next?.card === card) return open(next.key);
            return false;
          },
          onReopen:() => open(key),
          createReferenceOptions:() => ({ canNavigate:zoomCurrent }),
        });
        return true;
      };
      const key = d.stackKey || (departurePreview().starter.name === d.name ? null : d.name);
      return open(key);
    });
    // 拖拽：仓库卡面 → 背包格带入；背包卡面拖回仓库区移除
    const pool = document.getElementById('depPool');
    const bag = document.getElementById('depBag');
    if (pool && bag) {
      bindDepartureDrag(pool, bag, { add: addPick, remove: subPick });
      const activateOnKey = (e) => {
        const target = e.target.closest?.('[role="button"][data-act]');
        if (!target || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        target.click();
      };
      pool.addEventListener('keydown', activateOnKey);
      bag.addEventListener('keydown', activateOnKey);
      [pool, bag].forEach(el => el.addEventListener('dragstart', (e) => {
        const card = /** @type {Element} */ (e.target).closest && /** @type {Element} */ (e.target).closest('[data-name][draggable]');
        if (!card || !card.matches('[draggable="true"]') || deployRecovery || deploySubmitting) { e.preventDefault(); return; }
        e.dataTransfer.setData('text/plain', /** @type {HTMLElement} */ (card).dataset.removeKey || /** @type {HTMLElement} */ (card).dataset.stackKey || /** @type {HTMLElement} */ (card).dataset.name);
        e.dataTransfer.effectAllowed = 'copyMove';
      }));
      // 09-25 二波美术：拖动卡池卡牌时，空背包格挂金框呼吸提示（.dep-target-hint），
      // 拖拽结束（无论落入与否）统一切走
      const setTargetHint = (on) => {
        bag.querySelectorAll('.bag-cell.empty').forEach(c => c.classList.toggle('dep-target-hint', on));
      };
      pool.addEventListener('dragstart', () => setTargetHint(true));
      [pool, bag].forEach(el => el.addEventListener('dragend', () => setTargetHint(false)));
      bag.addEventListener('drop', () => setTargetHint(false));
      bag.addEventListener('dragover', (e) => { e.preventDefault(); bag.classList.add('drop-here'); });
      bag.addEventListener('dragleave', () => bag.classList.remove('drop-here'));
      bag.addEventListener('drop', (e) => {
        e.preventDefault();
        bag.classList.remove('drop-here');
        const name = e.dataTransfer.getData('text/plain');
        if (name) addPick(name);   // addPick 内部校验仓库中是否存在
      });
      pool.addEventListener('dragover', (e) => { e.preventDefault(); });
      pool.addEventListener('drop', (e) => {
        e.preventDefault();
        const name = e.dataTransfer.getData('text/plain');
        if (name) subPick(name);
      });
    }
    act('confirmDeploy', () => {
      if (deploySubmitting || !deployStart || stage.dataset.petSaving === 'true' || (!deployRecovery && !departurePreview().capacityOk)) return false;
      deploySubmitting = true;
      const button = /** @type {HTMLButtonElement} */ (document.querySelector('#depMain [data-act="confirmDeploy"]'));
      if (button) button.disabled = true;
      try { SDT.Sound.sfx('prepReady'); }
      catch (error) { console.warn('[departure] 整备音效未完成', error); }
      if (!deployStart) return;
      const startChoice = deployStart;
      const recover = error => {
        if (error) console.error('[departure] 出发未完成', error);
        // A successful newRun clears deployStart. Never retry that committed run,
        // or touch a newer page after this handoff has become stale.
        if (!current() || deployStart !== startChoice) return;
        deploySubmitting = false;
        if (button?.isConnected) button.disabled = false;
        setDeployHint(deployRecovery ? uiText('[[icon:cross]] 原人物与携带已固定，请继续本次出征。', '[[icon:cross]] The character and loadout are locked. Continue this expedition.')
          : uiText('[[icon:cross]] 出发未完成，携带选择已保留；请重试。', '[[icon:cross]] Could not depart. Your loadout was kept. Try again.'));
        renderDepartPrep();
      };
      startDepartureHandoff(async () => current() && await startChoice() === true, stage, 'departure', { useMapPrelude:true })
        .then(completed => { if (!completed) recover(); })
        .catch(recover);
    });
    act('depBack', () => { openDepartPrep({ chooseAgain: true }); });
    act('depMode', () => { hubBridge.renderHub(); });
    deployJustOpened = false;   // 首帧渲染完成，后续页内操作不再播动画
  }

  function recommendationSignature() {
    return JSON.stringify([SDT.Base.slot, SDT.Base.data.selMode, SDT.Base.carriedPet()?.id, SDT.Base.bagCap(), departurePreview().starterCount,
      SDT.Base.data.stash.map(stack => [departureStackKey(stack), stack.count, stack.card.name, stack.card.rarity]), deployPick]);
  }
  function syncDepartureActions(root, preview = null) {
    if (!root) return;
    const confirm = root.querySelector('[data-act="confirmDeploy"]');
    if (confirm) {
      confirm.disabled = deploySubmitting || root.dataset.petSaving === 'true' || (!deployRecovery && !(preview || departurePreview()).capacityOk);
      const label = deployRecovery ? '继续本次出征' : uiText('出发', 'Depart');
      if (confirm.textContent.trim().replace(/\s*→$/, '') !== label) confirm.innerHTML = `${label} <span aria-hidden="true">→</span>`;
    }
    root.querySelectorAll('[data-act="depBack"], [data-act="depMode"], [data-act="depPet"]').forEach(button => {
      /** @type {HTMLButtonElement} */ (button).disabled = !!deployRecovery;
    });
    if (deployRecovery) root.querySelectorAll('[draggable]').forEach(node => node.removeAttribute('draggable'));
    let buttons = recommendationViews.get(root);
    if (!buttons || [buttons.apply, buttons.undo].some(node => node && !root.contains(node))) {
      const panel = root.getElementsByClassName('dep-recommend')[0];
      if (!panel) return;
      const controls = [...(panel?.children || [])];
      buttons = { apply:controls.find(node => node.dataset.act === 'depRecommendApply'), undo:controls.find(node => node.dataset.act === 'depRecommendUndo') };
      recommendationViews.set(root, buttons);
    }
    const { apply, undo } = buttons;
    const applyDisabled = !(deployRecommendation?.added.length && deployRecommendation.signature === recommendationSignature());
    const undoDisabled = !(deployUndo && deployUndo.after === JSON.stringify(deployPick));
    if (apply && apply.disabled !== applyDisabled) apply.disabled = applyDisabled;
    if (undo && undo.disabled !== undoDisabled) undo.disabled = undoDisabled;
  }
  function departurePreview() {
    return departureSummary(departureOptions());
  }
  function pickAvailability(options, key) {
    return deployRecovery ? { canAdd:false, reason:uiText('本次出征已开始保存，原携带已固定', 'Expedition saving has started. Your loadout is locked.') }
      : departurePickAvailability(options, key);
  }
  function departureOptions() {
    const B = SDT.Base;
    return { starterCount: MAP.rules.starterSha, starterCard: SDT.Cards.SHA,
      fireball: SDT.Cards.all?.().find(card => card.id === 'tt3-fireball'), pet: deployRecovery ? deployRecovery.pet : B.carriedPet(),
      stash: deployRecovery?.stash || B.data.stash, picks: deployPick, capacity: deployRecovery?.capacity ?? B.bagCap(),
      stackCapOf: game.stackCapOf || stackCapOf };
  }
  // —— 仓库页：卡牌仓库（容量 / 卖出 / 收藏）+ 消耗区 + 物资 ——

export { hubDeployHTML, openDepartPrep, deployPick, setDeployPick };
