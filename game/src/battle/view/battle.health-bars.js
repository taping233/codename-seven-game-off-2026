/** @param {HTMLElement[]} bars @param {string} width @param {HTMLElement[]} [instantBars] */
export function setHealthBarWidth(bars, width, instantBars) {
  for (const bar of bars) {
    if (instantBars) {
      bar.style.transition = 'none';
      instantBars.push(bar);
    }
    bar.style.width = width;
  }
}

/** @param {HTMLElement[]} bars */
export function commitInstantHealthBars(bars) {
  const mountedBar = bars.find(bar => bar.isConnected);
  // Commit all snap widths together before restoring the main and ghost transitions.
  if (mountedBar) void mountedBar.offsetWidth;
  for (const bar of bars) bar.style.transition = '';
}
