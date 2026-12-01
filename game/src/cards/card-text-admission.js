import { sameCardSnapshot } from './card-snapshot.js';
import { validateCardRules } from './card-rules.schema.js';
import { BUILTIN_EXECUTION_REVISIONS, migrateBuiltinExecutionCard } from './builtin-card-execution.js';
import { BUILTIN_CARD_FIELD_DEFAULTS } from './builtin-card-field-defaults.js';
import { LEGACY_SOURCE_EQUIPMENT_RULES } from './builtin-legacy-equipment-rules.js';

// Transitional permission is attached to the exact checked object, never an ID.
const knownLegacy = new WeakMap();
const face = card => Object.fromEntries(Object.entries(card).filter(([key]) => key !== 'rules' && key !== '_presentation'));
const fingerprint = card => JSON.stringify(card);
export const isKnownLegacyCard = card => !!card && typeof card === 'object'
  && knownLegacy.get(card) === fingerprint(card);

/** Compile only complete, unambiguous sentences. No partial-match fallback. */
export function compileLegacyCard(card) {
  if (!card || typeof card !== 'object' || card.rules !== undefined) return card;
  if (!['武术', '法术', '能力卡'].includes(card.type) || Number(card.infuse || 0) !== 0) return card;
  // The generated starter is a separate immutable source, not a library clone.
  if (card.dmg === 0 && card.dmgType === 'attack' && card.desc === '攻（+0）：造成等同于攻击力的伤害。') {
    return { ...card, rules: { version: 1, battle: { target: { side: 'enemy', area: false } },
      triggers: { onPlay: [{ op: 'damage', amountField: 'dmg', target: 'chosenEnemy' }] } } };
  }
  const template = legacyTemplate(card);
  if (!template) return card;
  const rules = { version: 1, battle: { target: { ...template.rules.battle.target } },
    triggers: Object.fromEntries(Object.entries(template.rules.triggers).map(([point, operations]) =>
      [point, operations.map(operation => ({ ...operation }))])) };
  const migrated = { ...card, ...(template.damageType ? { dmgType: template.damageType } : {}), rules };
  return validateCardRules(migrated).ok ? migrated : card;
}

// Only parser-owned data is retained. Returned cards and nested rules stay fresh.
const legacyTemplates = new WeakMap();
function legacyTemplate(card) {
  // Preserve coercion behaviour for custom objects whose string value may change.
  if (typeof card.desc !== 'string') return parseLegacyTemplate(card);
  const saved = legacyTemplates.get(card);
  if (saved && saved.desc === card.desc && saved.dmgType === card.dmgType) return saved.template;
  const template = parseLegacyTemplate(card);
  legacyTemplates.set(card, { desc: card.desc, dmgType: card.dmgType, template });
  return template;
}
function parseLegacyTemplate(card) {
  const clauses = String(card.desc || '').split(/[。；;\n]/).map(text => text.trim()).filter(Boolean);
  if (!clauses.length) return null;
  const triggers = { onPlay: [] };
  let damageType;
  for (const clause of clauses) {
    let text = clause, point = 'onPlay', match;
    if ((match = /^(每回合开始时|抽到该牌时|消耗该牌时)[：:，,]?\s*(.+)$/.exec(text))) {
      point = { 每回合开始时: 'onTurnStart', 抽到该牌时: 'onDraw', 消耗该牌时: 'onConsume' }[match[1]];
      text = match[2];
    }
    let operation;
    if ((match = /^(?:你)?回复\s*([1-9]\d*)\s*点生命$/.exec(text))) operation = { op: 'heal', amount: Number(match[1]) };
    else if ((match = /^(?:你)?获得\s*([1-9]\d*)\s*点护甲$/.exec(text))) operation = { op: 'armor', amount: Number(match[1]) };
    else if ((match = /^抽\s*([1-9]\d*)\s*张牌$/.exec(text))) operation = { op: 'draw', amount: Number(match[1]) };
    else if ((match = /^(?:你)?获得\s*([1-9]\d*)\s*点能量$/.exec(text))) operation = { op: 'energy', n: Number(match[1]) };
    else if (point === 'onPlay' && (match = /^造成\s*([1-9]\d*)\s*点(攻击|法术|固定|真实)伤害$/.exec(text))) {
      const nextType = { 攻击: 'attack', 法术: 'spell', 固定: 'fixed', 真实: 'true' }[match[2]];
      if (damageType && damageType !== nextType) return null;
      damageType = nextType;
      if (card.dmgType !== undefined && card.dmgType !== damageType) return null;
      operation = { op: 'damage', amount: Number(match[1]), target: 'chosenEnemy' };
    } else return null;
    (triggers[point] ??= []).push(operation);
  }
  if (damageType && Object.values(triggers).flat().some(operation => operation.op !== 'damage')) return null;
  return { damageType, rules: { version: 1,
    battle: { target: { side: damageType ? 'enemy' : 'self', area: false } }, triggers } };
}

/** Full source fingerprints bridge known snapshots while complex rules migrate. */
export function createLegacyCardNormalizer(catalogs) {
  const sources = new Map();
  for (const catalog of catalogs) for (const card of catalog) {
    if (!card || typeof card !== 'object' || typeof card.id !== 'string') continue;
    const entries = sources.get(card.id) || [];
    entries.push(card); sources.set(card.id, entries);
  }
  return card => {
    if (!card || typeof card !== 'object' || card.rules !== undefined) return card;
    const exact = (sources.get(card.id) || []).find(source => sameCardSnapshot(face(card), face(source)));
    if (exact?.rules !== undefined) return migrateBuiltinExecutionCard({ ...card, rules: structuredClone(exact.rules) });
    if (exact && card.type === '装备' && Object.hasOwn(LEGACY_SOURCE_EQUIPMENT_RULES, card.id)) {
      const migrated = { ...card, ...BUILTIN_CARD_FIELD_DEFAULTS[card.id],
        rules: structuredClone(LEGACY_SOURCE_EQUIPMENT_RULES[card.id]) };
      if (validateCardRules(migrated).ok) return migrated;
    }
    const revision = exact && Object.hasOwn(BUILTIN_EXECUTION_REVISIONS, card.id) && BUILTIN_EXECUTION_REVISIONS[card.id];
    if (revision) {
      const migrated = { ...card, ...BUILTIN_CARD_FIELD_DEFAULTS[card.id], ...revision.fields,
        rules: structuredClone(revision.rules) };
      if (validateCardRules(migrated).ok) return migrated;
    }
    const compiled = compileLegacyCard(card);
    if (compiled !== card) return compiled;
    if (exact) knownLegacy.set(card, fingerprint(card));
    return card;
  };
}
