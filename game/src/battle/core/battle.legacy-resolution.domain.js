import { isLegacyRotSeed, isLegacyEmergencySupply } from '../../cards/card-legacy-battle-policy.js';
import { createCardGenerationScope } from '../runtime/battle.card-generation.js';

/** Full-resolution fallbacks for old snapshots, after structured ownership checks.
 * The caller controls ordering and cancellation; commands use its live state ports.
 */
export function createLegacyResolution({ combat, log, esc,
  addTempCard, getAllCards, isRandomObtainable,
  readState, randomBattle, addDelayed, generationScope = createCardGenerationScope(), generateTempCard }) {
  const generate = generateTempCard || (select => generationScope.generate(select, tpl => {
    const uid = addTempCard(tpl);
    if (uid) generationScope.recordCreated();
    return uid;
  }));
  function resolveOpening(card, target, ownsOnPlay) {
    if (!ownsOnPlay && isLegacyRotSeed(card)) {
      const foe = target && !target.dead && target.hp > 0 ? target : null;
      if (foe) {
        combat.addCurse(foe, 'poison', 2);
        foe.rotSeedMarked = true;
        log(`[[icon:skull]] <b>腐化之种</b>：标记 <b>${esc(foe.name)}</b> 并附加 2 层中毒；死亡时按中毒层数对所有敌人造成真实伤害`, 'sys');
      }
      return true;
    }

    return false;
  }

  function resolveAcquisition(card, hasStructuredOnPlay, isCurrent = () => true) {
    return generationScope.run(() => acquireCommitted(card, hasStructuredOnPlay, isCurrent));
  }
  function acquireCommitted(card, hasStructuredOnPlay, isCurrent) {
    // 江湖救急（2026-09-18 老板定版）：「随机直接给 3 张」才是本意——不走发现面板。
    // 随机池与发现同口径（isRandomObtainable），置入的临时卡在下个回合开始时消耗。
    if (!hasStructuredOnPlay && isLegacyEmergencySupply(card)) {   // 同名旧卡 tt2-jianghu 有自己的发现流程
      if (!isCurrent()) return true;
      let pool, emptyPool = false;
      const uids = [];
      for (let k = 0; k < 3; k++) {
        if (!isCurrent()) return true;
        const uid = generate(() => {
          if (!pool) {
            const cards = getAllCards();
            if (!isCurrent()) return null;
            pool = cards.filter(c => isRandomObtainable(c)
              && (readState().mode !== 'boss' || c.type !== '道具'));
          }
          if (!isCurrent()) return null;
          if (!pool.length) { emptyPool = true; return null; }
          const index = Math.floor(randomBattle() * pool.length);
          return isCurrent() ? { ...pool[index] } : null;
        });
        if (!isCurrent()) return true;
        if (!uid) break;
        uids.push(uid);
      }
      if (emptyPool) log(`[[icon:cards]] <b>${esc(card.name)}</b>：当前没有符合本场战斗规则的随机卡牌`, 'warn');
      if (!isCurrent()) return true;
      if (uids.length) {
        addDelayed({ special: 'consumeTemps', uids, cardName: card.name });
        if (!isCurrent()) return true;
        log(`[[icon:cards]] <b>${esc(card.name)}</b>：随机获得 ${uids.length} 张临时卡牌（下个回合开始时消耗）`, 'loot');
      }
      return true;
    }
    // 搜索军用保险柜「探宝」（2026-09-17 留言「探宝没有从牌库底发现卡牌，而是随机发现」）：
    // 三张候选就是牌库底的真实卡牌，选 1 张入手、其余按原顺序放回牌库底。
    // 探宝只有发现效果，结算完直接收尾；空库不会随机补足。
    return false;
  }
  return { resolveOpening, resolveAcquisition };
}
