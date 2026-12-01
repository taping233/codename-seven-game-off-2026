import { RUN_KEY, SLOT_COUNT } from './game.storage.js';

// Each migration owns and releases its own slot leases before the next step.
/** @param {{migrateRun: () => unknown, migrateBase: (slots: number[]) => unknown, storage?: Pick<Storage, 'getItem'>, slotCount?: number}} options */
export async function migrateLegacySaves({ migrateRun, migrateBase, storage, slotCount = SLOT_COUNT }) {
  try {
    if (await migrateRun() !== true) return { ok: false, stage: 'run' };
  } catch { return { ok: false, stage: 'run' }; }
  try {
    const source = storage || globalThis.localStorage;
    const existing = [];
    for (let i = 1; i <= slotCount; i++) if (source.getItem(RUN_KEY(i))) existing.push(i);
    if (await migrateBase(existing) !== true) return { ok: false, stage: 'base' };
    return { ok: true };
  } catch { return { ok: false, stage: 'base' }; }
}
