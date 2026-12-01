import { esc } from '../core/shared.js';
import { uiDisclosure } from './ui-disclosure.js';
import { linkedBackHTML } from './home-linked-interactions.js';
import { cardInstanceUidKey } from './card-instance-dom-identity.js';

const mysteryCardArt = new URL('../../assets/cards/shop-mystery-back-1025.webp', import.meta.url).href;
const mysteryCardHTML = () => `<div class="shop-card-mystery"><img src="${mysteryCardArt}" alt="神秘卡牌问号卡背" decoding="async" draggable="false"></div>`;

// Drawing capabilities only; each call receives its current render model.
export function createShopView(Art) {
  const coinIconHTML = () => `<span class="shop-coin-icon" aria-hidden="true">${Art.coin()}</span>`;
  const moneyHTML = amount => `${coinIconHTML()}<span class="shop-money-value">${amount}</span><span class="shop-money-unit">币</span>`;
  const emptySlotHTML = label => `<div class="shop-slot"><div class="shop-empty">${label || '无货'}</div></div>`;
  const slotArtHTML = slot => slot.mystery && !slot.sold
    ? mysteryCardHTML()
    : slot.card ? Art.card(slot.card, undefined, { hideValue: true }) : '<div class="shop-empty">已售出</div>';
  function slotHTML(model) {
    const {slot,index,exhausted,hasMoney,state,label,title,image,status} = model;
    return `<div class="shop-slot${slot.commissionFree && !exhausted ? ' commission-free' : ''}${exhausted ? ' sold' : ' buy'}${model.selected ? ' selected' : ''}${!exhausted && !hasMoney ? ' unaffordable' : ''}" data-availability="${state}">
      <button type="button" class="shop-preview" data-act="shopInspect" data-i="${index}" aria-pressed="${model.selected}" aria-label="${esc(model.previewLabel)}">
        <span class="shop-item-art">${image}</span><span class="shop-offer"><span class="shop-offer-copy"><span class="shop-item-title">${esc(title)}</span><span class="shop-stock-state">${label}</span>${status ? `<small class="shop-owned">${status}</small>` : ''}</span><strong class="shop-v14-price">${slot.free ? '免费' : moneyHTML(slot.price)}</strong></span>
      </button>
</div>`;
  }
  function detailHTML(model) {
    const {slot,exhausted,hasMoney,fits,moneyStatus,capacityStatus,status,unavailable,buyAct,rules,hasLongRules} = model;
    return `<button type="button" class="shop-detail-dismiss" data-act="shopCloseInspect" data-cancel="default" aria-label="返回商品货架"></button>
      <section class="shop-order-sheet" aria-label="商品订单"><button type="button" class="shop-detail-close" data-act="shopCloseInspect" data-cancel="default" aria-label="收起商品详情">×</button><header class="shop-order-heading"><span>查看订单</span><h3>${esc(slot.mystery && !slot.sold ? '神秘货箱' : slot.card?.name || slot.label || '商品')}</h3><p>${exhausted ? '交易已完成' : '核对商品与费用后确认'}</p></header><div class="shop-detail-scroll"><div class="shop-detail-art">${slot.mystery && !slot.sold ? mysteryCardHTML() : slot.card ? Art.card(slot.card, undefined, { hideValue: true }) : ''}</div>
      ${hasLongRules && (!slot.mystery || slot.sold) ? `<details class="shop-detail-rules"><summary>完整规则</summary><p>${rules}</p></details>` : ''}</div>
      <div class="shop-detail-actions"><div class="shop-order-total"><span>${exhausted ? '成交金额' : '订单金额'}</span><strong>${slot.free ? '免费' : `${slot.price} 币`}</strong><small>${exhausted ? '商品已从本站货架移出' : slot.mystery ? '购买后揭晓随机卡牌 ×1' : '当前商品 ×1'}</small></div>
      ${status ? `<div class="shop-detail-facts">${exhausted ? `<strong class="tone-complete">${esc(status)}</strong>`
        : unavailable ? `${moneyStatus ? `<strong class="tone-limited">${esc(moneyStatus)}</strong>` : ''}${capacityStatus ? `<strong class="tone-limited">${esc(capacityStatus)}</strong>` : ''}`
          : ''}</div>` : ''}
      ${exhausted ? '<button type="button" class="shop-detail-done ui-control" data-act="shopCloseInspect">继续浏览</button>' : `<button type="button" class="shop-detail-buy ui-control${unavailable ? ' short' : ''}" data-act="${buyAct}" data-i="${model.index}"${unavailable ? ` disabled aria-disabled="true" title="${esc(status)}"` : ''}>${slot.free && !unavailable ? '免费领取' : `<span>${unavailable ? !hasMoney ? '金币不足' : '背包装不下' : '购买'}</span><span class="shop-buy-price"> · ${coinIconHTML()}${slot.price} 币</span>`}</button>`}
      ${!exhausted && !fits ? '<button type="button" class="shop-detail-bag ui-control-compact" data-act="shopOpenBag">整理背包</button>' : ''}</div></section>`;
  }
  const marketHTML = model => `
      <div class="pg shop-pg shop-market shop-v14 shop-replica node-pg sc-shop ui-scale-system" data-asset-key="scene-shop-bg">
        <header class="pg-head">
          <div class="shop-heading"><span class="shop-counter-kicker">随行补给</span><h2>展开柜台</h2></div>
          <div class="shop-resources" aria-label="远征资源"><span class="shop-resource coin">${coinIconHTML()}<small>可用金币</small><b id="resCoins">${model.coins}</b><em>币</em></span><span class="shop-resource"><small>容量</small><b id="resCap">${model.usedSlots}/${model.bagCap}</b><em>格</em></span></div>
        </header>
        <div class="shop-layout">
        <div class="shop-board" aria-label="商店商品"><header class="shop-shelf-heading"><h3>在售物资</h3><span>点选商品 · 查看订单</span></header>
          <div class="shop-board-grid">
            ${model.slots}
          </div>
        </div>
        <aside class="shop-merchant" aria-label="神秘人服务">
          <div class="shop-supply-sheet" aria-hidden="true"><span>拆开补给，继续旅途。</span></div>
          <button type="button" class="shop-merchant-caption" data-act="shopTalk" aria-label="与神秘人交谈"><span>神秘人</span><span class="shop-merchant-line" aria-live="polite">“${model.merchantLine}”</span></button>
          <div class="shop-services">
            <button class="shop-sellpost" data-act="openSell" title="打开收购台，挑卡卖掉">
              ${coinIconHTML()}<span class="sellpost-copy"><span class="sellpost-name">出售卡牌</span><span class="sellpost-hint">${model.sellableCount ? `${model.sellableCount} 张可出售` : '暂无可出售卡牌'}</span></span>
              <span class="sellpost-enter">→</span>
            </button>
            <button class="shop-bag-btn" data-act="shopOpenBag" title="打开背包整理卡牌">[[icon:bag]] 整理背包</button>
          </div>
        </aside>
        <aside class="shop-detail" role="dialog" aria-label="当前商品详情"${model.detailHidden ? ' hidden' : ''}>${model.detailHTML()}</aside>
        </div>
        <footer class="shop-market-footer">${model.noticeHTML()}${linkedBackHTML('closeShop', '返回地图', 'shop-back', 'button', { text:'返回地图', cancel:'default' })}</footer>
      </div>`;
  const sellRowHTML = model => `
      <div class="bag-card sell-item" data-view-key="${esc(cardInstanceUidKey(model.uid))}"${typeof model.uid === 'number' ? '' : ` id="shop-sell-${esc(model.uid)}"`}>
        ${Art.card(model.card, 'sm')}
        <span class="sell-item-source">${model.source} · 出售 ×1</span>
        <div class="sell-item-offer"><span>卖出可得</span><b>${coinIconHTML()}+${model.price} 币</b></div>
        <button class="mini-btn ok" data-act="sellCard" data-uid="${esc(model.uid)}"${typeof model.uid === 'number' ? ' data-uid-kind="number"' : ''}>确认卖出</button>
      </div>`;
  function sellPageHTML(model) {
    const grid = model.total
      ? `<div class="shop-sell">${model.rows}</div>`
      : `<p class="shop-sell-empty">背包里没有可以卖的卡牌（持有 ${model.ownedAll} 张）——只有带「可出售」备注的卡（货币卡等）商店才收。</p>`;
    return `
      <div class="pg shop-pg shop-exchange node-pg sc-shop" data-asset-key="scene-shop-bg">
        <header class="pg-head">
          <div class="shop-heading"><h2>[[icon:sell-cards]] 收购台</h2></div>
          <button class="shop-bag-btn" data-act="shopOpenBag" title="打开背包整理卡牌">[[icon:bag]] 背包</button>
          <div class="shop-resources"><span class="shop-resource coin">${coinIconHTML()}<small>可用金币</small><b>${model.coins}</b><em>币</em></span><span class="shop-resource"><small>可出售</small><b>${model.total}</b><em>张</em></span></div>
        </header>
        <div class="shop-board sell-board">
          <div class="sell-desk">
            <aside class="sell-ledger">

              <h3>商队收购单</h3>
              <div class="sell-ledger-total"><small>合计</small><b>${coinIconHTML()}${model.totalValue}</b><span>币</span></div>
              <dl><div><dt>持有卡牌</dt><dd>${model.ownedAll} 张</dd></div><div><dt>符合条件</dt><dd>${model.total} 张</dd></div><div><dt>当前金币</dt><dd>${model.coins} 币</dd></div></dl>
              ${uiDisclosure({className:'sell-ledger-rule',label:'收购规则',content:'<p>仅收购带“可出售”备注的货币与宝石类卡牌。点击“确认卖出”后立即成交，价格等于卡面币值。</p>'})}
            </aside>
            <section class="sell-catalog" aria-label="可出售卡牌">
              <div class="sell-catalog-head"><h3>待估物清单</h3><b>${model.total} 件</b></div>
              ${grid}
            </section>
          </div>
        </div>
        <footer class="shop-market-footer">${model.noticeHTML()}${linkedBackHTML('backShop', '返回商店', 'shop-back', 'button', { text:'返回商店', cancel:'default' })}</footer>
      </div>`;
  }
  return { emptySlotHTML, slotArtHTML, slotHTML, detailHTML, marketHTML, sellRowHTML, sellPageHTML };
}
