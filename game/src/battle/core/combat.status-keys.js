// Stable persisted core fields. Combat runtimes own mutable copies of each list.
export const CORE_CURSE_KEYS = Object.freeze([
  'bleed', 'poison', 'freeze', 'silence', 'abreak', 'healban', 'atkDown',
]);

export const CORE_BLESSING_KEYS = Object.freeze([
  'atkUp', 'spellUp', 'stealth', 'immune', 'reduce', 'dodge',
  'swordForm', 'natureForm', 'cosmosForm',
]);
