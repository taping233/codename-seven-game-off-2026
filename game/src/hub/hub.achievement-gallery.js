import { uiText } from '../ui/game-language.js';
import { reduceMotion } from '../core/motion.js';
import { achievementGalleryHTML, bindAchievementGallery } from '../ui/achievement-gallery.js';
import { enterAchievementCut } from '../ui/camp-entry.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { createAchievementProgressReader } from './hub.archive.js';
import '../../css/title-achievements.css';

export function openBaseAchievementGallery({ ui, base, meta, cards, medalId, isCurrent, onBack, onReward }) {
  ui.showOverlay(uiText('成就陈列室', 'Achievement Gallery'), achievementGalleryHTML({
    achievements: meta.ACHIEVEMENTS, base: base.data, slot: base.slot,
    isUnlocked: (achievement, snapshot) => meta.isUnlocked(achievement, snapshot),
    backs: cards.CARD_BACKS || [], cards: cards.all(),
    progressFor: meta.ACHIEVEMENTS.length ? createAchievementProgressReader(base) : undefined, inBase: true,
  }), 'page');
  const root = ui.el.ovBody.querySelector('.achievement-gallery');
  const page = captureOverlayPage(ui);
  const active = () => isCurrent() && page.current();
  const gallery = bindAchievementGallery(root, { deferEntry: true });
  const clearCut = enterAchievementCut(root, reduceMotion());
  ui.act('achBack', () => {
    if (!active()) return;
    clearCut();
    return onBack();
  });
  ui.act('achievementReward', ({ id }) => {
    if (!active()) return;
    const achievement = meta.ACHIEVEMENTS.find(entry => entry.id === id);
    if (!achievement || !meta.isUnlocked(achievement) || meta.isClaimed(id)) return;
    clearCut();
    return onReward(id);
  });
  if (medalId) gallery.openMedal(medalId);
  return true;
}
