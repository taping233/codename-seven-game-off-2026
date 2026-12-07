import { uiText, translateGameText } from '../ui/game-language.js';
import { createLegacyBagUse } from './bag-legacy-use.js';
import { readCardInstanceUid } from '../ui/card-instance-dom-identity.js';
import { createBagContainerPages } from './bag-container-pages.js';
import { createBagInventoryActions } from './bag-inventory-actions.js';
import { appendUsedPocketCard, summarizePocketCounts } from './used-pocket-quantity.js';
import { patchBackpackPane, captureBackpackPosition, restoreBackpackPosition } from './bag-pane-view.js';
import { deriveBagRenderState, syncBagCardOrder } from '../core/bag-render-derivation.js';
import { deriveBagSupplyWindow } from '../core/bag-supply-window.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
/* ESM 垫片：window.SDT 命名空间的模块内引用（由 main.js 的加载顺序保证已存在） */
const UI = window.SDT.UI;
const SDT = window.SDT;
import { esc } from '../core/shared.js';
import { MAP, bagCap, safeCap } from '../run/game.session.js';
import { escAttr } from '../core/shared.js';
import { cardStacks, game, newUid, safeUsed, saveGame, usedSlots } from '../run/game.session.js';
import { Random } from '../core/random.js';
import { setBagReturnHook as _setBagReturnHook, claimBagReturnHook, returnToBagSource } from './bag-return-hook.js';
import { _set_cardPageOpen } from './game.cardslib.js';
import { bagSlots } from './game.bag.bridge.js';
import { bagDrag, resetBagDrag } from './game.bag.drag.js';
import { bagUseStatus, mapBagUseHint } from './game.bag.rules.js';
import { isBagOperationPending, projectBagOperation, runBagOperation } from './bag-operation.js';
import { pageHTML as bagV2PageHTML, rarityOf as bagV2Rarity } from './game.bag.view2.js';
import { captureBattleContext } from '../battle/battle-loader.js';
import { createRewardOrganizer } from './game.reward-organizer.js';
import { captureInventoryZoomActions } from '../ui/inventory-zoom.js';
import { createOperationNotice } from '../ui/operation-notice.js';
import { claimInputIsolation } from '../ui/input-isolation.js';
import { createSafeTransfer } from './game.bag.safe-transfer.js';
import { completeRunCheckpoint } from '../core/run-checkpoint.js';
function closeBagZoom() {
  const zoom = document.getElementById('cardZoom');
  // Finish the old detail before new page actions capture their view owner.
  if (typeof /** @type {HTMLElement & {_closeCardZoom?: (immediate?: boolean) => void}} */ (zoom)?._closeCardZoom === 'function') /** @type {HTMLElement & {_closeCardZoom?: (immediate?: boolean) => void}} */ (zoom)._closeCardZoom(true);
  else /** @type {HTMLElement} */ (zoom?.querySelector('.cz-backdrop'))?.click();
}
function captureBagView(rootFor = null) {
  const sameRun = captureBattleContext(game), cards = game.ownedCards, page = captureOverlayPage(UI);
  const zoom = document.getElementById('cardZoom');
  return () => sameRun() && !game.battleActive && game.ownedCards === cards && game.runActive && game.state === 'modal'
    && !UI.el.overlay.hidden && !UI.el.overlay.classList?.contains('closing')
    && page.matches({ includeRoot:!rootFor, includeRevision:false })
    && (!rootFor || !page.body || page.body.firstElementChild === rootFor())
    && (rootFor || document.getElementById('cardZoom') === zoom);
}
function bagAct(name, handler, current = captureBagView()) {
  UI.act(name, data => { if (current()) return handler(data); });
}
bagSlots.showBackpack = showBackpack;
bagSlots.closeBackpack = closeBackpack;
let requestedBagSection = null;
let bagZone = 'bag', bagFilter = 'all', bagSortKey = 'rarity';
let supplyPage = 0n, supplyEpoch = 0n, supplyRender = 0n;
let supplyRun = null, supplyCards = null, supplyInventory = null, supplyEntries = [];
let supplyZone = null, supplyFilter = null, supplyOwner = null;

function sameSupplyEntries(inventory, entries, counts = null) {
  if (inventory.length !== entries.length) return false;
  for (let index = 0; index < inventory.length; index++) {
    const present = index in inventory;
    if (present !== (index in entries)) return false;
    if (!present) continue;
    const entry = inventory[index];
    if (entry !== entries[index] || (counts && !Object.is(entry.count, counts[index]))) return false;
  }
  return true;
}

