import { translateGameText, uiText } from './game-language.js';
import { displayCardName } from '../cards/card-language.js';
import { esc } from '../core/shared.js';
import { uiDisclosure } from './ui-disclosure.js';
import { linkedBackHTML } from './home-linked-interactions.js';
import { cardInstanceUidKey } from './card-instance-dom-identity.js';

const mysteryCardArt = new URL('../../assets/cards/shop-mystery-back-1025.webp', import.meta.url).href;
const mysteryCardHTML = () => `<div class="shop-card-mystery"><img src="${mysteryCardArt}" alt="${uiText('神秘卡牌问号卡背', 'Mystery card back with a question mark')}" decoding="async" draggable="false"></div>`;

const coinUnit = amount => uiText('币', Math.abs(amount) === 1 ? 'coin' : 'coins');
export const shopCoinText = amount => `${amount} ${coinUnit(amount)}`;
export const shopSellHint = count => count
  ? uiText(`${count} 张可出售`, `Eligible cards: ${count}`)
  : uiText('暂无可出售卡牌', 'No eligible cards to sell');
export function shopItemTitle(slot) {
  if (slot.mystery && !slot.sold) return uiText('神秘货箱', 'Mystery Crate');
  if (slot.card?.name) return displayCardName(slot.card);
  return translateGameText(slot.label) || uiText('商品', 'Item');
}

