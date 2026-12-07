import { stackCapOf, stackTransferSlotDelta, bagCapacityState } from '../core/card-capacity.js';
import { completeRunCheckpoint } from '../core/run-checkpoint.js';
import { deriveBagRenderState } from '../core/bag-render-derivation.js';
import { createOperationNotice } from '../ui/operation-notice.js';
import { rewardSceneHTML } from '../ui/reward-scene-view.js';
import { discoveryActionsHTML, bindDiscoverySelection } from '../ui/discovery-selection.js';
import { displayCardName } from '../cards/card-language.js';
import { translateGameText, uiText } from '../ui/game-language.js';
import { esc, escAttr } from '../core/shared.js';
import { setBagReturnHook } from './bag-return-hook.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { isBagOperationPending, runBagOperation } from './bag-operation.js';

function safeEntryStacks(owned) {
  const groups = new Map();
  for (const entry of owned) {
    if (!entry.safe || entry.stored || entry.pouchOf) continue;
    const name = entry.card.name;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(entry);
  }
  const stacks = [];
  for (const group of groups.values()) {
    const cap = stackCapOf(group[0].card);
    for (let index = 0; index < group.length; index += cap) stacks.push(group.slice(index, index + cap));
  }
  return stacks;
}

function projectSafeTransfer(game, incoming, outgoing, baseCap) {
  const intoSafe = new Set(incoming), intoBag = new Set(outgoing);
  const ownedCards = game.ownedCards.map(entry => intoSafe.has(entry) ? { ...entry, safe:true }
    : intoBag.has(entry) ? { ...entry, safe:false } : entry);
  // A zone transfer keeps every container bonus; judge the complete final bag once.
  const after = deriveBagRenderState({ ...game, ownedCards }, baseCap);
  return { safeUsed:after.safeStacks.length, bag:bagCapacityState({ usedSlots:after.used,
    ordinarySlots:after.ordinarySlots, baseCap, totalCap:after.cap }) };
}

// One visible safe slot goes out; the entire requested source stack goes in.
export function planSafeCardSwap(game, incoming, outgoing, baseCap, safeCap) {
  const owned = game.ownedCards;
    if (!incoming.length || new Set(incoming).size !== incoming.length || !incoming.every(entry => owned.includes(entry) && !entry.safe && !entry.stored && !entry.pouchOf && entry.card.name === incoming[0].card.name)
      || !outgoing.length || new Set(outgoing).size !== outgoing.length || !outgoing.every(entry => owned.includes(entry) && entry.safe && !entry.stored && !entry.pouchOf)) return null;
  if (!safeEntryStacks(owned).some(stack => stack.length === outgoing.length && outgoing.every(entry => stack.includes(entry)))) return null;
  const after = projectSafeTransfer(game, incoming, outgoing, baseCap);
  if (after.safeUsed > safeCap || !after.bag.capacityOk) return null;
  return { incoming, outgoing, bagUsed:after.bag.usedSlots, safeUsed:after.safeUsed };
}

