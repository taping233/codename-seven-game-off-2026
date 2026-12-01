import { RULE_CONFIG } from '../../core/rule-config.js';

/** Only living ordinary allies occupy the limited battle positions. */
export function hasAllyCapacity(allies) {
  let occupied = 0;
  for (const ally of allies) {
    if (ally && !ally.dead && !ally.statless && ally.hp > 0) {
      occupied++;
      if (occupied >= RULE_CONFIG.battle.allyMax) return false;
    }
  }
  return true;
}
