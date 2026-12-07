import { esc } from '../core/shared.js';
import { displayCardName } from '../cards/card-language.js';
import { translateGameText, uiText } from '../ui/game-language.js';
import { completeRunCheckpoint } from '../core/run-checkpoint.js';
import { bagSlotUsage, containerRuleOf, containerAccepts, previewCardRewards, resourceContainerBonus, stackTransferSlotDelta } from '../core/card-capacity.js';
import { containerStoreHTML, captureContainerView, restoreContainerFocus } from './game.container-store.view.js';
import { transferContainerStack } from './bag-inventory-commands.js';
import { createOperationNotice } from '../ui/operation-notice.js';
import { setBagReturnHook } from './bag-return-hook.js';
import { syncViewChildren } from '../ui/view-children-sync.js';
import { isBagOperationPending, runBagOperation } from './bag-operation.js';

// Container views own feedback and saving; all inventory writes use the command port.
export function createBagContainerPages({ UI, game, readCards, sound, baseCap, cardStacks,
  usedSlots, bagCap, saveGame, showBackpack, rememberBagPosition, captureBagView, captureContext, bagAct, rich = html => html }) {
  const moving = () => isBagOperationPending(game);
  // Use the same receipt projection as the command; this query never moves cards.
  function containerTransferReason(stack, take, count, capacity, getBagProjection) {
    if (!take) return count + stack.count > capacity ? uiText(`剩余 ${Math.max(0, capacity - count)} 张空间，放不下整叠`, `Only ${Math.max(0, capacity - count)} spaces remain. The stack does not fit.`) : '';
    const entries = Array.from({ length:stack.count }, () => ({ card:stack.card }));
    const bag = getBagProjection();
    const projected = previewCardRewards(entries.map(entry => entry.card), {
      ...bag, totalCap:bag.totalCap - resourceContainerBonus(entries),
    });
    if (!projected.cant) return '';
    const delta = stackTransferSlotDelta(game.ownedCards, stack.card.name, false, stack.count, game.stackCapOf(stack.card));
    return uiText(`背包空间不足，整叠需 ${delta} 格`, `Not enough Backpack space. The stack requires ${delta} slots.`);
  }

  function openContainer(kind) {
    if (moving()) { UI.log(uiText('锦囊或珍珠盒正在保存，请稍候再打开。', 'Wait for the container to finish saving before opening it.'), 'warn'); return false; }
    const isPouch = kind === 'pouch', title = isPouch ? '法师锦囊' : '珍珠盒';
    const icon = isPouch ? 'spell-pouch' : 'pearl-box';
    const notice = createOperationNotice();
    rememberBagPosition(title);
    game.state = 'modal';
    let root, renderRevision = 0; const current = captureBagView(() => root);
    const sameRun = captureContext(), cards = game.ownedCards;
    const canResume = () => sameRun() && game.ownedCards === cards && game.runActive && !game.battleActive && game.state === 'modal';
    const boxes = isPouch ? [] : game.ownedCards.filter(x => x.card?.id === 'tt2-pearlbox');
    const pearlCapacity = boxes.reduce((sum, box) => sum + (containerRuleOf(box.card)?.slots || 0), 0);
    // 两类容器共用 stored；锦囊按 pouchOf 归属，珍珠盒仅包含未指定 pouchOf 的卡。
    const stored = entry => isPouch ? entry.pouchOf === 'tt7-stratagem' && entry.card : entry.stored && !entry.pouchOf;
    const storedStacks = () => {
      const map = new Map();
      game.ownedCards.forEach(x => {
        if (!stored(x) || !x.card) return;
        if (!map.has(x.card.name)) map.set(x.card.name, { card: x.card, count: 0, uids:[] });
        const stack = map.get(x.card.name);
        stack.count++;
        stack.uids.push(x.uid);
      });
      return [...map.values()];
    };
    const render = (viewState = captureContainerView(root)) => {
      const revision = ++renderRevision;
      const pouch = isPouch ? game.ownedCards.find(entry => entry.card?.id === 'tt7-stratagem')?.card : null;
      const pouchRule = containerRuleOf(pouch);
      const storedList = storedStacks(), available = cardStacks(false).map((stack, stackIndex) => ({ ...stack, stackIndex })).filter(st => isPouch
        ? containerAccepts(pouch, st.card) && st.card.id !== 'tt7-stratagem'
        : boxes.some(box => containerAccepts(box.card, st.card)));
      const stacks = [...storedList, ...available];
      let bagProjection;
      // Each stack previews a separate transfer from the same starting inventory.
      const getBagProjection = () => bagProjection ||= {
        ownedCards:game.ownedCards, ...bagSlotUsage(game.ownedCards, usedSlots()), baseCap:baseCap(), totalCap:bagCap(),
      };
      const html = containerStoreHTML({ title, icon, prefix: kind,
        count: game.ownedCards.filter(stored).length, cap:isPouch ? pouchRule?.slots || 0 : pearlCapacity, stored:storedList, available,
        type: isPouch ? pouchRule?.accepts || '法术' : '资源', cardHTML:readCards().cardHTML,
        reason:(stack, take, count, cap) => containerTransferReason(stack, take, count, cap, getBagProjection),
        help: isPouch ? uiText('战斗中使用锦囊可选择并施放其中 1 张法术。空锦囊无效果。', 'Use the pouch in combat to cast one stored Spell. An empty pouch has no effect.')
          : uiText(`${boxes.length} 个珍珠盒可存 ${pearlCapacity} 张资源卡。珍珠盒放入安全格后，符合带出条件的盒内卡牌也可带回基地。`, `${boxes.length} Pearl Boxes can hold ${pearlCapacity} Resource cards. Boxes in Safe Slots can bring eligible contents back to base.`),
        notice:notice.html({ keepEmpty:true }),
      });
      if (root?.isConnected && UI.el.ovBody?.firstElementChild === root && !UI.el.overlay.hidden
          && !UI.el.overlay.classList.contains('closing')) {
        const template = root.ownerDocument.createElement('template');
        template.innerHTML = rich(html);
        syncViewChildren(root, template.content.firstElementChild);
      } else {
        UI.showOverlay(translateGameText(title), html, 'bag');
        root = UI.el.ovBody?.firstElementChild;
      }
      restoreContainerFocus(root, viewState, `${kind}Back`);
      const renderedRoot = root;
      bagAct(`${kind}Inspect`, d => {
        if (revision !== renderRevision || root !== renderedRoot || moving()) return;
        const card = stacks[+d.i]?.card;
        if (!card) return;
        UI.showCardZoom(card, { presentation:'inventory', returnFocus: root.querySelector(`[data-act="${kind}Inspect"][data-i="${+d.i}"]`) });
      }, current);
      // The menu replaces the mounted page. Resume the same container closure;
      // its page guard follows the new root after render, while this guard owns the run.
      setBagReturnHook(commit => {
        if (!canResume() || moving()) return false;
        return commit(() => { render(null); return true; });
      });
    };
    for (const take of [false, true]) {
      bagAct(`${kind}${take ? 'Take' : 'Put'}`, d => {
        if (moving()) return false;
        const sameRun = captureContext(), cards = game.ownedCards;
        const sameInventory = () => sameRun() && game.ownedCards === cards;
        return runBagOperation(game, { UI, isCurrent:sameInventory }, operation => {
          const result = transferContainerStack(game, { kind, take, name: d.name,
            ...(!take ? { stackIndex:Number(d.stackIndex), stackCount:Number(d.stackCount) } : {}), current }, {
            stackCapOf:card => game.stackCapOf(card), usedSlots, bagCap, baseCap:() => baseCap(),
          });
          if (result.ok === false) {
            let message;
            if (take && result.code === 'bag-full') {
              message = isPouch ? uiText(`[[icon:bag]] 背包放不下：本次整叠还需 ${result.delta} 格，请先腾出空间；珍珠盒额外格仅收资源卡`, `[[icon:bag]] Free ${result.delta} Backpack slots for this stack. Pearl Box bonus slots only hold Resource cards.`)
                : uiText(`[[icon:bag]] 背包放不下：本次整叠还需 ${result.delta} 格（现 ${result.used}/${result.limit} 格），先腾出空间`, `[[icon:bag]] Free ${result.delta} Backpack slots for this stack (${result.used}/${result.limit} used).`);
            } else if (!take && result.code === 'container-full') {
              message = isPouch ? uiText(`[[icon:spell-pouch]] 锦囊装不下整叠：已有 ${result.storedCount}/${result.capacity} 张，本次 ${result.count} 张`, `[[icon:spell-pouch]] The Spell Pouch cannot fit ${result.count} cards (${result.storedCount}/${result.capacity} stored).`)
                : uiText(`[[icon:pearl-box]] 珍珠盒放不下了（${result.storedCount}/${result.capacity} 张）——先取出一些`, `[[icon:pearl-box]] Remove cards from the Pearl Box first (${result.storedCount}/${result.capacity} stored).`);
            }
            if (message) {
              notice.set(message.replace(/\[\[icon:[^\]]+\]\]\s*/g, ''), 'warn');
              UI.log(message, 'warn');
              sound('deny');
            }
            return;
          }
          const actionRoot = root;
          const actionCurrent = captureBagView(), initialView = captureContainerView(root);
          notice.set(uiText('正在保存存取结果，请稍候。', 'Saving transfer…'));
          const complete = saved => {
            try {
              const ownsInventory = operation.current();
              const showCurrent = ownsInventory && current() && actionCurrent() && root === actionRoot;
              if (saved === false) {
                if (ownsInventory) result.moves.forEach(({entry, before, after}) => {
                  if (!cards.includes(entry) || !['stored', 'pouchOf'].every(key =>
                    Object.hasOwn(entry, key) === after[key].present && Object.is(entry[key], after[key].value))) return;
                  for (const key of ['stored', 'pouchOf']) {
                    if (before[key].present) entry[key] = before[key].value;
                    else delete entry[key];
                  }
                });
                if (showCurrent) {
                  notice.set(uiText('保存未成功；卡牌已回到原位置，请重试。', 'Could not save. The cards were returned to their original location. Try again.'), 'warn');
                  UI.log(uiText('存取保存未成功；卡牌已回到原位置，请重试。', 'Could not save the transfer. The cards were returned to their original location. Try again.'), 'warn');
                  sound('deny');
                }
                return false;
              }
              if (showCurrent) {
                const name = displayCardName(result.card);
                const containerName = translateGameText(title);
                const message = uiText(`【${result.card.name}】×${result.count}${take ? `已从${title}取出，回到背包` : `已存入${title}`}。`,
                  `${name} ×${result.count} ${take ? `returned to the Backpack from ${containerName}` : `stored in ${containerName}`}.`);
                notice.set(message);
                UI.log(`[[icon:${take ? 'bag' : icon}]] ${esc(message)}`, 'ok');
                if (!isPouch && !take) sound('gain');
              }
              return true;
            } finally {
              operation.release();
              if (sameInventory() && current() && actionCurrent() && root === actionRoot) {
                const viewState = captureContainerView(root);
                if (!viewState.focused) viewState.focused = initialView.focused;
                if (saved === false) restoreContainerFocus(root, viewState, `${kind}Back`);
                else render(viewState);
              }
            }
          };
          return completeRunCheckpoint(saveGame, complete);
        });
      }, current);
    }
    bagAct(`${kind}Back`, () => { if (moving()) return false; UI.hideOverlay(); showBackpack(true); }, current);
    render();
  }

  return { openPouchStore: () => openContainer('pouch'), openPearlStore: () => openContainer('pearl') };
}
