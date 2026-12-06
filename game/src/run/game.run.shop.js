import { gameLanguage, uiText } from '../ui/game-language.js';
import { createShopTradeMotion } from '../ui/shop-trade-motion.js';
import { createShopView, shopCoinText, shopItemTitle, shopSellHint } from '../ui/shop-view.js';
import { beginRoomSave } from '../ui/room-footer.js';
import { createRoomActions } from '../ui/room-actions.js';
import { createShopInspection } from '../ui/shop-inspection.js';
import { motionReduced } from '../ui/motion-presets.js';
import { createOperationNotice } from '../ui/operation-notice.js';
import { Random } from '../core/random.js';
import { esc } from '../core/shared.js';
import { descRich } from '../cards/cards.view.js';
import { displayCardName, localizedCardDescription } from '../cards/card-language.js';
import { captureShopBrowseState, restoreShopBrowseState } from './shop-browse-state.js';
import { openShopCommission } from './shop-commission.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { createShopCommands } from './shop-commands.js';
import { nodeChestRewardAt, restoreChestReward, serializeChestReward } from './chest-reward-save.js';
import { syncViewChildren } from '../ui/view-children-sync.js';
import { setBagReturnHook } from '../hub/bag-return-hook.js';
import { captureBattleContext } from '../battle/battle-loader.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { readCardInstanceUid } from '../ui/card-instance-dom-identity.js';

let openBackpack;
export function configureShopRuntime({ openBag }) {
  openBackpack = openBag;
}

let shopOnClose = null;
const shopNotice = createOperationNotice();
let shopPage = 'main';   // 'main' | 'sell'：从背包返回时回到离开前的那一页
let selectedShopIndex = null;
const merchantLines = [
  ['我很看好你哦', 'I like your chances.'],
  ['这是上一个人卖给我的，想知道他后来怎么样吗', 'The last traveler sold me this. Want to know what happened to them?'],
  ['赊账？下次我考虑一下', 'On credit? Ask me again next time.'],
  ['消费是世界进步的源泉', 'Spending is what keeps the world moving.'],
  ['想要变得更强吗', 'Want to get stronger?'],
];
const merchantLine = index => uiText(merchantLines[index][0], merchantLines[index][1]);

