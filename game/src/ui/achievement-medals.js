// The planar atlas follows catalogue order in six columns.
export const ACHIEVEMENT_MEDAL_IDS = Object.freeze([
  'firstExtract', 'extract3', 'kill10', 'firstBoss', 'allBoss', 'rich30',
  'stash20', 'bagMax', 'safeMax', 'class3', 'collectGold', 'collectLegend',
  'collect5', 'petHatch1', 'petHatch3', 'petMax', 'petAll', 'unlimitedEnergy',
  'weaponMaster', 'runeFan', 'savior', 'beautifulVase', 'excuseMe',
  'labScore1', 'labScore2', 'labScore3',
]);
const PLANAR_ATLAS = new URL('../../assets/ui/achievement-styles/planar.webp', import.meta.url).href;

export function achievementMedalHTML(id, instance = 'tile') {
  const index = Math.max(0, ACHIEVEMENT_MEDAL_IDS.indexOf(id));
  const column = index % 6;
  const row = Math.floor(index / 6);
  const instanceKey = instance === 'detail' ? 'detail' : 'tile';
  const clipId = `medal-crop-${index}-${instanceKey}`;
  return `<svg class="ag-badge" viewBox="0 0 120 120" aria-hidden="true" data-medal="${ACHIEVEMENT_MEDAL_IDS[index]}" data-medal-instance="${instanceKey}">
    <defs><clipPath id="${clipId}"><rect width="120" height="120"/></clipPath></defs>
    <g clip-path="url(#${clipId})"><image href="${PLANAR_ATLAS}" x="${-column * 120}" y="${-row * 120}" width="720" height="600"/></g>
  </svg>`;
}
