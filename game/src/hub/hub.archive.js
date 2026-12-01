// A presentation snapshot for one synchronous render, never retained between opens.
export function createAchievementProgressReader(base) {
  const d = base.data, s = d.stats || {}, pets = Object.values(d.pets || {}), max = values => Math.max(0, ...values);
  const targets = {
    firstExtract: [s.extracts || 0, 1], extract3: [s.extracts || 0, 3], kill10: [s.kills || 0, 10],
    firstBoss: [(s.bossKills || []).length, 1], allBoss: [(s.bossKills || []).length, 3], rich30: [s.bestRunCoins || 0, 30], stash20: [s.stashTotal || 0, 20],
    bagMax: [base.bagCap(), window.SDT.MAP.rules.bagMax], safeMax: [base.safeCap(), window.SDT.MAP.rules.safeMax],
    class3: [max(Object.values(d.characters || d.classes || {}).map(c => c.lv || 1)), 3], collectGold: [d.collection?.['tt-gold'] ? 1 : 0, 1], collectLegend: [Object.values(d.collection || {}).filter(c => c.rarity === '传说').length, 1], collect5: [Object.keys(d.collection || {}).length, 5],
    petHatch1: [Math.max(0, pets.length - 1), 1], petHatch3: [Math.max(0, pets.length - 1), 3], petMax: [max(pets.map(p => p.lv || 1)), 5], petAll: [pets.length, base.PETS.length],
    unlimitedEnergy: [s.turnMovesMax || 0, 10], weaponMaster: [s.battleEquipsMax || 0, 5], runeFan: [new Set((d.runes || []).flatMap(r => r.attrs || [])).size, 5], savior: [(s.nestBossKills || []).length, 2], beautifulVase: [(d.runes || []).some(r => r.attrs?.length >= 2 && r.kind === 'rainbow') ? 1 : 0, 1], excuseMe: [s.reviveKills || 0, 1],
    labScore1: [s.labTotalScore || 0, 500], labScore2: [s.labTotalScore || 0, 1500], labScore3: [s.labTotalScore || 0, 4000]
  };
  return id => {
    const progress = targets[id];
    return progress ? `${Math.min(progress[0], progress[1])} / ${progress[1]}` : '';
  };
}
export function achievementProgressText(id, base) {
  return createAchievementProgressReader(base)(id);
}