// Drawing capabilities only; each call receives its current render model.
export function createShopView(Art) {
  const coinIconHTML = () => `<span class="shop-coin-icon" aria-hidden="true">${Art.coin()}</span>`;
  const moneyHTML = amount => `${coinIconHTML()}<span class="shop-money-value">${amount}</span><span class="shop-money-unit">${coinUnit(amount)}</span>`;
  const emptySlotHTML = label => `<div class="shop-slot"><div class="shop-empty">${esc(label === '卡牌库无货' ? uiText('卡牌库无货', 'No Cards in Stock') : translateGameText(label) || uiText('无货', 'Out of Stock'))}</div></div>`;
  const slotArtHTML = slot => slot.mystery && !slot.sold
    ? mysteryCardHTML()
    : slot.card ? Art.card(slot.card, undefined, { hideValue: true }) : `<div class="shop-empty">${uiText('已售出', 'Sold')}</div>`;
  function slotHTML(model) {
    const {slot,index,exhausted,hasMoney,state,label,title,image,status} = model;
    return `<div class="shop-slot${slot.commissionFree && !exhausted ? ' commission-free' : ''}${exhausted ? ' sold' : ' buy'}${model.selected ? ' selected' : ''}${!exhausted && !hasMoney ? ' unaffordable' : ''}" data-availability="${state}">
      <button type="button" class="shop-preview" data-act="shopInspect" data-i="${index}" aria-pressed="${model.selected}" aria-label="${esc(model.previewLabel)}">
        <span class="shop-item-art">${image}</span><span class="shop-offer"><span class="shop-offer-copy"><span class="shop-item-title">${esc(title)}</span><span class="shop-stock-state">${label}</span>${status ? `<small class="shop-owned">${status}</small>` : ''}</span><strong class="shop-v14-price">${slot.free ? uiText('免费', 'Free') : moneyHTML(slot.price)}</strong></span>
      </button>
</div>`;
  }
  function detailHTML(model) {
    const {slot,exhausted,hasMoney,fits,moneyStatus,capacityStatus,status,unavailable,buyAct,rules,hasLongRules} = model;
    return `<button type="button" class="shop-detail-dismiss" data-act="shopCloseInspect" data-cancel="default" aria-label="${uiText('返回商品货架', 'Back to Shelves')}"></button>
      <section class="shop-order-sheet" aria-label="${uiText('商品订单', 'Order')}"><button type="button" class="shop-detail-close" data-act="shopCloseInspect" data-cancel="default" aria-label="${uiText('收起商品详情', 'Close Item Details')}">×</button><header class="shop-order-heading"><span>${uiText('查看订单', 'Order Details')}</span><h3>${esc(shopItemTitle(slot))}</h3><p>${exhausted ? uiText('交易已完成', 'Purchase complete') : uiText('核对商品与费用后确认', 'Review the item and price before confirming')}</p></header><div class="shop-detail-scroll"><div class="shop-detail-art">${slot.mystery && !slot.sold ? mysteryCardHTML() : slot.card ? Art.card(slot.card, undefined, { hideValue: true }) : ''}</div>
      ${hasLongRules && (!slot.mystery || slot.sold) ? `<details class="shop-detail-rules"><summary>${uiText('完整规则', 'Full Rules')}</summary><p>${rules}</p></details>` : ''}</div>
      <div class="shop-detail-actions"><div class="shop-order-total"><span>${exhausted ? uiText('成交金额', 'Amount Paid') : uiText('订单金额', 'Order Total')}</span><strong>${slot.free ? uiText('免费', 'Free') : shopCoinText(slot.price)}</strong><small>${exhausted ? uiText('商品已从本站货架移出', 'Item removed from this shop') : slot.mystery ? uiText('购买后揭晓随机卡牌 ×1', 'Reveals 1 random card after purchase') : uiText('当前商品 ×1', 'Quantity: 1')}</small></div>
      ${status ? `<div class="shop-detail-facts">${exhausted ? `<strong class="tone-complete">${esc(status)}</strong>`
        : unavailable ? `${moneyStatus ? `<strong class="tone-limited">${esc(moneyStatus)}</strong>` : ''}${capacityStatus ? `<strong class="tone-limited">${esc(capacityStatus)}</strong>` : ''}`
          : ''}</div>` : ''}
      ${exhausted ? `<button type="button" class="shop-detail-done ui-control" data-act="shopCloseInspect">${uiText('继续浏览', 'Keep Browsing')}</button>` : `<button type="button" class="shop-detail-buy ui-control${unavailable ? ' short' : ''}" data-act="${buyAct}" data-i="${model.index}"${unavailable ? ` disabled aria-disabled="true" title="${esc(status)}"` : ''}>${slot.free && !unavailable ? uiText('免费领取', 'Claim Free') : `<span>${unavailable ? !hasMoney ? uiText('金币不足', 'Insufficient Coins') : uiText('背包装不下', 'Backpack Full') : uiText('购买', 'Buy')}</span><span class="shop-buy-price"> · ${coinIconHTML()}${shopCoinText(slot.price)}</span>`}</button>`}
      ${!exhausted && !fits ? `<button type="button" class="shop-detail-bag ui-control-compact" data-act="shopOpenBag">${uiText('整理背包', 'Manage Backpack')}</button>` : ''}</div></section>`;
  }
  const marketHTML = model => `
      <div class="pg shop-pg shop-market shop-v14 shop-replica node-pg sc-shop ui-scale-system" data-asset-key="scene-shop-bg">
        <header class="pg-head">
          <div class="shop-heading"><span class="shop-counter-kicker">${uiText('随行补给', 'Expedition Supplies')}</span><h2>${uiText('展开柜台', 'Open Counter')}</h2></div>
          <div class="shop-resources" aria-label="${uiText('远征资源', 'Expedition Resources')}"><span class="shop-resource coin">${coinIconHTML()}<small>${uiText('可用金币', 'Available Coins')}</small><b id="resCoins">${model.coins}</b><em>${uiText('币', 'coins')}</em></span><span class="shop-resource"><small>${uiText('容量', 'Capacity')}</small><b id="resCap">${model.usedSlots}/${model.bagCap}</b><em>${uiText('格', 'slots')}</em></span></div>
        </header>
        <div class="shop-layout">
        <div class="shop-board" aria-label="${uiText('商店商品', 'Shop Items')}"><header class="shop-shelf-heading"><h3>${uiText('在售物资', 'For Sale')}</h3><span>${uiText('点选商品 · 查看订单', 'Select an item to review the order')}</span></header>
          <div class="shop-board-grid">
            ${model.slots}
          </div>
        </div>
        <aside class="shop-merchant" aria-label="${uiText('神秘人服务', 'Merchant Services')}">
          <div class="shop-supply-sheet" aria-hidden="true"><span>${uiText('拆开补给，继续旅途。', 'Stock up and carry on.')}</span></div>
          <button type="button" class="shop-merchant-caption" data-act="shopTalk" aria-label="${uiText('与神秘人交谈', 'Talk to the Merchant')}"><span>${uiText('神秘人', 'Merchant')}</span><span class="shop-merchant-line" aria-live="polite">“${model.merchantLine}”</span></button>
          <div class="shop-services">
            <button class="shop-sellpost" data-act="openSell" title="${uiText('打开收购台，挑卡卖掉', 'Open the counter to sell cards')}">
              ${coinIconHTML()}<span class="sellpost-copy"><span class="sellpost-name">${uiText('出售卡牌', 'Sell Cards')}</span><span class="sellpost-hint">${shopSellHint(model.sellableCount)}</span></span>
              <span class="sellpost-enter">→</span>
            </button>
            <button class="shop-bag-btn" data-act="shopOpenBag" title="${uiText('打开背包整理卡牌', 'Open the backpack to organize cards')}">${uiText('[[icon:bag]] 整理背包', '[[icon:bag]] Manage Backpack')}</button>
          </div>
        </aside>
        <aside class="shop-detail" role="dialog" aria-label="${uiText('当前商品详情', 'Item Details')}"${model.detailHidden ? ' hidden' : ''}>${model.detailHTML()}</aside>
        </div>
        <footer class="shop-market-footer">${model.noticeHTML()}${linkedBackHTML('closeShop', uiText('返回地图', 'Back to Map'), 'shop-back', 'button', { text:uiText('返回地图', 'Back to Map'), cancel:'default' })}</footer>
      </div>`;
  const sellRowHTML = model => `
      <div class="bag-card sell-item" data-view-key="${esc(cardInstanceUidKey(model.uid))}"${typeof model.uid === 'number' ? '' : ` id="shop-sell-${esc(model.uid)}"`}>
        ${Art.card(model.card, 'sm')}
        <span class="sell-item-source">${model.source} · ${uiText('出售 ×1', 'Sell ×1')}</span>
        <div class="sell-item-offer"><span>${uiText('卖出可得', 'Sale Proceeds')}</span><b>${coinIconHTML()}+${shopCoinText(model.price)}</b></div>
        <button class="mini-btn ok" data-act="sellCard" data-uid="${esc(model.uid)}"${typeof model.uid === 'number' ? ' data-uid-kind="number"' : ''}>${uiText('确认卖出', 'Confirm Sale')}</button>
      </div>`;
  function sellPageHTML(model) {
    const grid = model.total
      ? `<div class="shop-sell">${model.rows}</div>`
      : `<p class="shop-sell-empty">${uiText(`背包里没有可以卖的卡牌（持有 ${model.ownedAll} 张）——只有带「可出售」备注的卡（货币卡等）商店才收。`, `None of your ${model.ownedAll} cards can be sold. The merchant only buys cards marked Sellable, such as currency cards.`)}</p>`;
    return `
      <div class="pg shop-pg shop-exchange node-pg sc-shop" data-asset-key="scene-shop-bg">
        <header class="pg-head">
          <div class="shop-heading"><h2>${uiText('[[icon:sell-cards]] 收购台', '[[icon:sell-cards]] Buying Counter')}</h2></div>
          <button class="shop-bag-btn" data-act="shopOpenBag" title="${uiText('打开背包整理卡牌', 'Open the backpack to organize cards')}">${uiText('[[icon:bag]] 背包', '[[icon:bag]] Backpack')}</button>
          <div class="shop-resources"><span class="shop-resource coin">${coinIconHTML()}<small>${uiText('可用金币', 'Available Coins')}</small><b>${model.coins}</b><em>${uiText('币', 'coins')}</em></span><span class="shop-resource"><small>${uiText('可出售', 'For Sale')}</small><b>${model.total}</b><em>${uiText('张', 'cards')}</em></span></div>
        </header>
        <div class="shop-board sell-board">
          <div class="sell-desk">
            <aside class="sell-ledger">

              <h3>${uiText('商队收购单', 'Trade Ledger')}</h3>
              <div class="sell-ledger-total"><small>${uiText('合计', 'Total')}</small><b>${coinIconHTML()}${model.totalValue}</b><span>${uiText('币', 'coins')}</span></div>
              <dl><div><dt>${uiText('持有卡牌', 'Cards Held')}</dt><dd>${model.ownedAll} ${uiText('张', 'cards')}</dd></div><div><dt>${uiText('符合条件', 'Eligible Cards')}</dt><dd>${model.total} ${uiText('张', 'cards')}</dd></div><div><dt>${uiText('当前金币', 'Current Coins')}</dt><dd>${shopCoinText(model.coins)}</dd></div></dl>
              ${uiDisclosure({className:'sell-ledger-rule',label:uiText('收购规则', 'Selling Rules'),content:uiText('<p>仅收购带“可出售”备注的货币与宝石类卡牌。点击“确认卖出”后立即成交，价格等于卡面币值。</p>', '<p>The merchant buys currency and gemstone cards marked Sellable. Confirm Sale completes the sale immediately at the value shown on the card.</p>')})}
            </aside>
            <section class="sell-catalog" aria-label="${uiText('可出售卡牌', 'Sellable Cards')}">
              <div class="sell-catalog-head"><h3>${uiText('待估物清单', 'Items for Appraisal')}</h3><b>${model.total} ${uiText('件', 'items')}</b></div>
              ${grid}
            </section>
          </div>
        </div>
        <footer class="shop-market-footer">${model.noticeHTML()}${linkedBackHTML('backShop', uiText('返回商店', 'Back to Shop'), 'shop-back', 'button', { text:uiText('返回商店', 'Back to Shop'), cancel:'default' })}</footer>
      </div>`;
  }
  return { emptySlotHTML, slotArtHTML, slotHTML, detailHTML, marketHTML, sellRowHTML, sellPageHTML };
}
