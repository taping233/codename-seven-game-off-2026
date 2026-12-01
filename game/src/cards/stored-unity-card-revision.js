import { migrateUnityRevisionCard } from './builtin-card-execution.js';

// Parsed slot data is private to the versioned reader. Walk once before its cache
// and public clone, including warehouse containers and resumed battle snapshots.
export function migrateStoredUnityCards(node) {
  if (!node || typeof node !== 'object') return node;
  const migrated = migrateUnityRevisionCard(node);
  if (Array.isArray(migrated)) {
    for (let index = 0; index < migrated.length; index++) migrated[index] = migrateStoredUnityCards(migrated[index]);
  } else {
    for (const key of Object.keys(migrated)) migrated[key] = migrateStoredUnityCards(migrated[key]);
  }
  return migrated;
}