export function createSafeTransfer({ UI, game, shaName, bagCap, safeCap, usedSlots, safeUsed,
  baseCap, refresh, save, closeZoom, captureContext, beforeSelection, cardHTML, sound, receipt }) {
  const notice = createOperationNotice();
  let selection = null;
  const moving = () => isBagOperationPending(game);
  const listFor = (name, uids = null) => game.ownedCards.filter(entry => !entry.safe && !entry.stored && !entry.pouchOf
    && entry.card.name === name && (!uids || uids.includes(entry.uid)));
  function direct(name, toSafe, uids = null) {
    const list = toSafe ? listFor(name, uids) : game.ownedCards.filter(entry => entry.safe && !entry.stored && !entry.pouchOf
      && entry.card.name === name && (!uids || uids.includes(entry.uid)));
    if (toSafe && name === shaName) return { list, reason:uiText('「初始攻击」固定携带，不能移入安全格。', 'Basic Attack starter cards cannot move to Safe Slots.') };
    if (!list.length) return { list, reason:uiText('这些卡牌已不在原位置，请返回背包重新选择。', 'These cards moved. Select them again in the Backpack.') };
    const delta = stackTransferSlotDelta(game.ownedCards, name, toSafe, list.length, stackCapOf(list[0].card));
    const used = toSafe ? safeUsed() : usedSlots(), limit = toSafe ? safeCap() : bagCap();
    if (!toSafe) {
      const { bag } = projectSafeTransfer(game, [], list, baseCap());
      if (bag.capacityOk) return { list, reason:'' };
      if (bag.ordinarySlots > bag.baseCap) {
        return { list, reason:uiText('背包基础格不足：资源扩展格只能存放资源，请先腾出基础格。', 'Free standard Backpack slots. Bonus resource slots can only hold resources.') };
      }
      return { list, reason:uiText(`背包放不下：移动整叠还需 ${delta} 格，当前 ${used}/${limit} 格。请先腾出空间。`, `The stack needs ${delta} Backpack slots (${used}/${limit} used). Free space first.`) };
    }
    return { list, reason:used + delta > limit ? uiText(`${toSafe ? '安全格' : '背包'}放不下：移动整叠还需 ${delta} 格，当前 ${used}/${limit} 格。请先腾出空间。`, `The stack needs ${delta} ${toSafe ? 'Safe Slots' : 'Backpack slots'} (${used}/${limit} used). Free space first.`) : '' };
  }
  const swaps = incoming => safeEntryStacks(game.ownedCards).map(stack => planSafeCardSwap(game, incoming,
    stack, baseCap(), safeCap())).filter(Boolean);
  function button(name, toSafe, action) {
    const plan = direct(name, toSafe), choices = toSafe && name !== shaName && plan.reason ? swaps(plan.list) : [];
    const blocked = plan.reason && !choices.length;
    notice.set(blocked ? plan.reason : '', 'warn');
    return `<button class="ov-btn" data-act="${action}"${blocked ? ` disabled aria-disabled="true" title="${escAttr(plan.reason)}"` : ''}>${choices.length ? uiText('换入安全格', 'Swap into Safe Slots') : toSafe ? uiText('移入安全格', 'Move to Safe Slots') : uiText('移回背包', 'Move to Backpack')} · ${plan.list.length}${uiText(' 张', plan.list.length === 1 ? ' card' : ' cards')}</button>${notice.html({ keepEmpty:true })}`;
  }
  function moveCards(incoming, outgoing, toSafe) {
    if (outgoing) outgoing.forEach(entry => { entry.safe = false; });
    incoming.forEach(entry => { entry.safe = toSafe; });
  }
  function announce(incoming, outgoing, options) {
    notice.clear();
    sound(options.toSafe ? 'safeStore' : 'safeRetrieve');
    if (outgoing) {
      receipt(uiText(`「${incoming[0].card.name}」×${incoming.length} 已换入安全格。「${outgoing[0].card.name}」×${outgoing.length} 已移回背包。`, `${displayCardName(incoming[0].card)} ×${incoming.length} moved to Safe Slots. ${displayCardName(outgoing[0].card)} ×${outgoing.length} moved to the Backpack.`));
    }
    UI.log(outgoing ? uiText(`已交换安全格：${esc(incoming[0].card.name)} ×${incoming.length}换入，${esc(outgoing[0].card.name)} ×${outgoing.length}回背包`, `Swapped ${esc(displayCardName(incoming[0].card))} ×${incoming.length} into Safe Slots and ${esc(displayCardName(outgoing[0].card))} ×${outgoing.length} into the Backpack.`)
      : uiText(`「${esc(incoming[0].card.name)}」×${incoming.length} ${options.toSafe ? '已移入安全格' : '已移回背包'}`, `${esc(displayCardName(incoming[0].card))} ×${incoming.length} moved to ${options.toSafe ? 'Safe Slots' : 'the Backpack'}.`), 'sys');
  }
  function persistMove(incoming, outgoing, options, { current, onSuccess = () => {} }) {
    const sameRun = captureContext(), cards = game.ownedCards;
    return runBagOperation(game, { UI, isCurrent:() => sameRun() && game.ownedCards === cards }, operation => {
      const previous = [...incoming, ...(outgoing || [])].map(entry => ({ entry, safe:entry.safe,
        hadSafe:Object.hasOwn(entry,'safe'), appliedSafe:incoming.includes(entry) ? options.toSafe : false }));
      const captureOrder = () => ({ present:Object.hasOwn(game, 'cardOrder'), value:game.cardOrder,
        items:Array.isArray(game.cardOrder) ? [...game.cardOrder] : null });
      const previousOrder = options.beforeMutation ? captureOrder() : null;
      const prepared = options.beforeMutation?.(operation);
      const appliedOrder = previousOrder ? captureOrder() : null;
      if (prepared === false || !operation.current()) return false;
      moveCards(incoming, outgoing, options.toSafe);
      const complete = saved => {
        if (saved === false) {
          if (operation.current()) {
            previous.forEach(({entry,safe,hadSafe,appliedSafe}) => {
              if (!cards.includes(entry) || entry.safe !== appliedSafe) return;
              if (hadSafe) entry.safe = safe; else delete entry.safe;
            });
            if (appliedOrder && Object.hasOwn(game, 'cardOrder') === appliedOrder.present
                && game.cardOrder === appliedOrder.value && (!appliedOrder.items
                  || (game.cardOrder.length === appliedOrder.items.length
                    && appliedOrder.items.every((name, index) => Object.is(game.cardOrder[index], name))))) {
              if (previousOrder.present) {
                if (previousOrder.items) previousOrder.value.splice(0, previousOrder.value.length, ...previousOrder.items);
                game.cardOrder = previousOrder.value;
              } else delete game.cardOrder;
            }
            if (current()) warn(uiText('保存未成功；卡牌已回到原位置，请重试。', 'Could not save. The cards were returned to their original locations. Try again.'));
          }
          return false;
        }
        const showCurrent = operation.current() && current();
        onSuccess();
        if (showCurrent) {
          options.beforeMove?.();
          announce(incoming, outgoing, options);
          if (options.refresh) refresh(true);
        }
        return true;
      };
      return completeRunCheckpoint(save, complete);
    });
  }
  function finish(incoming, outgoing, options) {
    const sameRun = captureContext(), cards = game.ownedCards;
    const page = captureOverlayPage(UI), { body, root } = page;
    const zoom = typeof document === 'object' ? document.getElementById('cardZoom') : null;
    const current = () => sameRun() && game.ownedCards === cards && game.runActive && !game.battleActive
      && page.matches({ includeRoot:!!body, includeRevision:false })
      && (!body || (root?.isConnected
        && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing')))
      && (typeof document !== 'object' || document.getElementById('cardZoom') === zoom);
    return persistMove(incoming, outgoing, options, {current});
  }
  function warn(text) { notice.set(text, 'warn'); UI.log(text, 'warn'); return false; }
  function choose(name, incoming, choices, options) {
    const sameRun = captureContext(), cards = game.ownedCards;
    const expected = incoming.map(entry => ({ entry, uid:entry.uid, card:entry.card }));
    const offered = choices.map(plan => ({ ...plan, identity:plan.outgoing.map(entry => ({ entry, uid:entry.uid, card:entry.card })) }));
    notice.clear();
    beforeSelection(name); closeZoom();
    const token = {}; selection = token;
    /** @type {HTMLElement} */
    let root;
    let sourcePage = null;
    let releaseSelection = () => {};
    const current = () => selection === token && sameRun() && game.ownedCards === cards && game.runActive
      && !game.battleActive && game.state === 'modal' && !UI.el.overlay.hidden && !UI.el.overlay.classList.contains('closing')
      && root?.isConnected && sourcePage?.matches({ includeRevision:false });
    const cancel = () => {
      if (!current()) return false;
      const finishCancel = result => {
        if (result === false) { if (current()) registerReturn(); return false; }
        if (selection !== token || !sameRun() || game.ownedCards !== cards) return true;
        selection = null;
        const notified = options.onCancel?.();
        return notified && typeof notified.then === 'function' ? Promise.resolve(notified).then(() => true) : true;
      };
      const failedReturn = error => { if (current()) registerReturn(); throw error; };
      // The backpack retains its private reward/event source; it must not claim this picker.
      setBagReturnHook(null);
      let result;
      try { result = refresh(true); } catch (error) { return failedReturn(error); }
      return result && typeof result.then === 'function' ? Promise.resolve(result).then(finishCancel, failedReturn) : finishCancel(result);
    };
    const commit = data => {
      if (!current() || moving()) return false;
      const chosen = offered[Number(data.i)], live = listFor(name, options.uids);
      if (!chosen || live.length !== expected.length || !expected.every(({ entry, uid, card }) => live.includes(entry) && entry.uid === uid && entry.card === card)
          || !chosen.identity.every(({ entry, uid, card }) => entry.uid === uid && entry.card === card)) return warn(uiText('背包已变化，请返回重新选择；卡牌未移动。', 'The Backpack changed. Go back and select the cards again.'));
      const plan = planSafeCardSwap(game, expected.map(item => item.entry), chosen.outgoing, baseCap(), safeCap());
      if (!plan) return warn(uiText('卡牌或容量已变化，无法交换；卡牌未移动。', 'Cards or capacity changed. No cards were moved.'));
      return persistMove(plan.incoming, plan.outgoing, { ...options, beforeMove:null }, {
        current, onSuccess:() => {
          if (selection !== token) return;
          if (current()) setBagReturnHook(null);
          selection = null;
        },
      });
    };
    function registerReturn() {
      setBagReturnHook(returnPage => {
        if (selection !== token || !sameRun() || game.ownedCards !== cards || !game.runActive
            || game.battleActive || moving() || root.getAttribute('aria-busy') === 'true') return false;
        return returnPage(() => { mount(); return true; });
      });
    }
    function mount() {
      const selectedIndex = root?.querySelector('[data-act="safeSwapPick"][data-discovery-selected="true"]')?.getAttribute('data-i');
      releaseSelection();
      UI.showOverlay(uiText('换入安全格', 'Swap into Safe Slots'), rewardSceneHTML({
        title:uiText('选择换回背包的一叠', 'Choose a Stack to Return to the Backpack'),
        source:uiText(`换入：${name} ×${incoming.length}`, `Move in: ${displayCardName(incoming[0].card)} ×${incoming.length}`),
        cards:choices.map((plan, i) => `<article class="reward-unit"><button type="button" class="reward-card" data-act="safeSwapPick" data-i="${i}" aria-label="${escAttr(uiText(`换出${plan.outgoing[0].card.name} ×${plan.outgoing.length}并换入${name}`, `Swap out ${displayCardName(plan.outgoing[0].card)} ×${plan.outgoing.length} for ${translateGameText(name)}`))}">${cardHTML(plan.outgoing[0].card)}</button><span>${esc(displayCardName(plan.outgoing[0].card))} ×${plan.outgoing.length}</span></article>`).join(''),
        actions:discoveryActionsHTML({ cancelAct:'safeSwapCancel', confirmAct:'safeSwapConfirm', confirmLabel:uiText('确认交换', 'Confirm Swap') }),
        footer:notice.html({ keepEmpty:true }), count:choices.length, className:'reward-v14 reward-standalone-picker',
      }), 'chest');
      sourcePage = captureOverlayPage(UI);
      root = sourcePage.root;
      const page = root;
      const binding = bindDiscoverySelection({ UI, root, optionSelector:'[data-act="safeSwapPick"]', selectAct:'safeSwapPick',
        confirmAct:'safeSwapConfirm', cancelAct:'safeSwapCancel', isCurrent:() => root === page && current(),
        onConfirm:commit, onCancel:cancel });
      releaseSelection = binding.release;
      if (selectedIndex != null) binding.select(root.querySelector(`[data-act="safeSwapPick"][data-i="${selectedIndex}"]`));
      // Resume the same offered cards and decision; confirmation still checks live identity and capacity.
      registerReturn();
    }
    mount();
    return false; // A selection was opened; no cards moved and no reward may be claimed.
  }
  function move(name, toSafe, { refresh:repaint = true, uids = null, beforeMove = null, beforeMutation = null, onCancel = null } = {}) {
    if (!game.runActive || game.battleActive || !['idle', 'modal'].includes(game.state) || moving()) return false;
    const options = { refresh:repaint, uids, beforeMove, beforeMutation, onCancel, toSafe };
    const plan = direct(name, toSafe, uids);
    if (!plan.reason) return finish(plan.list, null, options);
    if (!toSafe || name === shaName || repaint === false) return warn(plan.reason);
    const choices = swaps(plan.list);
    if (!choices.length) return warn(`${plan.reason}${uiText('换出一格仍放不下，请先整理。', ' A single swap will not free enough space. Reorganize your cards first.')}`);
    return choose(name, plan.list, choices, options);
  }
  return { button, move };
}
