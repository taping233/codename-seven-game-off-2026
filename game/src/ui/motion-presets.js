/* 界面动效唯一参数来源；业务计时、转场跳过和路由仍由各自模块负责。 */
export const motionTiming = Object.freeze({
  pageEnter: 380, regionEnter: 380, change: 220, detailEnter: 320,
  exit: 240, feedback: 180, fastEnter: 180, fastExit: 110,
  surfaceExit: 320, overlayPanelExit: 220, mapReturn: 420,
  stagger: 35, staggerMax: 105,
  navigation: 380, navigationDetail: 320, navigationStagger: 22, navigationStaggerMax: 66,
  panelExit: 160, blackFadeIn: 300, blackFadeOut: 300, handoff: 300, sceneEnter: 550,
  cardReturn: 120, acquire: 340,
  fireHeal: 1400, fireRestore: 1700,
  outcomeShort: 720, outcomeRitual: 1500,
  photoEnter: 140, photoExit: 120,
  zoomExit: 260, completionSlack: 60, notice: 3200,
  resumeExit: 320,
  homeReturnExit: 420, homeReturnLead: 140, homeReturnEnter: 440,
  hoverIn: 220, hoverOut: 320, press: 90, regionExit: 90, regionSwap: 180,
  handHoverIn: 300, handHoverOut: 420,
});
export const motionEasing = Object.freeze({
  enter: 'cubic-bezier(.25,.8,.3,1)',
  exit: 'cubic-bezier(.4,0,.7,1)',
  surfaceExit: 'cubic-bezier(.35,0,.25,1)',
  travel: 'cubic-bezier(.32,0,.18,1)',
});
export function motionReduced(doc = document) {
  return !!doc.body?.classList.contains('reduce-motion')
    || !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
export function changeFrames(direction = 0) {
  return [
    { opacity: .6, transform: direction ? `translateX(${Math.sign(direction) * 10}px)` : 'translateY(6px)' },
    { opacity: 1, transform: 'none' },
  ];
}
if (typeof document !== 'undefined') {
  for (const [key, value] of Object.entries(motionTiming)) {
    const name = key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
    document.documentElement.style.setProperty(`--motion-${name}`, `${value}ms`);
  }
  document.documentElement.style.setProperty('--motion-ease-enter', motionEasing.enter);
  document.documentElement.style.setProperty('--motion-ease-exit', motionEasing.exit);
  document.documentElement.style.setProperty('--motion-ease-surface-exit', motionEasing.surfaceExit);
}