function prepareSupplyWindow() {
  const inventory = game.inventory;
  const topologyChanged = inventory !== supplyInventory || !sameSupplyEntries(inventory, supplyEntries);
  if (!supplyRun?.() || game.ownedCards !== supplyCards || topologyChanged) {
    supplyEpoch++;
    supplyPage = 0n;
    supplyRun = captureBattleContext(game);
    supplyCards = game.ownedCards;
    supplyInventory = inventory;
    supplyEntries = inventory.slice();
  }
  if (supplyZone !== bagZone || supplyFilter !== bagFilter) supplyPage = 0n;
  supplyZone = bagZone; supplyFilter = bagFilter;
  supplyOwner = null;
  const token = (++supplyRender).toString();
  if (bagZone !== 'bag' || !['all', 'supply'].includes(bagFilter)) return null;
  const model = deriveBagSupplyWindow({ inventory, page:supplyPage, windowSize:48 });
  supplyPage = model.pager.page;
  const tiles = model.tiles.map(tile => ({ ...tile,
    paneKey:JSON.stringify(['supply', supplyEpoch.toString(), tile.sourceIndex, tile.ordinal]) }));
  return { ...model, tiles, token };
}

function bindSupplyPager(model) {
  if (!model?.pager.visible) return;
  const root = UI.el.ovBody.firstElementChild, pager = root.querySelector('.bag-supply-pager');
  if (!pager) return;
  const input = /** @type {HTMLInputElement} */ (pager.querySelector('[data-supply-page]'));
  const status = pager.querySelector('[data-supply-status]');
  const readout = status.textContent;
  const currentView = captureBagView(() => root), inventory = game.inventory;
  const entries = inventory.slice(), counts = entries.map(entry => entry.count);
  const zone = bagZone, filter = bagFilter, owner = {};
  supplyOwner = owner;
  const current = data => supplyOwner === owner && currentView() && bagZone === zone && bagFilter === filter
    && game.inventory === inventory && sameSupplyEntries(inventory, entries, counts)
    && root.querySelector('.bag-supply-pager') === pager && pager.isConnected
    && data.supplyOwner === model.token && !isBagOperationPending(game);
  const navigate = (data, action) => {
    if (!current(data)) return false;
    let page = model.pager.page;
    if (action === 'jump') {
      const text = input.value.trim();
      if (!/^\d+$/.test(text)) {
        input.setAttribute('aria-invalid', 'true'); status.textContent = uiText('请输入十进制物资页号', 'Enter a whole-number supply page'); return false;
      }
      page = BigInt(text) - 1n;
    } else if (action === 'first') page = 0n;
    else if (action === 'previous') page--;
    else if (action === 'next') page++;
    else if (action === 'last') page = model.pager.pageCount - 1n;
    supplyPage = page < 0n ? 0n : page >= model.pager.pageCount ? model.pager.pageCount - 1n : page;
    if (supplyPage === model.pager.page) {
      input.removeAttribute('aria-invalid'); input.value = (supplyPage + 1n).toString();
      status.textContent = readout;
      return false;
    }
    showBackpack(true);
    return true;
  };
  for (const [name, action] of [['First','first'], ['Previous','previous'], ['Next','next'], ['Last','last'], ['Jump','jump']]) {
    UI.act(`bagSupply${name}`, data => navigate(data, action));
  }
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault(); navigate({ supplyOwner:model.token }, 'jump');
    }
  };
}
let bagReceipt = null;
const bagNotice = createOperationNotice();
const { button:safeTransferButton, move:moveStackSafe } = createSafeTransfer({
  UI, game, shaName:SDT.Cards.SHA.name, bagCap, safeCap, usedSlots, safeUsed,
  baseCap:() => SDT.Base.bagCap(), refresh:showBackpack, save:saveGame, closeZoom:closeBagZoom,
  captureContext:() => captureBattleContext(game), beforeSelection:rememberBagPosition,
  cardHTML:card => SDT.Cards.cardHTML(card), sound:kind => SDT.Sound.sfx(kind), receipt:setBagReceipt,
});
function setBagReceipt(text, tone = 'ok') {
  bagReceipt = { cards:game.ownedCards };
  bagNotice.set(text, tone);
}
let bagReturnPosition = null;
function rememberBagPosition(name) {
  const position = captureBackpackPosition(UI.el.ovBody, name);
  if (position) bagReturnPosition = { position, current:captureBattleContext(game), cards:game.ownedCards };
}
const { discardOwnedCard, showDiscardConfirm } = createBagInventoryActions({
  UI, game, readCards:() => SDT.Cards, newUid, baseCap:() => SDT.Base.bagCap(), saveGame, showBackpack,
  captureContext:() => captureBattleContext(game), captureBagView, rememberBagPosition,
  closeZoom:closeBagZoom, setReceipt:setBagReceipt,
});
game.discardCard = discardOwnedCard;
function showBackpackSection(section) {
  if (game.battleActive) return;
  requestedBagSection = ['safe', 'pocket'].includes(section) ? section : 'main';
  return showBackpack();
}
bagSlots.moveStackOrder = moveStackOrder;
bagSlots.moveStackSafe = moveStackSafe;
bagSlots.showDiscardConfirm = showDiscardConfirm;
bagSlots.organizeReward = createRewardOrganizer({ UI, game, shaName:SDT.Cards.SHA.name,
  usedSlots, bagCap, safeUsed, safeCap, moveStackSafe, discardOwnedCard });
