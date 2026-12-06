import { esc } from '../core/shared.js';
import { rewardSceneHTML } from './reward-scene-view.js';
import { displayCardName } from '../cards/card-language.js';
import { translateGameText, uiText } from './game-language.js';
import '../../css/exploration-loot.css';

// Presentation adds the settled manifest inside the existing patched root.
// Cards, controls, scroll identity and all grants retain their original owner.
/**
 * @param {Parameters<typeof rewardSceneHTML>[0] & {
 *   receipt?: boolean,
 *   manifest?: {received?: number, pending?: number, forfeited?: number, choice?: boolean, bonusPending?: number, coins?: number, coinsReceived?: boolean}
 * }} options
 */
export function explorationRewardHTML({ receipt = false, manifest = {}, ...model }) {
  const { received = 0, pending = 0, forfeited = 0, choice = false, bonusPending = 0, coins = 0, coinsReceived = false } = manifest;
  const stage = receipt ? uiText('收获已核对', 'Loot Checked') : choice ? uiText('挑选带走的物资', 'Choose Supplies to Take') : uiText('打开 · 清点', 'Open and Count');
  const rule = receipt ? uiText('领取结果已记录，继续前仍以当前保存状态为准。', 'Loot has been recorded. Check the save status before continuing.')
    : choice ? bonusPending ? uiText('候选只能选一份；独立附赠可另行收下。', 'Choose one reward. Bonus rewards can be claimed separately.')
      : uiText('候选只能选一份；确认领取后其余候选永久放弃。', 'Choose one reward. Confirming permanently forfeits the others.')
      : uiText('每张都可单独收下；放不下时先整理背包。', 'Claim each card separately. Make room in your backpack if needed.');
  const cards = uiText('张', 'cards');
  const aside = `<aside class="exploration-manifest" aria-label="${uiText('当前收获清单', 'Current Loot')}"><div class="exploration-vessel" aria-hidden="true"></div><div class="exploration-manifest-copy"><span>${receipt ? uiText('入包记录', 'Backpack Receipt') : uiText('发现物资', 'Supplies Found')}</span><h2>${stage}</h2><p>${rule}</p><dl><div><dt>${uiText('已入背包', 'Backpacked')}</dt><dd>${received} ${cards}</dd></div><div><dt>${uiText('尚待处理', 'Pending')}</dt><dd>${pending} ${cards}</dd></div>${forfeited ? `<div><dt>${uiText('已放弃', 'Forfeited')}</dt><dd>${forfeited} ${cards}</dd></div>` : ''}${bonusPending ? `<div><dt>${uiText('其中独立附赠', 'Bonus Rewards')}</dt><dd>${bonusPending} ${cards}</dd></div>` : ''}${coins ? `<div><dt>${uiText('金币', 'Gold')}</dt><dd>${coinsReceived ? uiText('已收', 'Claimed') : uiText('待收', 'Pending')} ${coins} ${uiText('币', 'Gold')}</dd></div>` : ''}</dl></div></aside>`;
  const html = rewardSceneHTML({ ...model, className:`${model.className || 'reward-v14'} exploration-loot${receipt ? ' exploration-loot-receipt' : ''}` });
  return html.replace('<header class="reward-head"', `${aside}<header class="reward-head"`);
}
export function explorationSearchHTML() {
  return `<div class="pick-search exploration-search" role="status"><span class="exploration-stage-label">${uiText('01 / 搜寻', '01 / Search')}</span><span class="ps-lantern">[[icon:lantern]]</span><h3>${uiText('沿着线索，找到藏物', 'Follow the Clues to the Cache')}</h3><p class="ps-tip">${uiText('正在搜索物资…', 'Searching for supplies…')}</p><span class="ps-ground"><i></i></span></div>`;
}
export function explorationFindHTML({ gain, retry = false, saved = false, returning = false }) {
  const status = retry ? saved ? uiText('进度已保存，继续页面尚未完成。', 'Progress saved. Continue to leave this page.')
    : uiText('本次操作已保留，保存尚未完成。', 'The action is recorded for this run. Save is still pending.')
    : uiText('确认后获取本次收益；操作与进度保存完成后继续。', 'Confirm to claim your supplies. Continue once the result is saved.');
  return `<div class="node-summary pickup-result exploration-find"><span class="exploration-stage-label">${retry ? uiText('03 / 确认记录', '03 / Confirm Receipt') : uiText('02 / 揭晓', '02 / Reveal')}</span><p class="gain-big">${returning ? uiText('返回地图', 'Back to Map') : translateGameText(gain)}</p><p class="ov-note" role="status">${status}</p><button class="evt-opt ok" data-act="${retry ? 'pickupRetry' : 'pickupGo'}"><b>${retry ? saved ? uiText('继续', 'Continue') : uiText('重试保存', 'Retry Save') : uiText('获取并离开', 'Take and Leave')}</b></button></div>`;
}
export function explorationReceiptHTML(cards) {
  const names = cards.filter(card => card?.name).map(displayCardName);
  return `<strong>${uiText('已收下', 'Claimed')}</strong><span>${uiText(`${names.length} 张已入背包`, `${names.length} added to Backpack`)}</span><p>${names.map(esc).join(' · ')}</p>`;
}
