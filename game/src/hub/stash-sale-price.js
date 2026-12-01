// 资源卡保留既有仓库售价。
const RESOURCE_PRICES = new Map([['古朴', 2], ['稀有', 3], ['史诗', 4], ['传说', 5]]);

/** @param {{sellPrice:(card:any)=>number}} cards @param {{type?:string, rarity?:string}} card */
export function stashSalePrice(cards, card) {
  const resourcePrice = card.type === '资源' ? RESOURCE_PRICES.get(card.rarity) : undefined;
  return resourcePrice ?? Math.max(0, Number(cards.sellPrice(card)) || 0);
}
