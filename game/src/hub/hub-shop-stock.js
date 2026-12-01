import { hashSeed, nextRandom } from '../core/random-core.js';

export const MATERIAL_CARD_IDS = { wood: 'tt-wood', rations: 'tt-rations' };

/** @returns {{id?:string, price:number, material?:'wood'|'rations', name?:string}[]} */
export function hubShopStock(base, cards) {
  let state = hashSeed(`hub-shop:${base.slot}:${base.data.shopRunId || 'initial'}`);
  const random = () => {
    const draw = nextRandom(state);
    state = draw.state;
    return draw.value;
  };
  const catalog = new Map(cards.all().map(card => [card.id, card]));
  const materials = /** @type {('wood'|'rations')[]} */ (Object.keys(MATERIAL_CARD_IDS))
    .filter(kind => catalog.has(MATERIAL_CARD_IDS[kind]));
  const goods = [];
  const material = materials[Math.floor(random() * materials.length)];
  if (material) {
    const card = catalog.get(MATERIAL_CARD_IDS[material]);
    goods.push({ material, name: card.name, price: cards.sellPrice(card) });
  }

  const taken = new Set(Object.values(MATERIAL_CARD_IDS));
  const weights = Object.entries(cards.SHOP_WEIGHTS);
  for (let index = 0; index < 4; index++) {
    const candidates = weights.flatMap(([rarity, weight]) => {
      const card = cards.pickOfRarity(rarity, taken, undefined, random);
      return card ? [{ card, weight: Number(weight) }] : [];
    });
    if (!candidates.length) break;
    let roll = random() * candidates.reduce((total, candidate) => total + candidate.weight, 0);
    const selected = candidates.find(candidate => (roll -= candidate.weight) < 0) ?? candidates.at(-1);
    taken.add(selected.card.id);
    goods.push({ id: selected.card.id, price: cards.sellPrice(selected.card) });
  }
  return goods;
}
