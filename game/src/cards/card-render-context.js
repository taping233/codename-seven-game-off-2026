// @ts-check
/* A lookup snapshot for one card-render dataset. */
import { rarityOf } from './card-rarity.js';

/** @typedef {import('./card-rarity.js').CardRarityInput} CardRarityInput */
/** @typedef {readonly (CardRarityInput | null | undefined)[] | null | undefined} CardCatalog */

/** @param {CardCatalog | (() => CardCatalog)} catalog
 * @returns {Readonly<{ rarityOf: (card: CardRarityInput) => import('./card-rarity.js').CardRarity | undefined }>}
 */
export function createCardRenderContext(catalog) {
  /** @param {CardCatalog} rows */
  function indexCatalog(rows) {
    /** @type {Map<string | undefined, CardRarityInput>} */
    const index = new Map();
    for (const card of rows || []) {
      if (!card) continue;
      const id = card.id;
      if (!index.has(id)) index.set(id, card);
    }
    return index;
  }

  // Array callers retain eager snapshots; providers load only when a source is needed.
  let firstById = typeof catalog === 'function' ? null : indexCatalog(catalog);
  /** @type {import('./card-rarity.js').CardLookup} */
  const findById = id => {
    if (!firstById) {
      const rows = typeof catalog === 'function' ? catalog() : catalog;
      firstById = indexCatalog(rows);
    }
    return firstById.get(id);
  };
  return Object.freeze({ rarityOf: (card) => rarityOf(card, findById) });
}
