import './home-fx.js';
import { enterHomeDialog, homeReducedMotion, leaveHomeDialog } from './home-menu-motion.js';
import '../../css/title-credits.css';
import orbitArt from '../../assets/ui/credits-orbits.svg?raw';
import { linkedBackHTML } from './home-linked-interactions.js';
import { uiText } from './game-language.js';
import { replaceDirectText } from './title-language.js';

// Keep native dialog focus and return semantics while matching the home page choreography.
const creditsButton = /** @type {HTMLButtonElement} */ (document.getElementById('mCredits'));
const creditsDialog = /** @type {HTMLDialogElement} */ (document.getElementById('homeCredits'));
const creditsHeading = creditsDialog?.querySelector('.credits-heading');
creditsHeading?.insertAdjacentHTML('afterbegin', orbitArt);

const members = Array.from(creditsDialog?.querySelectorAll('.credit-member') ?? []);
const teamProgress = creditsDialog?.querySelector('.credits-team-progress');
const thankedMembers = new Set();

function showCreditsConfetti() {
  if (!creditsHeading || homeReducedMotion()) return;

  const confetti = document.createElement('div');
  confetti.className = 'credits-confetti';
  confetti.setAttribute('aria-hidden', 'true');
  creditsHeading.append(confetti);

  const colors = ['#536cdc', '#e0a743', '#be6051', '#369487', '#8165bc'];
  const animations = Array.from({ length: 44 }, (_, index) => {
    const piece = document.createElement('i');
    piece.style.backgroundColor = colors[index % colors.length];
    confetti.append(piece);

    const direction = (index % 22) / 21 * 2 - 1;
    const spread = Math.min(creditsHeading.clientWidth * .46, 480) * direction;
    const rise = 65 + index % 9 * 14;
    const spin = direction * (200 + index % 6 * 85);
    return piece.animate([
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
      { transform: `translate(${spread * .56}px, ${-rise}px) rotate(${spin * .4}deg)`, opacity: 1, offset: .36 },
      { transform: `translate(${spread}px, ${rise * .8}px) rotate(${spin}deg)`, opacity: 0 }
    ], { duration: 1450 + index % 11 * 78, delay: index % 5 * 22, fill: 'both' });
  });
  Promise.allSettled(animations.map(animation => animation.finished)).then(() => confetti.remove());
}

function updateTeamProgress() {
  if (!teamProgress) return;
  const count = thankedMembers.size;
  teamProgress.textContent = count === members.length
    ? uiText('感谢所有成员！', 'Thank you to the whole team!')
    : uiText(`点亮成员 ${count}/${members.length}`, `Team members lit: ${count}/${members.length}`);
}

function localizeCredits() {
  const back = creditsDialog?.querySelector('.home-credits-back');
  if (back) back.outerHTML = linkedBackHTML('', uiText('返回主页', 'Back to Main Menu'), 'home-credits-back', 'submit');
  replaceDirectText(teamProgress?.parentElement, uiText('制作团队', 'Development Team'));
  const roles = [
    ['UI', 'UI'],
    ['游戏设计师', 'Game Designer'],
    ['美术', 'Art'],
    ['音乐音效', 'Music & Sound'],
    ['制作人', 'Producer'],
  ];
  const names = [
    ['白鸽', 'Baige'], ['创', 'Chuang'], ['好想睡觉困', 'Haoxiang Shuijiaokun'],
    ['冥想猫猫', 'Mingxiang Maomao'], ['太平', 'Taiping'],
  ];
  creditsDialog?.querySelectorAll('.home-makers-list dt').forEach((role, index) => {
    if (roles[index]) role.textContent = uiText(roles[index][0], roles[index][1]);
  });
  members.forEach((member, index) => {
    if (names[index]) replaceDirectText(member, uiText(names[index][0], names[index][1]));
  });
}
localizeCredits();

for (const member of members) {
  member.addEventListener('click', () => {
    if (thankedMembers.has(member)) return;
    thankedMembers.add(member);
    member.setAttribute('aria-pressed', 'true');
    updateTeamProgress();
    if (thankedMembers.size === members.length) showCreditsConfetti();
  });
}

creditsButton?.addEventListener('click', () => {
  if (creditsDialog && !creditsDialog.open) {
    localizeCredits();
    thankedMembers.clear();
    for (const member of members) member.setAttribute('aria-pressed', 'false');
    updateTeamProgress();
    enterHomeDialog(creditsDialog);
    creditsDialog.showModal();
  }
});

creditsDialog?.addEventListener('close', () => creditsDialog.querySelector('.credits-confetti')?.remove());

const closeCredits = () => {
  if (creditsDialog?.open) leaveHomeDialog(creditsDialog, () => creditsDialog.close());
};
/** @type {HTMLElement} */ (creditsDialog?.querySelector('form'))?.addEventListener('submit', event => {
  event.preventDefault();
  closeCredits();
});
creditsDialog?.addEventListener('cancel', event => {
  event.preventDefault();
  closeCredits();
});

creditsDialog?.addEventListener('click', (event) => {
  if (event.target !== creditsDialog) return;
  const bounds = creditsDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right
    || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    closeCredits();
  }
});
