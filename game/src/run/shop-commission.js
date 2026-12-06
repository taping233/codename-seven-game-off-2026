import { uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';
import { esc } from '../core/shared.js';
import { createEventDiceController } from '../ui/event-dice.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { beginRoomSave } from '../ui/room-footer.js';
import { createRoomCheckpoint } from '../ui/room-actions.js';
import { syncViewChildren } from '../ui/view-children-sync.js';
import { setBagReturnHook } from '../hub/bag-return-hook.js';
import { commissionGoodsHTML } from '../ui/encounter-presentation.js';

import { commissionEligibleSlots, applyCommissionDiscount } from './shop-commands.js';
export { commissionEligibleSlots } from './shop-commands.js';

// The commission stays in its source node record, including closed nodes and redeemed receipts.
export function openShopCommission({ game, UI, SDT, stockKey, save, current, continuationCurrent, renderShop, leave }) {
  const key = stockKey || `shop:${game.layerIdx},${game.trackPos}`;
  const rewards = game.nodeRewards;
  const ownerKey = Object.keys(rewards || {}).find(nodeKey => {
    const pending = rewards[nodeKey]?.commission;
    return pending && (pending.status === 'pending'
      || (pending.status === 'applied' && !pending.announced && (!pending.shopKey || pending.shopKey === key)));
  });
  if (ownerKey === undefined) return false;
  const owner = rewards[ownerKey];
  const pending = owner.commission, stock = game.shopStock;
  const count = pending.count === 1 ? 1 : 2;
  const countText = count === 1 ? '一格' : '两格';
  const movingDraft = pending.status === 'pending' && pending.shopKey && pending.shopKey !== key;
  if ((!pending.shopKey || movingDraft) && commissionEligibleSlots(stock,SDT.Cards.SHA).length < count) {
    UI.log(uiText('行商没有足够的可免单商品，接应凭据保留到下一家商店。', "This merchant does not have enough eligible goods. Your voucher carries over to the next shop."),'sys');
    return false;
  }
  const quotes = stock.map(slot => ({ slot, card:slot.card }));
  const body = UI.el?.ovBody, overlay = UI.el?.overlay;
  let surface = body?.firstElementChild, revision = UI._overlayRevision, hidden = overlay?.hidden;
  let saving = false, lastSaveFailed = false, released = false, restoring = false, phase = null;
  const domainCurrent = () => !released && game.shopStock === stock && game.nodeRewards === rewards
    && (rewards[ownerKey] === owner && Object.prototype.propertyIsEnumerable.call(rewards, ownerKey)
      || Object.values(rewards).includes(owner)) && owner.commission === pending
    && (pending.status === 'pending' || !pending.shopKey || pending.shopKey === key)
    && UI.el?.ovBody === body && UI.el?.overlay === overlay;
  const context = () => domainCurrent() && (current() || restoring && continuationCurrent());
  const continueCurrent = () => domainCurrent() && continuationCurrent();
  const live = () => context() && (restoring || body?.firstElementChild === surface
    && UI._overlayRevision === revision && overlay?.hidden === hidden);
  // A claimed source may replace the menu; ordinary actions still require its own page.
  const setReturn = (back, blocked = () => false) => setBagReturnHook(commit => {
    if (saving || blocked() || !context()) return false;
    return back(render => {
      if (saving || blocked() || !context()) return false;
      return commit(() => {
        restoring = true;
        try { return render(); } finally { restoring = false; }
      });
    });
  });
  const sameSlot = index => Number.isInteger(index) && quotes[index] && stock[index] === quotes[index].slot
    && stock[index].card === quotes[index].card;
  const saveCurrent = async () => {
    if (saving || !live()) return false;
    saving = true;
    let finishSave = () => {};
    try {
      finishSave = beginRoomSave(surface, null, uiText('正在保存…', 'Saving…'));
      lastSaveFailed = !await saveRunCheckpoint(save); return !lastSaveFailed;
    } finally { finishSave(); saving = false; }
  };
  const show = ({title,sub,body:content}) => {
    if (!live()) return;
    const html = `<main class="pg node-pg sc-shop" data-asset-key="scene-shop-bg"><section class="commission-story"><h2>${esc(title)}</h2><p>${esc(sub)}</p>${content}</section></main>`;
    if (!restoring && phase === title && surface?.isConnected && body?.firstElementChild === surface) {
      const template = surface.ownerDocument.createElement('template');
      template.innerHTML = SDT.Icons?.rich?.(html) || html;
      syncViewChildren(surface, template.content.firstElementChild);
    } else UI.showOverlay('',html,'page');
    phase = title;
    surface = UI.el?.ovBody?.firstElementChild; revision = UI._overlayRevision; hidden = overlay?.hidden;
  };
  const bound = act => {
    const page = UI.el?.ovBody?.firstElementChild;
    return () => !saving && live() && UI.el?.ovBody?.firstElementChild === page && !!page?.querySelector(`[data-act="${act}"]`);
  };
  const restoreField = (target, field, value, existed) => { if (existed) target[field] = value; else delete target[field]; };
  const retryPage = (notice, resume) => {
    if (!live()) return;
    show({ title:uiText('接应凭据进度保留', "Voucher Progress Saved"), sub:notice, body:`<button class="ov-btn ok" data-act="commissionRetry">${uiText('重试并继续', "Retry and Continue")}</button><button class="ov-btn" data-act="commissionLeave" data-cancel="default">${uiText('保存后暂离', "Save and Leave")}</button>` });
    const retry = bound('commissionRetry'), close = bound('commissionLeave');
    UI.act('commissionRetry', () => { if (retry()) return resume(); });
    UI.act('commissionLeave', () => { if (close()) return tryLeave(); });
    setReturn(commit => commit(() => retryPage(notice, resume)));
  };
  const restoreRetry = (saved, run, notice) => {
    restoring = true;
    try {
      game.state = 'modal';
      retryPage(saved ? notice : uiText('保存未成功，仍保留在本页；请重试保存后继续。', "Saving failed. You are still on this page. Retry saving before continuing."), run);
    } finally { restoring = false; }
  };
  let leaveCheckpoint = null;
  const createLeaveCheckpoint = (initialSaved = false) => createRoomCheckpoint({ UI, save:saveCurrent, initialSaved,
    isCurrent:continueCurrent,
    renderRetry:({saved, run}) => {
      const notice = uiText('进度已保存，暂离呈现尚未完成；重试只继续离开。', "Progress is saved. The exit did not finish. Retrying only completes the exit.");
      restoreRetry(saved, run, notice);
      setReturn(commit => commit(() => {
        restoreRetry(saved, tryLeave, notice);
        leaveCheckpoint = createLeaveCheckpoint(saved);
      }), () => !!leaveCheckpoint?.busy);
    },
    complete:async (isCurrent, commit) => {
      const accepted = await leave(isCurrent, commit);
      if (accepted !== true) return false;
      released = true;
      return true;
    },
  });
  const tryLeave = () => {
    if (!live()) return false;
    if (!leaveCheckpoint?.isCurrent()) leaveCheckpoint = createLeaveCheckpoint();
    return leaveCheckpoint.run();
  };
  const story = () => {
    if (!live()) return;
    if (!Array.isArray(pending.slots) || pending.slots.length !== count || !pending.slots.every(sameSlot)) {
      retryPage(uiText('原定免费商品已变化，凭据保留，尚未领取任何商品。', "The selected free goods have changed. Your voucher is retained and no items have been claimed."), story); return;
    }
    show({title:uiText('凭据已经兑付', "Voucher Redeemed"),sub:uiText('行商接过接应凭据，核对了运输员的签名。他划掉两张价签，把货物往你面前推近。', "The merchant checks the courier’s signature on the voucher, crosses out the prices and slides the goods toward you."),
      body:`<p>${uiText(`“接应的报酬。标亮的${countText}，免费拿走。”`, `“Payment for helping us. The highlighted ${count === 1 ? 'item is' : 'items are'} yours, free of charge.”`)}</p>${commissionGoodsHTML(pending.slots, stock)}<button class="ov-btn ok" data-act="commissionEnterShop">${uiText('查看免费商品', 'View Free Goods')}</button>`});
    const active = bound('commissionEnterShop');
    const checkpoint = createRoomCheckpoint({ UI, isCurrent:continueCurrent, initialSaved:pending.announced === true,
      save:async () => {
        const old = pending.announced, existed = Object.hasOwn(pending, 'announced');
        pending.announced = true;
        const saved = await saveCurrent();
        if (!saved) restoreField(pending, 'announced', old, existed);
        return saved;
      },
      renderRetry:({saved, run}) => {
        restoreRetry(saved, run, uiText('凭据确认已保存，商品页尚未完成；重试只打开商品页。', "Voucher confirmation is saved. The goods page did not finish opening. Retrying only opens that page."));
        setReturn(commit => commit(story), () => checkpoint.busy);
      },
      complete:(isCurrent, commit) => {
        const accepted = commit(() => renderShop());
        if (accepted !== true || !isCurrent()) return false;
        released = true;
        try { UI.log(uiText(
          `[[icon:notes]] 接应凭据已交付：${countText}商品免费，金色边框标记，可整理背包后领取。`,
          `[[icon:notes]] Voucher redeemed. Claim the ${count === 1 ? 'free item' : 'free items'} marked in gold when you have room.`,
        ), 'loot'); } catch { /* The saved receipt remains authoritative. */ }
        return true;
      },
    });
    UI.act('commissionEnterShop', () => { if (active()) return checkpoint.run(); });
    setReturn(commit => commit(story), () => checkpoint.busy);
  };
  const next = async () => {
    if (!live()) return;
    if (pending.status === 'applied') { story(); return; }
    if (pending.slots.length === count) {
      const result = await applyCommissionDiscount({ stock, pending, starter:SDT.Cards.SHA, quotes, current:live, save:saveCurrent });
      if (result === 'stale') {
        retryPage(uiText('原定免单货位已变化，尚未应用优惠，接应凭据保留。', "The selected slots have changed. No discount was applied and your voucher is retained."), next); return;
      }
      if (result === 'unsaved') {
        retryPage(uiText('免费货位尚未保存，优惠未应用；原投骰结果保留，可重试。', "Could not save the selected slots. No discount was applied. Your roll was retained and you can retry."), next); return;
      }
      story(); return;
    }
    const outcomes = commissionEligibleSlots(stock,SDT.Cards.SHA)
      .filter(({index}) => !pending.slots.includes(index)).map(({slot,index}) => ({
        label:`${uiText(`第 ${index + 1} 格`, `Slot ${index + 1}`)} · ${slot.mystery ? uiText('神秘货箱', 'Mystery Crate') : displayCardName(slot.card)}`,value:index,
      }));
    if (!outcomes.length) { retryPage(uiText('当前没有可免单货位，接应凭据进度保留。', "No stock slots are eligible. Your voucher progress is retained."), next); return; }
    const diceUI = { ...UI, act:(name,handler) => UI.act(name,data => { if (!saving && live()) return handler(data); }) };
    await createEventDiceController({UI:diceUI,SDT,save:saveCurrent,show,bind:bound,setReturn,
      onLeave:() => lastSaveFailed ? retryPage(uiText('保存未成功，本次骰子与凭据进度保留。', "Saving failed. Your roll and voucher progress are retained."), next) : tryLeave() }).open({owner:pending,
      key:`free-slot:${pending.slots.length}`,title:uiText(`接应凭据 · 第 ${pending.slots.length + 1} 格免单`, `Courier Voucher · Free Item ${pending.slots.length + 1}`),outcomes,
      current:context, openingCurrent:live, done:async index => {
        if (!live() || !sameSlot(index) || pending.slots.includes(index)) return;
        pending.slots.push(index); await next();
      }});
  };
  const renderStart = () => {
    if (!live()) return;
    show({title:count === 1 ? uiText('矮人馈赠 · 兑付免单', "Dwarven Gift · Redeem Voucher") : uiText('矮人馈赠 · 交付凭据', "Dwarven Gift · Present Voucher"),
      sub:count === 1 ? uiText('行商接过凭据，取出一枚骰子。', "The merchant takes the voucher and brings out a die.") : uiText('你把运输员的接应凭据递过柜台。行商扫了一眼签名，取出一枚骰子。', "You slide the courier's voucher across the counter. The merchant checks the signature and brings out a die."),
      body:`<p>${uiText(`投骰选出${countText}免费商品，初始攻击除外。`, `Roll for ${count} free ${count === 1 ? 'item' : 'items'}. Basic Attack refills are excluded.`)}</p><button class="ov-btn ok" data-act="commissionStart">${uiText('交付凭据，投骰免单', 'Present Voucher and Roll')}</button>`});
    const active = bound('commissionStart');
    UI.act('commissionStart',() => { if (active()) return next(); });
    setReturn(commit => commit(renderStart));
  };
  const start = async () => {
    if (!live()) return;
    if (pending.slots != null && !Array.isArray(pending.slots)) { retryPage(uiText('接应凭据进度无法读取，原记录保留。', "Could not read voucher progress. The original record was retained."), start); return; }
    const oldKey = pending.shopKey, hadKey = Object.hasOwn(pending,'shopKey');
    const oldSlots = pending.slots, hadSlots = Object.hasOwn(pending,'slots');
    const oldDice = pending.dice, hadDice = Object.hasOwn(pending,'dice');
    // Only an unapplied voucher can move on. Old slot/die drafts belong to the
    // departed shop; applied discounts remain receipts for that shop alone.
    if (movingDraft) { pending.slots = []; delete pending.dice; }
    pending.shopKey = key; pending.slots ||= [];
    if (!await saveCurrent()) {
      restoreField(pending,'shopKey',oldKey,hadKey); restoreField(pending,'slots',oldSlots,hadSlots);
      restoreField(pending,'dice',oldDice,hadDice);
      retryPage(uiText('凭据归属尚未保存，商品与投骰均未改变，请重试。', "Could not save voucher ownership. The stock and roll have not changed. Try again."), start); return;
    }
    if (!live()) return;
    if (pending.status === 'applied') { story(); return; }
    renderStart();
  };
  start();
  return true;
}
