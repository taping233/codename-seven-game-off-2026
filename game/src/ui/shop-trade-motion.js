import { hopPoint, decayOsc, ease } from '../core/motion-primitives.js';

export function createShopTradeMotion({ captureCurrent, reduceMotion, renderCard }) {
  const denials = new WeakMap();
  function deny(index) {
    const el = document.querySelectorAll('.shop-board-grid .shop-slot')[index];
    if (!el) return;
    denials.get(el)?.cancel();
    denials.delete(el);
    if (reduceMotion()) return;
    if (typeof el.animate !== 'function') { el.classList.add('shop-deny'); return; }
    // Restart the same feedback without flushing layout on every rejected purchase.
    denials.set(el, el.animate([0, -7, 6, -4, 3, 0].map(x => ({
      transform: `translateX(${x}px)`, easing: 'ease',
    })), { duration: 420, easing: 'linear' }));
  }

  // 买中 carry 演出（2026-09-27 动效补全）：卡面从货位弧线飞进页头「背包」钮，钮体弹性接收。
  // onetake 形制：节拍不换场、东西被带走——货位瞬变 sold 的同时卡面被「接走」。
  // 纯时间函数预采样进 WAAPI（hopPoint 弧线 / decayOsc 接收弹），不阻塞购买结算，失败静默。
  function bagPop(bag) {
    if (!bag || typeof bag.animate !== 'function') return;
    const M = 10, pkf = [];
    for (let i = 0; i <= M; i++) {
      const t = (i / M) * 0.42;
      pkf.push({ transform: `scale(${(1 + decayOsc(t, 0, { amp: 0.16, decay: 9, freq: 13 })).toFixed(3)})`, offset: i / M });
    }
    bag.animate(pkf, { duration: 420, easing: 'linear' });
  }
  // 从屏幕矩形 flyEl 出发弧线飞向背包钮；返回飞行时长（ms）。node 已定位到视口坐标。
  function measureBag() {
    const bag = document.querySelector('.shop-pg .shop-bag-btn');
    return bag ? { bag, b: bag.getBoundingClientRect() } : null;
  }
  function flyRectToBag(a, node, destination = measureBag()) {
    if (!destination || !a.width || !a.height) { node.remove(); return 0; }
    const { bag, b } = destination;
    if (!b.width) { node.remove(); return 0; }
    const dx = (b.left + b.width / 2) - (a.left + a.width / 2);
    const dy = (b.top + b.height / 2) - (a.top + a.height / 2);
    const N = 14, DUR = 560, kf = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const pt = hopPoint(u, { x: 0, y: 0 }, { x: dx, y: dy }, { height: Math.min(170, Math.abs(dx) * 0.28 + 80), curve: ease.smoother });
      kf.push({
        transform: `translate(${pt.x.toFixed(1)}px,${pt.y.toFixed(1)}px) scale(${(1 - 0.78 * u).toFixed(3)}) rotate(${(u * 9).toFixed(1)}deg)`,
        opacity: u < 0.85 ? 1 : Math.max(0, 1 - (u - 0.85) / 0.15),
        offset: u,
      });
    }
    try {
      node.animate(kf, { duration: DUR, easing: 'linear', fill: 'forwards' }).onfinish = () => {
        node.remove();
        if (bag.isConnected) bagPop(bag);
      };
    } catch { node.remove(); return 0; }
    setTimeout(() => node.remove(), DUR + 200);   // 兜底清理
    return DUR;
  }
  function flyCardToBag(slotEl) {
    try {
      if (reduceMotion()) return;
      const card = slotEl?.querySelector('.hs-card, .shop-card-mystery');
      if (!card || typeof card.animate !== 'function') return;
      const a = card.getBoundingClientRect();
      const destination = measureBag();
      if (!destination || !a.width || !a.height || !destination.b.width) return;
      const fly = card.cloneNode(true);
      fly.style.cssText = `position:fixed;left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px;margin:0;z-index:9999;pointer-events:none;`;
      document.body.appendChild(fly);
      flyRectToBag(a, fly, destination);
    } catch { /* 演出失败不影响购买结算 */ }
  }
  // 神秘货箱 reveal-first（2026-09-27 二轮动效）：？牌先塌缩→原位亮出真卡面（停一拍）→再飞背包。
  // 非阻塞视觉序列；货位由调用方立即重绘，演出收尾仅清理临时节点。
  function revealMysteryThenFly(slotEl, card) {
    let finished = false, flip = null, reveal = null;
    const isCurrent = captureCurrent(), sourceRoot = slotEl?.closest('.shop-pg');
    const live = () => isCurrent() && sourceRoot?.isConnected;
    const finish = () => {
      if (finished) return;
      finished = true;
      flip?.remove(); reveal?.remove();
    };
    try {
      const tile = slotEl?.querySelector('.shop-card-mystery');
      if (!tile || typeof tile.animate !== 'function' || reduceMotion()) { finish(); return; }
      const a = tile.getBoundingClientRect();
      if (!a.width) { finish(); return; }
      // 1) ？牌原地塌缩（scaleX→0，240ms）
      flip = tile.cloneNode(true);
      flip.style.cssText = `position:fixed;left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px;margin:0;z-index:9999;pointer-events:none;`;
      document.body.appendChild(flip);
      flip.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 240, easing: 'ease-in', fill: 'forwards' }).onfinish = () => {
        if (finished) return;
        if (!live()) { finish(); return; }
        flip.remove();
        // 2) 真卡面从塌缩点弹出（132×180 sm 卡，同战斗 surge-fly 制式）
        reveal = document.createElement('div');
        reveal.style.cssText = `position:fixed;left:${a.left + a.width / 2 - 66}px;top:${a.top + a.height / 2 - 90}px;width:132px;height:180px;margin:0;z-index:9999;pointer-events:none;`;
        reveal.innerHTML = renderCard(card);
        document.body.appendChild(reveal);
        reveal.animate([
          { transform: 'scale(.4)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1 },
        ], { duration: 320, easing: 'cubic-bezier(.2,.9,.35,1.18)', fill: 'forwards' });
        // 3) 停一拍让人看清开出了什么，再飞背包；结束后清理临时节点
        setTimeout(() => {
          if (finished) return;
          if (!live()) { finish(); return; }
          const rect = reveal.getBoundingClientRect();
          const dur = flyRectToBag(rect, reveal);
          setTimeout(finish, dur + 60);
        }, 720);
      };
      setTimeout(finish, 2600);   // 全链路兜底：动画事件丢失也能收尾
    } catch { finish(); }
  }
  // 购买 carry 分派：神秘货箱走 reveal 序列，普通购买立即飞；均不阻塞货位刷新。
  function play(slotEl, slot) {
    if (slot?.mystery && slotEl?.querySelector('.shop-card-mystery')) { revealMysteryThenFly(slotEl, slot.card); return; }
    flyCardToBag(slotEl);
  }

  return { deny, play };
}