function createShopController({
  UI,
  SDT,
  game,
  bagCap,
  cardHTML,
  newUid,
  saveGame,
  setCardPageOpen,
  usedSlots,
}) {
  let shopSession = null;
  let pageVersion = 0;
  let bagReturn = null;
  let shelfReturn = null;
  let transacting = false;
  const inspection = createShopInspection({
    getOverlay:() => UI.el?.overlay,
    getSelectedIndex:() => selectedShopIndex,
    setSelectedIndex:index => { selectedShopIndex = index; },
    renderDetailHTML:() => {
      const html = shopDetailHTML();
      return SDT.Icons?.rich?.(html) || html;
    },
    reduceMotion:() => SDT.Motion?.reduceMotion?.() || motionReduced(),
    isSaving:() => transacting,
  });
  const shopBagCapacityText = () => game.bagCapacityText?.() || `${usedSlots()}/${bagCap()} ${uiText('格', 'slots')}`;
  const shortOnCoins = price => {
    const missing = price - game.coins;
    return uiText(`还差 ${missing} 币`, `Need ${shopCoinText(missing)} more`);
  };
  const currentSession = session => session && session === shopSession && session.current()
    && game.state === 'modal' && game.shopStock === session.stock;
  const canReceive = card => game.canReceiveCard ? game.canReceiveCard(card)
    : game.canAcceptCard ? game.canAcceptCard(card) : true;
  const cardLocation = owned => owned.safe ? uiText('安全格', 'Safe Slots') : uiText('随身背包', 'Backpack');
  const publish = notify => { try { notify(); } catch { /* UI feedback cannot undo an accepted transaction. */ } };
  async function persistShop(session) {
    const previous = transacting;
    transacting = true;
    let saved;
    try { saved = await saveRunCheckpoint(saveGame); } finally { transacting = previous; }
    session.unsaved = !saved;
    return saved;
  }
  function tradeReceipt(session, notice, saved) {
    if (!currentSession(session)) return;
    if (saved) shopNotice.clear();
    else shopNotice.set(notice + uiText(' · 本局已成交，保存未成功，请重试保存后离开', ' · Trade complete. Save failed. Retry before leaving.'), 'warn');
    if (!saved) publish(() => UI.log(uiText('[[icon:cross]] 本局已成交，币、背包与货架已同步更新；保存未成功，离店时可重试保存。', '[[icon:cross]] Trade complete. Coins, backpack and stock have been updated. Saving failed and can be retried when you leave.'), 'warn'));
  }
  const trades = createShopCommands({ state:game, canReceive, newUid,
    isSellable:card => SDT.Cards.isSellable(card), sellPrice:card => SDT.Cards.sellPrice(card),
    prepareAcquiredReward:card => {
      if (card.id !== 'tt2-apollo') return null;
      const pool = SDT.Cards.all().filter(candidate => candidate.id !== card.id && SDT.Cards.isRandomObtainable(candidate));
      if (!pool.length) return null;
      const extra = pool[Math.floor(Random.random('loot', 'reward') * pool.length)];
      const reward = { kind:'small', cards:[extra], coins:0, coinsReceived:false, taken:[], lost:[],
        source:'阿猫的礼物 · 神秘货箱附赠', title:'领取附赠' };
      const existing = nodeChestRewardAt(game), restored = existing && restoreChestReward(game, existing);
      const queue = restored ? [...restored.queue, {kind:'small', reward}] : [{kind:'small', reward}];
      const snapshot = serializeChestReward(game, queue, restored?.index || 1, restored?.current || reward,
        restored?.context || {onCell:true}, {screen:restored?.screen || 'cards'});
      if (!snapshot) throw new Error(uiText('附赠奖励无法保存', 'Could not save the bonus reward'));
      const rewards = game.nodeChestRewards || {}, key = `${game.layerIdx},${game.trackPos}`;
      return { snapshot, commit:() => { game.nodeChestRewards = rewards; rewards[key] = snapshot; } };
    },
    save:() => persistShop(shopSession) });

  function generateShopStock() {
    const lib = SDT.Cards.all().filter(card => SDT.Cards.isRandomObtainable(card)
      && SDT.Cards.DROP_TYPES.includes(card.type) && card.id !== 'tt-token-color');
    // 稀有度权重与搜刮点爆率同源（2026-09-08 定版：古朴60/稀有28/史诗9/传说3），
    // 档内挑卡走 pickOfRarity（类型均分，道具 ×0.7）
    const weights = SDT.Cards.SHOP_WEIGHTS;
    const total = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
    const pickWeightedRarity = () => {
      let roll = Random.random('shop', 'reward') * total;
      for (const [rarity, weight] of Object.entries(weights)) {
        roll -= weight;
        if (roll <= 0) return rarity;
      }
      return '古朴';
    };
    // 2026-09-13 留言：同一面板不允许刷出同样的卡牌（同名不同版也算重复）
    const healSlot = lib.find(card => card.id === 'tt4-woodify') ||
      SDT.Cards.all().find(card => card.id === 'tt4-woodify');
    const panelTaken = new Set(healSlot ? [healSlot.name] : []);
    const pickRandomCard = (taken) => {
      for (let tries = 0; tries < 50; tries++) {
        const card = SDT.Cards.pickOfRarity(pickWeightedRarity());
        if (card && !(taken && taken.has(card.name))) return card;
      }
      const fallback = lib.filter(c => !(taken && taken.has(c.name)));
      return fallback.length ? fallback[Math.floor(Random.random('shop', 'reward') * fallback.length)] : null;
    };

    const slots = [];
    // 招财猫（需求 #4，2026-09-09）：携带时商店第一格的卡牌免费
    const catFree = !!(SDT.Base.carriedPet && SDT.Base.carriedPet()?.effect?.shopFree);
    for (let i = 0; i < 6; i++) {
      const card = pickRandomCard(panelTaken);
      if (card) panelTaken.add(card.name);
      slots.push(card
        ? { card, price: (catFree && i === 0) ? 0 : (SDT.Cards.PRICE[card.rarity] || 2), sold: false, free: catFree && i === 0 }
        : { empty: true, label: '卡牌库无货' });
    }
    // 初始牌槽位已移除：杀/火球为初始牌，不上架（2026-09-06）；神秘货箱特殊栏位仍可能刷出
    // 固定栏位（2026-09-10 需求）：2 币回 6 血，替代原金疮药（3 币回 10 血）；
    // 2026-09-12 老板拍板：桃与能量饮料完全重复，删桃，栏位改用能量饮料（同为 0 费回 6 血、币值 2）
    slots.push({ card: healSlot, price: 2, sold: false });
    // 初始攻击补充位（2026-09-08 老板定版）：固定栏位，1 币 1 张，每次到站最多补 5 张
    slots.push({ card: { ...SDT.Cards.SHA }, price: 1, sold: false, shaReplenish: 5 });
    const mysteryCard = (() => {
      // 神秘货箱同样不与面板重复（2026-09-13 留言口径）
      for (let tries = 0; tries < 50; tries++) {
        const card = lib[Math.floor(Random.random('shop', 'reward') * lib.length)];
        if (card && !panelTaken.has(card.name)) return card;
      }
      return null;
    })();
    if (mysteryCard) panelTaken.add(mysteryCard.name);
    slots.push(mysteryCard
      ? { card: mysteryCard, price: 3, sold: false, mystery: true }
      : { empty: true, label: '卡牌库无货' });
    return slots;
  }

  function openShop(stockKey, onClose) {
    if (transacting) return;
    if (typeof stockKey !== 'string') { onClose = stockKey; stockKey = ''; }   // 兼容旧调用（debug/回调直调）
    if (!['idle', 'moving', 'modal'].includes(game.state)) return;
    game.state = 'modal';
    setCardPageOpen(false);
    // D-1 防重刷（2026-09-19 审计）：货架按 shopKey 持久——同一家店（商店格 / 门旁商队）
    // 本局内重复进入不再重 roll、售出状态保留（此前每次 openShop 全量重掷，门旁商店可无限
    // 免费刷货）。货架表随对局存档落盘，刷新/读档同样不可刷。空 key（debug 直调）保持旧行为。
    if (stockKey) {
      game.shopStocks = game.shopStocks || {};
      if (!game.shopStocks[stockKey]) game.shopStocks[stockKey] = generateShopStock();
      game.shopStock = game.shopStocks[stockKey];
    } else {
      game.shopStock = generateShopStock();
    }
    shopSession = { stock:game.shopStock, current:captureBattleContext(game), merchantLine:0, root:null, bonusPending:false };
    bagReturn = null;
    shopNotice.clear();
    shelfReturn = null;
    selectedShopIndex = null;
    shopOnClose = onClose || null;
    const session = shopSession;
    const commissionCurrent = () => session === shopSession && session.current()
      && game.shopStock === session.stock && ['modal', 'idle'].includes(game.state);
    const revealCommission = () => openShopCommission({ game, UI, SDT, stockKey, save:() => persistShop(session),
      current:() => currentSession(session), continuationCurrent:commissionCurrent,
      renderShop:() => revealCommission() || renderShop(),
      leave:async (isCurrent, commit) => {
        if (!isCurrent()) return false;
        if (commit(() => { UI.hideOverlay(); game.state = 'idle'; return true; }) !== true) return false;
        const cb = shopOnClose;
        const accepted = cb ? await cb() : true;
        const closedTargetCurrent = isCurrent();
        // Callback acceptance ends this source without claiming ownership of its new page.
        if (accepted === false || !cb && !closedTargetCurrent) return false;
        if (shopSession === session) {
          shopSession = null;
          shopOnClose = null;
        }
        if (closedTargetCurrent) setBagReturnHook(null);
        return true;
      },
    });
    if (revealCommission()) return;
    renderShop();
  }

  // Reuse the approved HUD currency art; the surrounding text carries its meaning.
  const view = createShopView({
    coin: () => SDT.Icons?.img?.('coin') || '',
    card: (...args) => cardHTML(...args),
  });
  function slotAvailability(slot) {
    const exhausted = slot.sold || (slot.shaReplenish != null && slot.shaReplenish <= 0);
    const hasMoney = game.coins >= slot.price;
    const fits = exhausted || (slot.card && canReceive(slot.card));
    const state = exhausted ? 'sold' : !hasMoney ? 'short' : !fits ? 'full' : 'ready';
    const label = exhausted ? (slot.shaReplenish != null ? uiText('补充已售罄', 'Refills Sold Out') : uiText('已售出', 'Sold'))
      : !hasMoney ? shortOnCoins(slot.price) : !fits ? uiText('背包装不下', 'Backpack Full') : slot.free ? uiText('可免费领取', 'Free to Claim') : uiText('可购买', 'Available');
    return { exhausted, hasMoney, fits, state, label };
  }
  function slotPreviewLabel(slot, availability) {
    const title = shopItemTitle(slot);
    return uiText(
      `查看${title}详情，${slot.free ? '免费' : `${slot.price} 金币`}，${availability.label}`,
      `View ${title}, ${slot.free ? 'free' : shopCoinText(slot.price)}, ${availability.label}`,
    );
  }

  function countOwnedByName(name) {
    let count = 0;
    for (const item of game.ownedCards) if (item.card.name === name) count++;
    return count;
  }
  function shopStockHTML() {
    // Only this synchronous string-rendering batch shares the owned-name scan.
    let counts = null;
    const countOwned = name => {
      if (!counts) {
        counts = new Map();
        for (const item of game.ownedCards) {
          const ownedName = item.card.name;
          counts.set(ownedName, (counts.get(ownedName) || 0) + 1);
        }
      }
      return counts.get(name) || 0;
    };
    return game.shopStock.map((slot, index) => slotHTML(slot, index, countOwned)).join('');
  }
  // 商品原位保留身份、价格与售出状态；点选后才打开局部详情。
  function slotHTML(slot, index, countOwned) {
    if (slot.empty) return view.emptySlotHTML(slot.label);
    const availability = slotAvailability(slot);
    const { exhausted, hasMoney, state, label } = availability;
    const title = shopItemTitle(slot);
    const image = view.slotArtHTML(slot);
    const owned = !exhausted && (slot.shaReplenish != null || !slot.mystery)
      ? countOwned(slot.card?.name) : 0;
    const status = exhausted ? (slot.shaReplenish != null ? uiText('本站已补满', 'No Refills Remaining') : slot.mystery ? uiText('已购入 · 已揭晓', 'Purchased · Revealed') : '')
      : slot.shaReplenish != null ? uiText(`持有 ${owned} · 余 ${slot.shaReplenish}`, `Owned: ${owned} · In stock: ${slot.shaReplenish}`)
        : slot.mystery ? uiText('购买后揭晓', 'Revealed After Purchase') : owned > 0 ? uiText(`已持有 ${owned}`, `Owned: ${owned}`) : '';
    return view.slotHTML({ slot, index,
      get selected() { return selectedShopIndex === index; },
      exhausted, hasMoney, state, label, title, image, status,
      get previewLabel() { return slotPreviewLabel(slot, availability); } });
  }

  function shopDetailHTML() {
    const slot = game.shopStock[selectedShopIndex];
    if (!slot || slot.empty) return '';
    const { exhausted, hasMoney, fits } = slotAvailability(slot);
    const moneyStatus = !hasMoney ? shortOnCoins(slot.price) : '';
    const capacityStatus = !fits ? `${uiText('当前卡牌放不下：', 'This card will not fit: ')}${shopBagCapacityText()}` : '';
    const status = exhausted ? (slot.mystery
      ? uiText(`已购入「${shopItemTitle(slot)}」，已放入本次远征背包`, `Purchased “${shopItemTitle(slot)}” and added it to the expedition backpack`)
      : uiText('本站已售出', 'Sold at This Shop'))
      : [moneyStatus, capacityStatus].filter(Boolean).join(' · ');
    const unavailable = !hasMoney || !fits;
    const buyAct = slot.shaReplenish != null ? 'buySha' : 'buyCard';
    const rules = slot.mystery && !slot.sold ? uiText('随机卡牌 ×1牌；本次查看不会提前揭晓。', 'Contains 1 random card. It stays hidden until purchase.')
      : descRich(slot.card?.desc || '', slot.card?.id, slot.card) || uiText('此卡暂无规则描述。', 'This card has no rules description.');
    const description = gameLanguage() === 'en' && slot.card
      ? localizedCardDescription(slot.card.desc, slot.card.id, slot.card) : slot.card?.desc;
    const hasLongRules = String(description || '').replace(/<[^>]*>/g, '').length > 80;
    return view.detailHTML({ slot, get index() { return selectedShopIndex; }, exhausted, hasMoney, fits,
      moneyStatus, capacityStatus, status, unavailable, buyAct, rules, hasLongRules });
  }

  const tradeMotion = createShopTradeMotion({
    captureCurrent: () => {
      const session = shopSession;
      return () => currentSession(session);
    },
    reduceMotion: () => SDT.Motion?.reduceMotion?.(),
    renderCard: card => SDT.Cards.cardHTML ? SDT.Cards.cardHTML(card, 'sm') : esc(card.name ? displayCardName(card) : ''),
  });
  // 拒绝交易时先更新提示和货位，再重启该货位的抖动反馈。
  function denySlotFeedback(index, reason) {
    shopNotice.set(reason, 'warn');
    refreshShopSlot(index);
    tradeMotion.deny(index);
  }

  // showOverlay queues initial focus first. Only this rendered shop page may
  // restore its own browse snapshot on the following frame.
  function restoreBrowseOnFrame(root, snapshot, session, visibleSelector = '') {
    const version = pageVersion;
    const target = captureOverlayPage(UI);
    requestAnimationFrame(() => {
      if (!target.current() || pageVersion !== version || !currentSession(session) || !root?.isConnected
        || !target.body.contains(root) || (visibleSelector && target.body.querySelector(visibleSelector) !== root)) return;
      restoreShopBrowseState(root, UI.el?.ovBody, snapshot);
    });
  }

  function renderShop() {
    if (!currentSession(shopSession)) return false;
    const mounted = UI.el?.ovBody?.querySelector('.shop-market');
    if (mounted && mounted === shopSession.root && !UI.el?.overlay?.hidden
      && !UI.el?.overlay?.classList.contains('closing')) {
      refreshShopSlot();
      registerShopActs(mounted);
      return true;
    }
    inspection.cancel();
    const version = pageVersion + 1, session = shopSession;
    const slots = shopStockHTML();
    const sellableCount = game.ownedCards.filter(owned => SDT.Cards.isSellable(owned.card) && !owned.stored).length;
    // Read changing values where the template consumes them, after earlier art callbacks.
    UI.showOverlay('', view.marketHTML({ slots, sellableCount,
      get coins() { return game.coins; },
      get usedSlots() { return usedSlots(); },
      get bagCap() { return bagCap(); },
      get merchantLine() { return merchantLine(session.merchantLine); },
      get detailHidden() { return selectedShopIndex == null; },
      detailHTML:shopDetailHTML,
      noticeHTML:() => shopNotice.html({ className:'shop-live', tag:'span', elementId:'shopLive', keepEmpty:true }),
    }), 'page');
    pageVersion = version;
    shopPage = 'main';
    bagReturn = null;
    const shopRoot = document.querySelector('.shop-replica');
    session.root = shopRoot;
    inspection.setBackground(shopRoot, selectedShopIndex != null);
    registerShopActs(shopRoot);
    shopRoot?.addEventListener('sdt-dev-console-return', () => {
      const grid = shopRoot.querySelector('.shop-board-grid');
      if (grid) {
        const stockHTML = shopStockHTML();
        grid.innerHTML = SDT.Icons?.rich?.(stockHTML) || stockHTML;
      }
      refreshShopSlot(selectedShopIndex ?? 0);
    });
    shopRoot?.addEventListener('keydown', event => {
      if (/** @type {KeyboardEvent} */ (event).key !== 'Escape' || (selectedShopIndex == null && !inspection.isClosing())) return;
      event.preventDefault();
      event.stopPropagation();
      inspection.close();
    });
    UI.refresh(game);
    return true;
  }

  // 卖牌处二级界面：收购台（2026-09-10 留言 #23：只列出可以卖的牌，不再把不可卖的也铺出来置灰）
  function renderSellPage() {
    if (!currentSession(shopSession)) return false;
    inspection.cancel();
    const version = pageVersion + 1;
    const sellableOwned = game.ownedCards.filter(owned => SDT.Cards.isSellable(owned.card) && !owned.stored);   // 珍珠盒中存放的资源卡不在此列出（2026-09-10 #29）
    const total = sellableOwned.length;
    const totalValue = sellableOwned.reduce((sum, owned) => sum + SDT.Cards.sellPrice(owned.card), 0);
    const rows = sellableOwned.map(owned => view.sellRowHTML({
      get uid() { return owned.uid; },
      get card() { return owned.card; },
      get source() { return cardLocation(owned); },
      get price() { return SDT.Cards.sellPrice(owned.card); },
    })).join('');
    const ownedAll = game.ownedCards.length;
    const html = view.sellPageHTML({ rows, total, totalValue, ownedAll,
      get coins() { return game.coins; },
      noticeHTML:() => shopNotice.html({ className:'shop-live', tag:'span', keepEmpty:true }),
    });
    const mounted = UI.el?.ovBody?.querySelector('.shop-exchange');
    if (mounted && mounted === shopSession.root && !UI.el?.overlay?.hidden
      && !UI.el?.overlay?.classList.contains('closing')) {
      const template = mounted.ownerDocument.createElement('template');
      template.innerHTML = SDT.Icons?.rich?.(html) || html;
      syncViewChildren(mounted, template.content.firstElementChild);
    } else UI.showOverlay('', html, 'page');
    pageVersion = version;
    shopPage = 'sell';
    bagReturn = null;
    const shopRoot = document.querySelector('.shop-exchange');
    shopSession.root = shopRoot;
    registerShopActs(shopRoot);
    UI.refresh(game);
    return true;
  }

  // 购买后只重绘该货位/详情，原位同步其他商品状态与余额，不重播整页入场。
  function refreshShopSlot(index = null) {
    const slots = document.querySelectorAll('.shop-board-grid .shop-slot');
    const targets = index == null ? [...slots.keys()] : [index];
    for (const stockIndex of targets) {
      const el = slots[stockIndex];
      if (!el || !game.shopStock[stockIndex]) continue;
      const hadFocus = el.contains(document.activeElement);
      const html = slotHTML(game.shopStock[stockIndex], stockIndex, countOwnedByName);
      const template = el.ownerDocument.createElement('template');
      template.innerHTML = SDT.Icons?.rich?.(html) || html;
      const next = template.content.firstElementChild;
      el.className = next.className;
      el.setAttribute('data-availability', next.getAttribute('data-availability'));
      syncViewChildren(el, next);
      if (transacting) el.querySelectorAll('button').forEach(button => {
        if (!button.hasAttribute('data-room-disabled-after-save')) button.dataset.roomDisabledAfterSave = String(button.disabled);
        button.disabled = true;
      });
      if (hadFocus) {
        const current = document.querySelectorAll('.shop-board-grid .shop-slot')[stockIndex];
        (/** @type {HTMLElement} */ (current?.querySelector('.shop-preview') || document.querySelector('.shop-market .shop-bag-btn')))?.focus({ preventScroll:true });
      }
    }
    inspection.refresh();
    const pairs = [['resCards', game.ownedCards.length], ['resCoins', game.coins], ['resCap', `${usedSlots()}/${bagCap()}`]];
    for (const [id, val] of pairs) {
      const node = document.getElementById(id);
      if (!node) continue;
      if (node.textContent !== String(val) && typeof UI.popNum === 'function') UI.popNum(node);   // 数值变化弹跳（口径同 HUD popNum）
      node.textContent = val;
    }
    const sellHint = document.querySelector('.shop-market .sellpost-hint');
    const sellableCount = game.ownedCards.filter(owned => SDT.Cards.isSellable(owned.card) && !owned.stored).length;
    if (sellHint) sellHint.textContent = shopSellHint(sellableCount);
    document.querySelectorAll('.shop-board-grid .shop-slot').forEach((slot, stockIndex) => {
      const stock = game.shopStock[stockIndex];
      if (!stock || stock.empty) return;
      const availability = slotAvailability(stock);
      slot.classList.toggle('unaffordable', !availability.exhausted && !availability.hasMoney);
      /** @type {HTMLElement} */ (slot).dataset.availability = availability.state;
      const status = slot.querySelector('.shop-stock-state');
      if (status) status.textContent = availability.label;
      slot.querySelector('.shop-preview')?.setAttribute('aria-label', slotPreviewLabel(stock, availability));
    });
  }
  function registerShopActs(root) {
    const version = pageVersion, session = shopSession;
    const offers = game.shopStock.map(slot => ({ slot, card:slot.card, price:slot.price, free:slot.free,
      replenish:slot.shaReplenish != null }));
    const saleEntries = new Map(game.ownedCards.map(owned => [owned.uid, { owned, card:owned.card }]));
    // 页面重绘、离店、换店或换档后，旧动作不能按新货架索引继续成交。
    const live = () => root?.isConnected && version === pageVersion && currentSession(session);
    const register = createRoomActions(UI, () => !transacting && live(), { emptyData:true });
    register('shopTalk', () => {
      if (selectedShopIndex != null) return false;
      const line = root.querySelector('.shop-merchant-line');
      if (!line) return false;
      session.merchantLine = (session.merchantLine + 1) % merchantLines.length;
      line.textContent = `“${merchantLine(session.merchantLine)}”`;
    });
    const registerTrade = (name, handler) => register(name, async data => {
      transacting = true;
      let finishSave = () => {};
      try {
        finishSave = beginRoomSave(root, root.querySelector('.shop-live'), uiText('正在保存…', 'Saving…'));
        return await handler(data);
      } finally {
        transacting = false;
        publish(finishSave);
        const focus = inspection.takePendingFocus();
        if (focus && live()) publish(focus);
      }
    });
    const quotedSlot = (value, replenish) => {
      const index = Number(value), quote = offers[index], slot = game.shopStock[index];
      return Number.isInteger(index) && index >= 0 && quote && slot === quote.slot && slot.card === quote.card
        && slot.price === quote.price && slot.free === quote.free && quote.replenish === replenish
        && slot.card && !slot.empty && !slot.sold && Number.isFinite(slot.price) && slot.price >= 0 ? slot : null;
    };
    register('shopCloseInspect', inspection.close);
    register('shopInspect', data => {
      const i = Number(data.i);
      if (!game.shopStock[i] || game.shopStock[i].empty) return;
      inspection.open(i, root);
    });
    register('shopOpenBag', () => {
      // 关闭背包后回到商店当前页（主商店/收购台），不再踢回地图
      const returnPage = shopPage;
      const browseState = captureShopBrowseState(root, UI.el.ovBody, selectedShopIndex != null);
      inspection.cancel();
      const onReturn = commit => {
        if (bagReturn !== onReturn || version !== pageVersion || !currentSession(session)) return false;
        return commit(() => {
          if (!(returnPage === 'sell' ? renderSellPage : renderShop)()) return false;
          const selector = returnPage === 'sell' ? '.shop-exchange' : '.shop-market';
          const restoredRoot = UI.el.ovBody.querySelector(selector);
          if (!restoredRoot) return false;
          restoreBrowseOnFrame(restoredRoot, browseState, session, selector);
          return true;
        });
      };
      bagReturn = onReturn;
      openBackpack(onReturn, { presentation:false });
      // 商店经通用入口整理背包；战斗期间通用入口与战斗命令均拒绝打开。
    });
    // Both purchases have the same transaction and feedback order. Only their
    // messages and the replenishment/bonus continuation differ.
    const buy = async (data, replenish) => {
      const slot = quotedSlot(data.i, replenish);
      if (!slot || (replenish && (!Number.isInteger(slot.shaReplenish) || slot.shaReplenish <= 0))) return false;
      if (game.coins < slot.price) {
        UI.log(uiText('币不够，买不起', 'You do not have enough coins.'), 'warn');
        SDT.Sound.sfx('error');
        denySlotFeedback(+data.i, uiText(
          `币不够——${replenish ? '补一张初始攻击要' : '这张要'} ${slot.price} 币，身上只有 ${game.coins} 币`,
          `${replenish ? 'A Basic Attack refill' : 'This card'} costs ${shopCoinText(slot.price)}. You have ${shopCoinText(game.coins)}.`,
        ));
        return false;
      }
      if (!canReceive(slot.card)) {
        const capacity = shopBagCapacityText();
        UI.log(uiText(
          `[[icon:bag]] 当前卡牌放不下（${capacity}；${replenish ? '初始攻击每格最多叠 3 张，堆满后另占一格' : '装备每张占 1 格，其他同名每格最多叠 3 张，堆满后另占一格'}）`,
          `[[icon:bag]] This card will not fit (${capacity}). ${replenish ? 'Each slot holds up to 3 Basic Attacks.' : 'Equipment takes 1 slot per card. Other cards with the same name stack up to 3 per slot.'}`,
        ), 'warn');
        SDT.Sound.sfx('error');
        denySlotFeedback(+data.i, uiText(
          `${replenish ? '请先整理，再补充' : '请先整理，再购买'}（${capacity}）`,
          `Make room before ${replenish ? 'refilling' : 'buying'} (${capacity}).`,
        ));
        return false;
      }
      const result = await trades.buy({ index:Number(data.i), quote:offers[Number(data.i)], replenish, current:live });
      // The node owns the entire gift queue; retain only the pending continuation
      // here, including when a menu replaced this page while saving.
      if (result.ok && result.bonusReward) session.bonusPending = true;
      if (!result.ok) return result;
      const price = result.price, name = displayCardName(result.entry.card);
      // The receipt belongs to this shop session across menu/backpack rebuilds.
      // Page-specific feedback still belongs to the original mounted page.
      publish(() => tradeReceipt(session, uiText(
        replenish ? `已补充初始攻击 ×1 · 已入本次远征背包 · 支出 ${price} 币 · 剩余 ${game.coins} 币`
          : `${price === 0 ? '免费领取' : '已购入'}「${name}」 · 已入本次远征背包 · ${price === 0 ? '未扣币' : `支出 ${price} 币`} · 剩余 ${game.coins} 币`,
        `${price === 0 ? 'Claimed for free' : 'Purchased'} “${name}” · Added to backpack · ${price === 0 ? 'No charge' : `Paid ${shopCoinText(price)}`} · ${shopCoinText(game.coins)} remaining`,
      ), result.saved));
      if (!live()) return result;
      publish(() => SDT.Sound.sfx('tradeBuy'));
      publish(() => UI.log(uiText(
        replenish ? `[[icon:bag]] 补充初始攻击 ×1（- ${price} 币，剩 ${game.coins} · 本站还可补 ${slot.shaReplenish} 张）`
          : `[[icon:bag]] 购买卡牌【<b>${esc(name)}</b>】（- ${price} 币，剩 ${game.coins}）`,
        replenish ? `[[icon:bag]] Refilled <b>${esc(name)}</b> ×1 (−${shopCoinText(price)}, ${shopCoinText(game.coins)} remaining; refills left: ${slot.shaReplenish})`
          : `[[icon:bag]] ${price === 0 ? 'Claimed' : 'Purchased'} <b>${esc(name)}</b> (−${shopCoinText(price)}, ${shopCoinText(game.coins)} remaining)`,
      ), 'coin'));
      publish(() => tradeMotion.play(document.querySelectorAll('.shop-board-grid .shop-slot')[+data.i], slot));
      publish(() => refreshShopSlot(+data.i));
      if (!replenish && result.bonusReward) {
        if (!result.saved) {
          publish(() => shopNotice.set(uiText('本次已成交，附赠卡已保留；点击返回地图重试保存，成功后继续领取附赠', 'Trade complete and bonus card retained. Select Back to Map to retry saving, then claim the bonus.'), 'warn'));
          return result;
        }
        session.bonusPending = false;
        publish(() => UI.log(uiText('阿猫的礼物：附赠卡已保留，可在当前节点继续领取。', 'Apollo’s Gift: The bonus card is still here. You can claim it at this location.'), 'loot'));
        publish(() => SDT.Chests?.restore(game, result.bonusReward, () => {
          game.state = 'idle'; UI.refresh(game);
        }));
      }
      return result;
    };
    registerTrade('buyCard', data => buy(data, false));
    registerTrade('buySha', data => buy(data, true));
    registerTrade('sellCard', async data => {
      const uid = readCardInstanceUid(data);
      const index = game.ownedCards.findIndex(owned => owned.uid === uid);
      if (index < 0) return false;
      const owned = game.ownedCards[index];
      const source = cardLocation(owned);
      const quote = saleEntries.get(uid);
      if (!quote || quote.owned !== owned || quote.card !== owned.card || game.ownedCards.filter(item => item.uid === uid).length !== 1) return false;
      if (!SDT.Cards.isSellable(owned.card)) {
        const name = esc(displayCardName(owned.card));
        UI.log(uiText(`卡牌【${name}】不可出售`, `“${name}” cannot be sold.`), 'warn');
        return false;
      }
      if (owned.stored) return false;   // 珍珠盒存放中的卡不可出售（G-2，2026-09-29 夜班：与收购台渲染过滤同口径，直调 act 不再放行）
      const sellRoot = document.querySelector('.shop-exchange');
      const browseState = captureShopBrowseState(sellRoot, UI.el?.ovBody);
      const saleButtons = [...(sellRoot?.querySelectorAll('[data-act="sellCard"]') || [])];
      const saleIndex = saleButtons.findIndex(button => readCardInstanceUid(/** @type {HTMLElement} */ (button).dataset) === owned.uid);
      const result = await trades.sell({ uid, quote, current:live });
      if (!result.ok) return result;
      const price = result.price;
      const name = displayCardName(owned.card);
      publish(() => tradeReceipt(session, uiText(
        `已从${source}出售「${name}」×1 · 收入 ${price} 币 · 当前 ${game.coins} 币`,
        `Sold “${name}” ×1 from ${source} · Received ${shopCoinText(price)} · Balance: ${shopCoinText(game.coins)}`,
      ), result.saved));
      if (!live()) return result;
      publish(() => SDT.Sound.sfx('tradeSell'));
      publish(() => UI.log(uiText(
        `[[icon:coin]] 从${source}出售卡牌【<b>${esc(name)}</b>】×1（+ ${price} 币，现有 ${game.coins}）`,
        `[[icon:coin]] Sold <b>${esc(name)}</b> ×1 from ${source} (+${shopCoinText(price)}, balance: ${shopCoinText(game.coins)})`,
      ), 'coin'));
      publish(() => {
        if (!renderSellPage()) return;
        const restoredRoot = document.querySelector('.shop-exchange');
        const remaining = [...(restoredRoot?.querySelectorAll('[data-act="sellCard"]') || [])];
        if (browseState?.context?.focus?.keys?.act === 'sellCard') {
          const next = remaining[Math.min(saleIndex, remaining.length - 1)];
          const nextData = next && /** @type {HTMLElement} */ (next).dataset;
          browseState.context.focus.keys = nextData ? {
            act:'sellCard', uid:nextData.uid,
            ...(nextData.uidKind !== undefined ? { uidKind:nextData.uidKind } : {}),
          } : {act:'backShop'};
        }
        restoreBrowseOnFrame(restoredRoot, browseState, session);
      });
      return result;
    });
    register('openSell', () => {
      shelfReturn = captureShopBrowseState(root, UI.el?.ovBody, selectedShopIndex != null);
      renderSellPage();
    });
    register('backShop', () => {
      const snapshot = shelfReturn;
      shelfReturn = null;
      renderShop();
      const restoredRoot = UI.el?.ovBody?.querySelector('.shop-market');
      restoreBrowseOnFrame(restoredRoot, snapshot, session, '.shop-market');
    });
    let closing = false;
    register('closeShop', async () => {
      if (closing) return false;
      closing = true;
      transacting = true;
      let finishSave = () => {};
      let cb, bonusReward;
      try {
        finishSave = beginRoomSave(root, root.querySelector('.shop-live'), uiText('正在保存…', 'Saving…'));
        const saved = !session.unsaved || await persistShop(session);
        if (!live()) return false;
        if (!saved) {
          publish(() => shopNotice.set(uiText('本局已成交，保存仍未成功；请再次点击返回地图重试保存', 'Trade complete, but saving still failed. Select Back to Map again to retry.'), 'warn'));
          publish(() => UI.log(shopNotice.text, 'warn'));
          return false;
        }
        bonusReward = session.bonusPending ? nodeChestRewardAt(game) : null;
        shopSession = null;
        bagReturn = null;
        shelfReturn = null;
        pageVersion++;
        cb = shopOnClose; shopOnClose = null;
        publish(inspection.cancel);
        publish(() => UI.hideOverlay());
        game.state = 'idle';
      } finally {
        transacting = false;
        closing = false;
        publish(finishSave);
      }
      // Release the old page's save lock before its continuation can open a new room.
      // A presentation failure cannot undo the completed save and departure.
      if (bonusReward) {
        publish(() => SDT.Chests?.restore(game, bonusReward, () => {
          game.state = 'idle'; UI.refresh(game);
        }));
        return true;
      }
      try { if (cb) await cb(); else await UI.refresh(game); } catch { /* Departure is committed. */ }
      return true;
    });
    const restorePage = shopPage === 'sell' ? renderSellPage : renderShop;
    setBagReturnHook(commit => version === pageVersion && currentSession(session) ? commit(restorePage) : false);
  }

  return { openShop };
}

export { createShopController };