bagSlots.pocketAdd = pocketAdd;   // 本体函数经桥供 drag/settle 片调用（contracts 拒环）
const { useOwnedCard } = createLegacyBagUse({ UI, game, readCards:() => SDT.Cards, baseCap:() => SDT.Base.bagCap(),
  items:MAP.items, Random, newUid, saveGame, showBackpack, usedSlots, bagCap,
  captureContext:() => captureBattleContext(game), setBagReceipt,
  beforePresent:() => { closeBagZoom(); return captureBagView(); } });
const { openPouchStore, openPearlStore } = createBagContainerPages({ UI, game, readCards:() => SDT.Cards,
  sound:kind => SDT.Sound.sfx(kind), baseCap:() => SDT.Base.bagCap(), cardStacks,
  captureContext:() => captureBattleContext(game),
  usedSlots, bagCap, saveGame, showBackpack, rememberBagPosition, captureBagView, bagAct,
  rich:html => SDT.Icons.rich(html) });


  function pocketAdd(card) {
    appendUsedPocketCard(game.usedPocket, card);
  }

  function bagUseButton(card, uid) {
    const status = bagUseStatus(card, uid, { game, usedSlots, bagCap, baseCap: () => SDT.Base.bagCap() });
    return `<button class="ov-btn ok" data-act="useDetailCard"${status.reason ? ` disabled title="${escAttr(status.reason)}"` : ''}>${esc(status.label)}</button>`;
  }

  // ---------- 背包显示顺序（v0.21：卡牌堆可拖拽排序，随存档保存） ----------
  // cardOrder = 卡名列表；新出现的堆追加到末尾，已消失的堆自动移除
  function syncCardOrder(bagStacks = cardStacks(false), safeStacks = cardStacks(true)) {
    game.cardOrder = syncBagCardOrder(bagStacks, safeStacks, game.cardOrder || []);
  }

  function sortStacksByOrder(stacks, orderIndex) {
    const idx = n => orderIndex.get(n) ?? -1;
    return stacks.slice().sort((a, b) => idx(a.card.name) - idx(b.card.name));
  }

  // 把 srcName 的堆移到 beforeName 之前（beforeName 缺省 = 移到末尾）
  function moveStackOrder(srcName, beforeName, lease) {
    if (game.battleActive || !lease?.current()) return false;
    syncCardOrder();
    const ord = game.cardOrder.filter(n => n !== srcName);
    const di = beforeName ? ord.indexOf(beforeName) : -1;
    ord.splice(di < 0 ? ord.length : di, 0, srcName);
    game.cardOrder = ord;
  }

  function closeBackpack() {
    if (!backpackOpen || !UI.el.ovBody?.querySelector('.bag-view') || !bagRunCurrent?.()) return false;
    if (bagClosePending?.owner === bagReturnOwner && bagClosePending.current === bagRunCurrent) return bagClosePending.promise;
    const owner = bagReturnOwner, sameBag = captureBagView(), body = UI.el.ovBody;
    const root = /** @type {HTMLElement} */ (body.firstElementChild), current = bagRunCurrent;
    rememberBagPosition();
    const finish = () => {
      backpackOpen = false;
      bagReturnOwner = null;
      bagRunCurrent = null;
      resetBagDrag();
      UI.refresh(game);
      return true;
    };
    if (owner) {
      const closing = { owner, current, promise:null };
      const releaseInput = claimInputIsolation(root);
      closing.promise = returnToBagSource(owner, { isCurrent:sameBag,
        onSuccess:() => {
          if (bagReturnOwner === owner && bagRunCurrent === current && current()) finish();
        } }).then(returned => {
        if (returned !== false) return true;
        if (bagReturnOwner !== owner || bagRunCurrent !== current || !current()) return false;
        if (sameBag()) setBagReceipt(uiText('来源页面暂未恢复，请再次点击返回；背包与待领进度已保留。', 'The previous screen could not reopen. Try Back again. Your backpack and reward progress were kept.'), 'warn');
        return false;
      }).finally(() => {
        releaseInput();
        if (bagClosePending === closing) bagClosePending = null;
      });
      bagClosePending = closing;
      return closing.promise;
    }
    if (!sameBag()) return false;
    UI.hideOverlay();
    game.state = 'idle';
    return finish();
  }



  // —— 需求（2026-09-13 老板）：背包按稀有度 / 按种类一键排序 ——
  // 排序直接重写 cardOrder（与拖拽排序共用同一持久化通道），背包 + 安全格的所有堆一起参与
  const RARITY_RANK = { '传说': 5, '史诗': 4, '稀有': 3, '古朴': 2, '初始': 1 };
  function typeRank(card) {
    const i = (SDT.Cards.TYPES || []).indexOf(card && card.type);
    return i < 0 ? 99 : i;
  }
  function sortBagBy(kind) {
    const sameRun = captureBattleContext(game), cards = game.ownedCards, currentView = captureBagView();
    return runBagOperation(game, { UI, isCurrent:() => sameRun() && game.ownedCards === cards }, lease => {
      bagSortKey = kind;
      const bagStacks = cardStacks(false), safeStacks = cardStacks(true);
      syncCardOrder(bagStacks, safeStacks);
      const all = bagStacks.concat(safeStacks);
      /** @type {ReturnType<typeof SDT.Cards.createRarityContext>} */
      let rarityContext = null;
      let contextFacade = null, contextFactory = null;
      function rarityRank(card) {
        if (!card) return 0;
        const facade = SDT.Cards, factory = facade.createRarityContext;
        if (rarityContext && (facade !== contextFacade || factory !== contextFactory || !rarityContext.isCurrent())) {
          rarityContext = null;
        }
        if (!rarityContext && typeof factory === 'function') {
          rarityContext = facade.createRarityContext();
          contextFacade = facade;
          contextFactory = factory;
        }
        const r = rarityContext ? rarityContext.rarityOf(card)
          : (SDT.Cards.rarityOf ? SDT.Cards.rarityOf(card) : card.rarity);
        return Object.hasOwn(RARITY_RANK, r) ? RARITY_RANK[r] : 0;
      }
      all.sort((a, b) => {
        const first = kind === 'rarity' ? rarityRank(b.card) - rarityRank(a.card) : typeRank(a.card) - typeRank(b.card);
        if (first) return first;
        const second = kind === 'rarity' ? typeRank(a.card) - typeRank(b.card) : rarityRank(b.card) - rarityRank(a.card);
        if (second) return second;
        return String(a.card.name).localeCompare(String(b.card.name), 'zh');
      });
      game.cardOrder = all.map(s => s.card.name);
      return completeRunCheckpoint(saveGame, saved => {
        if (lease.current() && currentView()) showBackpack(true);
        return saved;
      });
    });
  }

  // —— v2 玻璃界面（2026-10-15 WF-bag-redesign-1015 实装，老板拍板绝区零方向）：
  // 表现层在纯渲染切片 game.bag.view2.js（架构门：壳行数不上浮、切片不得 import 壳）；
  // 壳负责数据组装（bagZoneTiles）与动作注册，跨区移动 = 拖到左栏分区钮或点详情按钮。
  function bagVisibleStacks(renderState) {
    const { bagStacks, safeStacks, orderIndex } = renderState;
    if (bagZone === 'safe') return sortStacksByOrder(safeStacks, orderIndex);
    if (bagFilter === 'supply') return [];
    const stacks = bagFilter === 'all' ? bagStacks : bagStacks.filter(({ card }) => {
      const type = card.type;
      return bagFilter === 'move' ? type === '武术' || type === '法术' || type === '能力卡' : type === bagFilter;
    });
    return sortStacksByOrder(stacks, orderIndex);
  }
  function bagZoneTiles(renderState, supplyWindow) {
    if (bagZone === 'safe') {
      return bagVisibleStacks(renderState).map(st => ({ uids:st.uids, name: st.card.name, card: st.card, rarity: bagV2Rarity(st.card), type: st.card.type, cost: st.card.cost, count: st.count, safe: 1, zone: 'safe' }));
    }
    if (bagZone === 'pocket') {
      return game.usedPocket.map((p, pocketIndex) => ({ pocketIndex, name: p.card.name, card: p.card, rarity: bagV2Rarity(p.card), type: p.card.type, cost: p.card.cost, count: p.count, zone: 'pocket' }));
    }
    const supplies = supplyWindow?.tiles || null;
    if (supplies && bagFilter === 'supply') return supplies;
    const cards = bagVisibleStacks(renderState).map(st => ({ uids:st.uids, name: st.card.name, card: st.card, rarity: bagV2Rarity(st.card), type: st.card.type, cost: st.card.cost, count: st.count, safe: 0, zone: 'bag', useStatus:st.card.type === '道具' ? bagUseStatus(st.card, st.uids[0], { game, usedSlots, bagCap, renderState }) : null }));
    return supplies ? [...supplies, ...cards] : cards;
  }
  function findBagStack(name, safe, uid = null) {
    return cardStacks(safe).find(st => uid != null && uid !== '' ? st.uids.includes(uid) : st.card.name === name)
      || (!safe ? game.inventory.find(it => it.name === name) : null);
  }
  // 看卡操作台（2026-10-15 老板定向：右侧复用基地仓库同款 inventory-zoom 界面）：
  // 点格子直接开 presentation:'inventory' 特写——大真卡面 + camp-card-actions 页脚。
  function openBagZoom(name, safe, pocket = false, returnFocus = null, uid = null, pocketIndex = null) {
    const visibleEntries = () => {
      if (pocket) return game.usedPocket;
      const renderState = deriveBagRenderState(game, SDT.Base.bagCap());
      return bagZone === 'pocket' ? game.usedPocket : bagVisibleStacks(renderState);
    };
    const entry = pocket ? (Number.isInteger(pocketIndex) ? game.usedPocket[pocketIndex] : null) : findBagStack(name, safe, uid);
    if (!entry?.card) return;   // 物资格不开浮层：名称/等级/价值在格子与 tooltip 上
    const representativeUid = pocket ? null : entry.uids[0];
    const currentEntry = () => visibleEntries().find(item => pocket ? item === entry : item.uids.includes(representativeUid));
    const tiles = [.../** @type {NodeListOf<HTMLElement>} */ (UI.el.ovBody?.querySelectorAll('.bag-tile[data-stack]') || [])];
    const source = tiles.find(tile => pocket ? Number(tile.dataset.pocketIndex) === pocketIndex
      : representativeUid != null && representativeUid !== '' ? readCardInstanceUid(tile.dataset) === representativeUid : tile.dataset.stack === name);
    const focus = returnFocus || source;
    const root = /** @type {HTMLElement} */ (UI.el.ovBody?.firstElementChild), zone = bagZone, filter = bagFilter;
    const sourceView = captureBagView(() => root);
    const sourceCurrent = () => sourceView() && bagZone === zone && bagFilter === filter;
    /** @type {import('../ui/ui.dom.types.js').CardZoomElement | null} */
    let zoom = null;
    let browseCurrent = () => false;
    const writing = () => isBagOperationPending(game) || root?.inert || zoom?.getAttribute('aria-busy') === 'true';
    const canNavigate = () => sourceCurrent() && browseCurrent() && !writing();
    const refreshBrowse = () => { if (zoom && document.getElementById('cardZoom') === zoom) zoom._refreshCardZoomBrowse?.(); };
    const reopen = next => openBagZoom(next.card.name, safe, pocket, focus,
      pocket ? null : next.uids[0], pocket ? game.usedPocket.indexOf(next) : null);
    const browse = {
      getBrowseState:() => {
        const entries = visibleEntries();
        return { items:entries.map(item => item.card),
          index:entries.findIndex(item => pocket ? item === entry : item.uids.includes(representativeUid)) };
      },
      canNavigate,
      onBrowse:(card, index) => {
        if (!canNavigate()) return;
        const next = visibleEntries()[index];
        if (next?.card === card) reopen(next);
      },
      onReopen:() => {
        if (!sourceCurrent() || writing()) return false;
        const current = currentEntry();
        if (!current) return false;
        reopen(current);
        return true;
      },
    };
    if (pocket) {
      UI.showCardZoom(entry.card, { ...browse, presentation: 'inventory', from: source, returnFocus: focus,
        footer: `<div class="camp-detail"><p>${uiText(`已消耗 ${esc(entry.count)} 张`, `Spent: ${esc(entry.count)}`)} · ${['道具', '装备'].includes(entry.card.type) ? uiText('火堆不可复原；能源结晶可按顺序复原。', 'Campfires cannot recover this card. Energy Crystals can recover it in order.') : uiText('可在火堆或使用复原道具取回。', 'Recover at a Campfire or with a recovery item.')}</p></div>` });
      zoom = /** @type {import('../ui/ui.dom.types.js').CardZoomElement} */ (document.getElementById('cardZoom'));
      browseCurrent = captureBagView();
      projectBagOperation(game, UI);
      refreshBrowse();
      return;
    }
    const st = entry;
    const card = st.card, safeFlag = !!safe;
    const usable = !safeFlag && card.type === '道具';
    const isSha = card.id === SDT.Cards.SHA.id;
    const closeZoom = closeBagZoom;
    const btns = [];
    if (usable) btns.push(bagUseButton(card, st.uids[0]));
    if (card.id === 'tt2-pearlbox') btns.push(`<button class="ov-btn ok" data-act="pearlStoreZoom">[[icon:pearl-box]] ${uiText('打开珍珠盒', 'Open Pearl Box')}</button>`);
    if (card.id === 'tt7-stratagem' && !safeFlag) btns.push(`<button class="ov-btn ok" data-act="pouchStoreZoom">[[icon:spell-pouch]] ${uiText('打开锦囊（存放法术 ×3）', 'Open Mage’s Pouch (holds 3 Spells)')}</button>`);
    if (safeFlag) btns.push(safeTransferButton(card.name, false, 'zoomMoveToBag'));
    else if (!isSha) btns.push(safeTransferButton(card.name, true, 'zoomMoveToSafe'));
    if (!isSha) btns.push(`<button class="ov-btn danger" data-act="detailDiscard">${uiText('丢弃 1 张', 'Discard 1')}</button>`);
    const zoneLabel = safeFlag ? uiText('安全格', 'Safe Slots') : uiText('随身背包', 'Backpack');
    const material = SDT.Base.materialInfo?.(card);
    const locks = game.ownedCards.filter(owned => st.uids.includes(owned.uid) && owned.heroRoadBattles > 0)
      .map(owned => uiText(`还需赢 ${owned.heroRoadBattles} 场`, `${owned.heroRoadBattles} wins remaining`));
    const lockHint = locks.length ? uiText(`英雄之路锁定 ${locks.length} 张 · ${locks.join('、')}`, `Hero's Journey locks ${locks.length} · ${locks.join(', ')}`) : '';
    const hint = safeFlag ? uiText('撤离失败也能带回基地。', 'Returns to base even if extraction fails.')
      : material ? uiText('不计入散装物资估值；带回后在仓库使用，计入基地库存。', 'Separate from loose supplies. Use this card in the Warehouse after extraction to add it to base stock.')
      : card.type === '道具' ? translateGameText(mapBagUseHint(card)) || uiText('治疗、复原与通行证B/C可在背包使用；其余道具依效果在战斗使用。', 'Healing, recovery and B/C passes work from the Backpack. Other items are used in combat as their effects allow.')
      : '';
    UI.showCardZoom(card, {
      ...browse,
      presentation: 'inventory',
      from: source, returnFocus: focus,
      footer: `<div class="camp-detail camp-card-actions"><div class="inspect-meta"><span class="inspect-count">${uiText('持有', 'Owned')} <b>×${esc(st.count)}</b>${uiText(' 张', '')}</span><span class="inspect-collection-state">${zoneLabel}</span></div>${lockHint ? `<p class="inspect-collection-hint">${esc(lockHint)}</p>` : ''}${hint ? `<p class="inspect-collection-hint">${esc(hint)}</p>` : ''}${btns.length ? `<div class="ov-btns">${btns.join('')}</div>` : ''}${bagNotice.html({ className:'bag-receipt', keepEmpty:true })}</div>`,
    });
    zoom = /** @type {import('../ui/ui.dom.types.js').CardZoomElement} */ (document.getElementById('cardZoom'));
    const detailAct = (action, handler, mutation = true) => bagAct(action, data => {
      if (mutation && isBagOperationPending(game)) return false;
      const result = handler(data);
      refreshBrowse();
      return result && typeof result.then === 'function' ? Promise.resolve(result).finally(refreshBrowse) : result;
    });
    // 特写页动作：特写打开时注册（旧守卫语义——特写被新详情替换即失效，生命周期测试锚定）
    detailAct('useDetailCard', () => { rememberBagPosition(card.name); return useOwnedCard(st.uids[0], captureBagView()); });
    if (safeFlag) detailAct('zoomMoveToBag', () => moveStackSafe(card.name, false, { beforeMove:closeZoom }));
    else if (!isSha) detailAct('zoomMoveToSafe', () => moveStackSafe(card.name, true, { beforeMove:closeZoom, onCancel:() => openBagZoom(card.name, false, false, focus, representativeUid) }));
    if (card.id === 'tt2-pearlbox') detailAct('pearlStoreZoom', () => { closeZoom(); openPearlStore(); }, false);
    if (card.id === 'tt7-stratagem' && !safeFlag) detailAct('pouchStoreZoom', () => { closeZoom(); openPouchStore(); }, false);
    detailAct('detailDiscard', () => showDiscardConfirm(card.name, safeFlag));
    captureInventoryZoomActions();
    browseCurrent = captureBagView();
    projectBagOperation(game, UI);
    refreshBrowse();
  }
  function showBackpack(refreshOnly) {
    if (game.battleActive) {
      UI.log(uiText('[[icon:lock]] 战斗中无法打开背包；战斗结束后可回地图整理', '[[icon:lock]] The Backpack is unavailable during combat. Open it from the map when combat ends.'), 'warn');
      return;
    }
    // 卡牌特写浮层挂在 body（overlay 之外）：此时按 B / 点背包按钮 = 先收回特写，
    // 不动背包——否则背包关闭后特写残留在局内画面上
    if (!refreshOnly) {
      const zoom = document.getElementById('cardZoom');
      if (zoom) { /** @type {HTMLElement} */ (zoom.querySelector('.cz-backdrop'))?.click(); return; }
    }
    if (!game.runActive) return;   // v0.21：只有对局中才有背包（基地/标题界面不响应 B）
    // 选人页开着（myClass 为空）时背包会覆盖选人页，关闭时把状态还原成 idle——
    // 选角就此被跳过，能不选人物直接走进战斗格。直接禁掉（2026-09-09 老板实测）
    if (!game.myClass) {
      UI.log(uiText('[[icon:medal]] 先选择本局角色，再整理背包', '[[icon:medal]] Choose a character before using the Backpack.'), 'warn');
      return;
    }
    // 2026-09-09 留言 #13：搜刮界面也能打开背包整理 / 丢弃卡牌——
    // 挂起开箱流程（作废搜索演出计时器），关闭背包时回到当前搜刮面板继续开箱。
    // 旧版直接拦截是因为关背包会吞掉后续奖励，现在用 Chests.suspend/resume 保住流程
    const bagVisible = !!UI.el.ovBody?.querySelector('.bag-view') && !UI.el.overlay.hidden;
    if (!refreshOnly && backpackOpen && bagVisible && game.state === 'modal') {
      return closeBackpack();
    }
    if (game.state !== 'idle' && game.state !== 'modal') {
      // 不再静默返回：状态卡死（如移动链中断停在 moving）时玩家点击无任何反馈，
      // 表现为「背包打不开」。给出提示便于定位；moveBy 看门狗会在数秒内自愈回 idle。
      if (!refreshOnly) UI.log(uiText(`[[icon:hourglass]] 当前动作进行中（${game.state}），稍候再打开背包`, '[[icon:hourglass]] Wait for the current action before opening the Backpack.'), 'warn');
      return;
    }
    if (!bagVisible) {
      const source = claimBagReturnHook();
      if (!refreshOnly || !backpackOpen || !bagRunCurrent?.() || source) {
        const overChest = !!(!source && UI.el.ovBody?.querySelector('.cqo-overview, .reward-v14')
          && SDT.Chests?.isOpen?.() && SDT.Chests?.suspend?.());
        bagReturnOwner = overChest ? claimBagReturnHook(commit => SDT.Chests?.isOpen?.()
          && typeof SDT.Chests.resume === 'function' ? commit(() => SDT.Chests.resume()) : false) : source;
        bagRunCurrent = captureBattleContext(game);
      }
    }
    // 拖拽进行中重开背包：清理浮影等残留状态
    if (bagDrag) resetBagDrag();
    if (bagReceipt?.cards !== game.ownedCards) { bagReceipt = null; bagNotice.clear(); }
    game.state = 'modal';
    backpackOpen = true;
    _set_cardPageOpen(false);
    // This snapshot belongs to this render; actions keep using live capacity checks.
    const renderState = deriveBagRenderState(game, SDT.Base.bagCap());
    game.cardOrder = renderState.cardOrder;
    const { cap, baseCap, total, pearlStoredN, capacityText, used, bagCardN, safeCardN, supplyN } = renderState;
    const sCap = safeCap(), safeUsedN = renderState.safeStacks.length;
    const pocketSummary = summarizePocketCounts(game.usedPocket);
    const pkN = pocketSummary.value;
    if (requestedBagSection) {
      bagZone = requestedBagSection === 'main' ? 'bag' : requestedBagSection;
      requestedBagSection = null;
    }
    const supplyWindow = prepareSupplyWindow();
    const markup = bagV2PageHTML({
      bagZone, bagFilter, bagSortKey,
      cap, baseCap, pearlStoredN, capacityText, total, safeUsedN, sCap, pkN, pkCountText:pocketSummary.display,
      petName: translateGameText(SDT.Base.carriedPet?.()?.name) || uiText('随行伙伴', 'Companion'), receiptHTML: bagNotice.html({ className:'bag-receipt', keepEmpty:true }),
      used, coins: game.coins, fragments: game.fragments || 0, bagCardN, safeCardN, supplyN,
      tiles: bagZoneTiles(renderState, supplyWindow), supplyWindow,
    });
    if (!patchBackpackPane(UI, SDT, markup, bagZone, refreshOnly)) {
      UI.showOverlay(uiText('[[icon:bag]] 背包', '[[icon:bag]] Backpack'), markup, 'bagpage');
      if (bagReturnPosition?.current() && bagReturnPosition.cards === game.ownedCards) {
        restoreBackpackPosition(UI.el.ovBody, bagReturnPosition.position);
      }
      bagReturnPosition = null;
    }
    // 分区 / 筛选 / 排序 / 点选详情：格子打开独立全文阅读与操作区，
    // inspectStack 契约与原有卡面特写返回路径不变。
    bagAct('bagZone', d => {
      if (!['bag', 'safe', 'pocket'].includes(d.zone)) return;
      bagZone = d.zone; bagFilter = 'all';
      showBackpack(true);
      /** @type {HTMLElement} */ (UI.el.ovBody?.querySelector(`.bag-rz[data-zone="${d.zone}"]`))?.focus();
    });
    bagAct('bagFilter', d => { bagFilter = d.f || 'all'; showBackpack(true); });
    bagAct('bagSortCycle', () => sortBagBy(bagSortKey === 'rarity' ? 'type' : 'rarity'));
    bagAct('bagTidy', () => sortBagBy('rarity'));
    bagAct('closeBag', closeBackpack);
    bagAct('inspectStack', d => openBagZoom(d.name, d.safe === '1', d.pocket === '1', null, readCardInstanceUid(d),
      d.pocketIndex === undefined ? null : Number(d.pocketIndex)));
    bindSupplyPager(supplyWindow);
    bagSlots.bindBagDrag();   // v0.21：拖拽排序 / 左栏分区钮拖放跨区 / 点格子开看卡操作台
    const sourceOwner = bagReturnOwner, sourceRun = bagRunCurrent, sourceCards = game.ownedCards;
    _setBagReturnHook(commit => {
      if (!backpackOpen || bagRunCurrent !== sourceRun || !sourceRun?.() || game.ownedCards !== sourceCards || game.battleActive) return false;
      // The public hook belongs to this backpack page; its private owner still
      // belongs to the reward/event page that closing the backpack must restore.
      return commit(() => {
        _setBagReturnHook(null);
        bagReturnOwner = sourceOwner;
        return showBackpack(true);
      });
    });
    projectBagOperation(game, UI);
    return true;
  }

  let backpackOpen = false;   // 背包弹窗开关（必须声明：showBackpack 打开路径会读取它）
  let bagReturnOwner = null, bagRunCurrent = null, bagClosePending = null;
  // 来源页返回钩子迁移到 bag-return-hook.js 中立模块（迭代评审 09-20）：事件页/物资格页
  // 也要登记恢复路径，而 scenes/flow 不能反向 import 本模块（会经 game.run 成环）


function setBagReturnHook(fn, options) { _setBagReturnHook(fn, options); }   // 中立模块再导出（boot 商店运行时注入用）
export { showBackpack, showBackpackSection, setBagReturnHook };
export { bindBagMixins, resumeBattleRewards } from './game.bag.settle.js';
