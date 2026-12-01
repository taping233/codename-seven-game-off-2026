/* URL 通讯演示入口：页面转场统一由 interface-motion 接管。
 * motion-transitions.js 保留本模块的副作用装载；只有 ?commDemo 才懒加载演示。
 * 保留当前 overlay 模式，避免冷加载跨入战斗时短暂显示演示面板。 */
let lastMode = null;
let commDemoPromise = null;

function start() {
  const overlay = document.getElementById('overlay');
  const ovBody = document.getElementById('ovBody');
  if (!overlay || !ovBody) return;

  document.addEventListener('sdt-overlay-mode', (e) => { if (e instanceof CustomEvent) lastMode = e.detail; });

  // D10 demo：URL 参数触发，去参即无痕
  try {
    if (new URLSearchParams(location.search).has('commDemo') && !commDemoPromise) {
      commDemoPromise = import('./comm-feed.js').then(({ mountCommDemo }) => {
        mountCommDemo();
        // Cold loading may cross a battle entry before the demo subscribes.
        const panel = document.getElementById('commDemoPanel');
        if (panel && lastMode === 'battle') panel.style.display = 'none';
      }).catch(error => {
        commDemoPromise = null;
        console.warn('[comm-demo] 演示载入失败', error);
      });
    }
  } catch { /* 非浏览器环境（测试 jsdom 无 location.search 解析失败）：忽略 */ }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
