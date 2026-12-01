import { esc } from '../core/shared.js';
import { rewardSceneHTML } from './reward-scene-view.js';
import '../../css/exploration-loot.css';

// Presentation adds the settled manifest inside the existing patched root.
// Cards, controls, scroll identity and all grants retain their original owner.
export function explorationRewardHTML({ receipt = false, manifest = {}, ...model }) {
  const { received = 0, pending = 0, forfeited = 0, choice = false, bonusPending = 0, coins = 0, coinsReceived = false } = manifest;
  const stage = receipt ? '收获已核对' : choice ? '挑选带走的物资' : '打开 · 清点';
  const rule = receipt ? '领取结果已记录，继续前仍以当前保存状态为准。'
    : choice ? bonusPending ? '候选只能选一份；独立附赠可另行收下。' : '候选只能选一份；确认领取后其余候选永久放弃。' : '每张都可单独收下；放不下时先整理背包。';
  const aside = `<aside class="exploration-manifest" aria-label="当前收获清单"><div class="exploration-vessel" aria-hidden="true"></div><div class="exploration-manifest-copy"><span>${receipt ? '入包记录' : '发现物资'}</span><h2>${stage}</h2><p>${rule}</p><dl><div><dt>已入背包</dt><dd>${received} 张</dd></div><div><dt>尚待处理</dt><dd>${pending} 张</dd></div>${forfeited ? `<div><dt>已放弃</dt><dd>${forfeited} 张</dd></div>` : ''}${bonusPending ? `<div><dt>其中独立附赠</dt><dd>${bonusPending} 张</dd></div>` : ''}${coins ? `<div><dt>金币</dt><dd>${coinsReceived ? '已收' : '待收'} ${coins} 币</dd></div>` : ''}</dl></div></aside>`;
  const html = rewardSceneHTML({ ...model, className:`${model.className || 'reward-v14'} exploration-loot${receipt ? ' exploration-loot-receipt' : ''}` });
  return html.replace('<header class="reward-head"', `${aside}<header class="reward-head"`);
}
export function explorationSearchHTML() {
  return `<div class="pick-search exploration-search" role="status"><span class="exploration-stage-label">01 / 搜寻</span><span class="ps-lantern">[[icon:lantern]]</span><h3>沿着线索，找到藏物</h3><p class="ps-tip">正在搜索物资…</p><span class="ps-ground"><i></i></span></div>`;
}
export function explorationFindHTML({ gain, retry = false, saved = false, returning = false }) {
  return `<div class="node-summary pickup-result exploration-find"><span class="exploration-stage-label">${retry ? '03 / 确认记录' : '02 / 揭晓'}</span><p class="gain-big">${returning ? '返回地图' : gain}</p><p class="ov-note" role="status">${retry ? saved ? '进度已保存，继续页面尚未完成。' : '本次操作已保留，保存尚未完成。' : '确认后获取本次收益；操作与进度保存完成后继续。'}</p><button class="evt-opt ok" data-act="${retry ? 'pickupRetry' : 'pickupGo'}"><b>${retry ? saved ? '继续' : '重试保存' : '获取并离开'}</b></button></div>`;
}
export function explorationReceiptHTML(cards) {
  const names = cards.map(card => card?.name).filter(Boolean);
  return `<strong>已收下</strong><span>${names.length} 张已入背包</span><p>${names.map(esc).join(' · ')}</p>`;
}
