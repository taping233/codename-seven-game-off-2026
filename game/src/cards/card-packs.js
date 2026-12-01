export const CARD_PACK_IDS = Object.freeze({
  normal: 'pack-normal',
  thick: 'pack-thick',
  career: 'pack-career',
  legendary: 'pack-legendary',
});

const PACK_COUNTS = {
  [CARD_PACK_IDS.normal]: 3,
  [CARD_PACK_IDS.thick]: 5,
  [CARD_PACK_IDS.career]: 3,
  [CARD_PACK_IDS.legendary]: 5,
};

export const cardPackCount = id => Object.hasOwn(PACK_COUNTS, id) ? PACK_COUNTS[id] : 0;

/** @template T @param {Array<[T, number]>} entries @param {() => number} random */
function weightedPick(entries, random) {
  if (!entries.length) return null;
  let roll = random() * entries.reduce((total, [, weight]) => total + weight, 0);
  for (const [value, weight] of entries) {
    if (roll < weight) return value;
    roll -= weight;
  }
  return entries.at(-1)[0];
}

export function rollResourcePack(weights, mode, random) {
  const boost = mode === 'elite' ? 1.2 : 1;
  const total = Object.entries(weights).reduce((sum, [rarity, weight]) =>
    sum + weight * (rarity === '古朴' ? 1 : boost), 0);
  const epic = (weights['史诗'] ?? 0) * boost;
  const legendary = (weights['传说'] ?? 0) * boost;
  const tiers = /** @type {Array<[string, number]>} */ ([
    [CARD_PACK_IDS.normal, total - 2 * epic - legendary],
    [CARD_PACK_IDS.thick, epic],
    [CARD_PACK_IDS.career, epic],
    [CARD_PACK_IDS.legendary, legendary],
  ]);
  return weightedPick(tiers.filter(([, weight]) => weight > 0), random);
}

export function drawCardPack(id, catalog, random) {
  const count = cardPackCount(id);
  if (!count) return [];
  const all = catalog.all();
  const results = [];
  const available = pool => pool.filter(card => !results.some(pick => pick.id === card.id || pick.name === card.name));
  const uniform = pool => pool[Math.floor(random() * pool.length)];
  if (id === CARD_PACK_IDS.career) {
    const groups = new Map();
    for (const card of all) {
      if (card.rarity !== '职业' || !card.cls) continue;
      const group = groups.get(card.cls) || new Map();
      if (!group.has(card.name)) group.set(card.name, card);
      groups.set(card.cls, group);
    }
    const group = uniform([...groups.values()].filter(cards => cards.size >= count));
    if (!group) return [];
    const pool = [...group.values()];
    while (results.length < count) results.push(uniform(available(pool)));
    return results;
  }

  const pool = all.filter(card => catalog.isRandomObtainable(card) && ['武术', '法术', '装备'].includes(card.type));
  const weights = { ...catalog.DROP_WEIGHTS };
  if (id === CARD_PACK_IDS.legendary) {
    weights['古朴'] -= weights['稀有'] + weights['史诗'];
    weights['稀有'] *= 2;
    weights['史诗'] *= 2;
  }
  const pick = (eligible) => {
    const tiers = Object.entries(weights).flatMap(([rarity, weight]) => {
      const cards = eligible.filter(card => card.rarity === rarity);
      return cards.length && weight > 0 ? [/** @type {[typeof cards, number]} */ ([cards, weight])] : [];
    });
    const tier = weightedPick(tiers, random);
    return tier && weightedPick(tier.map(card => [card, card.type === '装备' ? catalog.DROP_EQUIP_DISCOUNT ?? 0.8 : 1]), random);
  };
  if (id === CARD_PACK_IDS.thick || id === CARD_PACK_IDS.legendary) {
    const guaranteed = pick(pool.filter(card => id === CARD_PACK_IDS.thick ? card.type === '装备' : card.rarity === '传说'));
    if (!guaranteed) return [];
    results.push(guaranteed);
  }
  while (results.length < count) {
    const next = pick(available(pool));
    if (!next) return [];
    results.push(next);
  }
  return results;
}
