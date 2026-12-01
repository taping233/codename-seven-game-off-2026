// Shared reviewed declarations for M7 and exact historical source migration.
// Callers must establish the full source fingerprint before migrating a card.
export const LEGACY_SOURCE_EQUIPMENT_RULES = Object.freeze({
  'tt7-arcanescroll': { version: 1, equip: { onEquip: [] },
    triggers: { onConsume: [{ op: 'draw', amountField: 'draw' }] } },
  'tt7-talisman': { version: 1, equip: { battleStart: [{ op: 'draw', amountField: 'draw' }] } },
});
