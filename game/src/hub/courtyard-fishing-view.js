import { FISHING_REWARD_LIMIT, fishingRewardsLeft, rollFishingReward } from './courtyard-fishing-rules.js';
import { advanceFishingReel, createFishingReel, REEL_ZONE_WIDTH } from './courtyard-fishing-reel.js';
import { createFishingWater } from './courtyard-fishing-water.js';
import { translateGameText, uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';

const BITE_WINDOW = 2.4;
const claimFailureEnglish = {
  '这张卡不在钓鱼奖励池中': 'This card is unavailable as a fishing reward.',
  '本轮钓鱼奖励已领完': 'All fishing rewards have been claimed.',
  '仓库已满，腾出一格后可领取': 'The warehouse is full. Free a slot to claim this reward.',
};
const labels = () => ({
  idle:uiText('抛竿', 'Cast'), waiting:uiText('提竿', 'Set Hook'), bite:uiText('提竿', 'Set Hook'), reel:uiText('按住收线', 'Hold to Reel'), landed:uiText('正在起鱼', 'Landing Catch'),
  saving:uiText('正在保存', 'Saving'), retry:uiText('重试领取', 'Retry Claim'), caught:uiText('再抛一竿', 'Cast Again'), escaped:uiText('重新抛竿', 'Cast Again'),
});

export function courtyardFishingHTML() {
  return `<canvas class="courtyard-fishing-water" aria-hidden="true"></canvas>
  <section class="courtyard-fishing" aria-label="${uiText('钓鱼', 'Fishing')}">
    <div class="courtyard-fishing-heading"><strong>${uiText('钓鱼', 'Fishing')}</strong><span data-fishing-quota></span></div>
    <p data-fishing-status role="status"></p>
    <div class="courtyard-fishing-reel" hidden>
      <div class="courtyard-fishing-track" aria-hidden="true"><i></i><b></b></div>
      <div class="courtyard-fishing-progress"><span>${uiText('收线进度', 'Reeling Progress')}</span><progress max="100" aria-label="${uiText('收线进度', 'Reeling Progress')}"></progress></div>
    </div>
    <div class="courtyard-fishing-card" hidden></div>
    <button type="button" data-fishing-action disabled>${uiText('抛竿', 'Cast')}</button>
  </section>`;
}

export function mountCourtyardFishing(host, { base, cards, isCurrent }) {
  const panel = host.querySelector('.courtyard-fishing');
  if (!panel) return () => {};
  const canvas = host.querySelector('.courtyard-fishing-water');
  const drawWater = createFishingWater(canvas);
  const reelPanel = panel.querySelector('.courtyard-fishing-reel');
  const track = panel.querySelector('.courtyard-fishing-track');
  const progress = panel.querySelector('progress');
  const cardView = panel.querySelector('.courtyard-fishing-card');
  const quota = panel.querySelector('[data-fishing-quota]');
  const status = panel.querySelector('[data-fishing-status]');
  const button = panel.querySelector('[data-fishing-action]');
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reducedMotion = () => !!media?.matches || document.body.classList.contains('reduce-motion');
  const events = new AbortController();
  let phase = 'idle';
  let frame = 0, lastFrame, started = 0, waitSeconds, reel, reward, pointer = null, key = null;
  const current = () => !events.signal.aborted && panel.isConnected && isCurrent();
  track.style.setProperty('--reel-width', `${REEL_ZONE_WIDTH * 100}%`);

  function show(next, message) {
    const remaining = fishingRewardsLeft(base.data);
    phase = next;
    started = performance.now();
    panel.dataset.fishingPhase = phase;
    reelPanel.hidden = phase !== 'reel';
    cardView.hidden = phase !== 'caught' || !cardView.hasChildNodes();
    panel.removeAttribute('data-reel-ready');
    quota.textContent = uiText(`剩余奖励 ${remaining} / ${FISHING_REWARD_LIMIT}`, `Rewards left: ${remaining} / ${FISHING_REWARD_LIMIT}`);
    status.textContent = message || (remaining ? uiText('抛竿后，等浮漂下沉再提竿。', 'Cast, then wait for the bobber to sink before setting the hook.') : uiText('本轮已领完，战斗结束后刷新。', 'All rewards claimed. They refresh after a battle.'));
    button.textContent = labels()[phase];
    button.disabled = phase === 'landed' || phase === 'saving' || remaining === 0;
  }

  function release() {
    if (pointer !== null && button.hasPointerCapture?.(pointer)) button.releasePointerCapture(pointer);
    pointer = null;
    key = null;
    button.removeAttribute('data-reeling');
  }

  function miss(message) {
    release();
    show('escaped', message);
  }

  async function claim() {
    show('saving', uiText('正在把钓获的卡牌收入仓库。', 'Saving the caught card to the warehouse.'));
    let result;
    try {
      result = await base.claimFishingReward(reward);
    } catch {
      result = { ok:false, msg:'钓鱼奖励保存失败，请重试' };
    }
    if (!current()) return;
    if (!result.ok) show('retry', uiText(result.msg, claimFailureEnglish[result.msg] || 'Could not save the fishing reward. Try again.'));
    else {
      const last = fishingRewardsLeft(base.data) === 0;
      const message = uiText(`钓到${reward.rarity}卡「${reward.name}」，已入库。${last ? '战斗结束后刷新。' : ''}`,
        `Caught ${displayCardName(reward)} (${translateGameText(reward.rarity)}). Sent to the warehouse.${last ? ' Rewards refresh after a battle.' : ''}`);
      cardView.innerHTML = cards.cardHTML?.(reward, 'sm') || '';
      reward = null;
      show('caught', message);
    }
    if (!button.disabled) button.focus({ preventScroll:true });
  }

  function paintReel(inside) {
    track.style.setProperty('--reel-zone', `${reel.zone * 100}%`);
    track.style.setProperty('--reel-fish', `${reel.fish * 100}%`);
    progress.value = Math.round(reel.progress * 100);
    panel.toggleAttribute('data-reel-ready', inside);
  }

  function animate(now) {
    frame = 0;
    if (!current()) return;
    let elapsed = Math.max(0, (now - started) / 1000);
    const dt = Math.min(0.05, Math.max(0, (now - (lastFrame ?? now)) / 1000));
    lastFrame = now;
    const reduced = reducedMotion();

    if (phase === 'waiting' && elapsed >= waitSeconds) {
      show('bite', uiText('鱼咬钩了！现在提竿。', 'A fish is biting! Set the hook now.'));
      elapsed = 0;
    } else if (phase === 'bite' && elapsed >= BITE_WINDOW) {
      miss(uiText('提竿太晚，鱼跑了。', 'The fish escaped. You set the hook too late.'));
      elapsed = 0;
    } else if (phase === 'reel') {
      const result = advanceFishingReel(reel, dt, pointer !== null || key !== null);
      paintReel(result === 'inside');
      if (result === 'caught') {
        release();
        reward = rollFishingReward(cards);
        if (reward) show('landed', uiText('鱼已上钩，正在起鱼！', 'Fish hooked! Landing your catch.'));
        else miss(uiText('当前没有可钓获的卡牌。', 'No cards are available to catch.'));
        elapsed = 0;
      } else if (result === 'escaped') {
        miss(uiText('鱼挣脱了。按住让亮区右移，松开让它左移。', 'The fish escaped. Hold to move the highlighted zone right and release to move it left.'));
        elapsed = 0;
      }
    } else if (phase === 'landed' && elapsed >= (reduced ? 0.25 : 0.95)) {
      drawWater('idle', 0, reel, 0, reduced);
      void claim();
      return;
    }

    if (phase === 'escaped' && elapsed >= (reduced ? 0.26 : 1.3)) {
      drawWater('idle', 0, reel, 0, reduced);
      return;
    }
    drawWater(phase, elapsed, reel, (elapsed - 0.68) / (waitSeconds - 0.68), reduced);
    frame = requestAnimationFrame(animate);
  }

  function act() {
    if (!current()) return;
    if (phase === 'retry') return claim();
    if (phase === 'waiting') return miss(uiText('提竿太早，鱼还没咬钩。', 'Too early. Wait for a fish to bite.'));
    if (phase === 'bite') {
      if (performance.now() - started >= BITE_WINDOW * 1000) return miss(uiText('提竿太晚，鱼跑了。', 'The fish escaped. You set the hook too late.'));
      reel = createFishingReel();
      show('reel', uiText('按住让亮区右移，松开让它左移。用亮区跟住鱼。', 'Hold to move the highlighted zone right. Release to move it left. Keep the fish inside the zone.'));
      paintReel(true);
      return;
    }
    if (!['idle', 'caught', 'escaped'].includes(phase) || !fishingRewardsLeft(base.data)) return;
    if (!base.stashRoom()) {
      status.textContent = uiText('仓库已满，腾出一格后可钓鱼。', 'The warehouse is full. Free a slot to fish.');
      return;
    }
    cardView.replaceChildren();
    waitSeconds = 1.9 + Math.random() * 1.35;
    show('waiting', uiText('鱼影正在接近，等浮漂下沉。', 'A fish is approaching. Wait for the bobber to sink.'));
    if (!frame) {
      lastFrame = undefined;
      frame = requestAnimationFrame(animate);
    }
  }

  const listen = (target, type, action) => target.addEventListener(type, action, { signal:events.signal });
  listen(button, 'click', act);
  listen(button, 'pointerdown', event => {
    if (phase !== 'reel' || event.button !== 0 || !event.isPrimary || pointer !== null) return;
    pointer = event.pointerId;
    button.setPointerCapture?.(pointer);
    button.setAttribute('data-reeling', '');
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(button, type, event => { if (event.pointerId === pointer) release(); });
  }
  listen(button, 'keydown', event => {
    if (phase !== 'reel' || ![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    if (event.repeat) return;
    key = event.key;
    button.setAttribute('data-reeling', '');
  });
  listen(button, 'keyup', event => {
    if (event.key !== key) return;
    event.preventDefault();
    release();
  });
  listen(button, 'blur', release);
  listen(window, 'blur', release);

  show('idle');
  return () => {
    events.abort();
    release();
    cancelAnimationFrame(frame);
  };
}
