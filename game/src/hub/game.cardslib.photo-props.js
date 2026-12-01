/* 照相馆照片陈列道具（拆分自 game.cardslib.js，行为原样保留）：
   缩略图档位、人物缩略图焦点、馆内藏品编号。均为纯函数/常量。 */

// 左侧照片墙请求缩略图，减轻滚动时的解码开销。右侧选片和大图沿用原图。
export const LIB_ART = { low: true };

// 人物构图独立配置；完整展示避免方形小图截掉头顶、手部和武器。
const PHOTO_FOCUS = Object.freeze({
  'tt8-hero-mage': '50% 0%',
  'tt8-hero-summoner': '50% 0%',
});

export function photoFocus(card) {
  return Object.hasOwn(PHOTO_FOCUS, card.id) ? PHOTO_FOCUS[card.id] : '';
}

// 馆内藏品编号：按卡牌稳定 id 哈希成两位数，同一张卡每次进馆都是同一个号（批次四）
export function photoNo(id) {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return 10 + h % 90;
}
