import { explorationRewardHTML } from '../ui/exploration-loot-view.js';
import { esc } from '../core/shared.js';
import { Random } from '../core/random.js';
import { cardPackCount, rollResourcePack } from '../cards/card-packs.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { showRewardCardFeedback } from '../ui/reward-card-feedback.js';
import { claimResourceReward, resourceRewardAt, nodeActionBinding, nodeContentEndedAt } from './node-reward-state.js';
import { patchRewardScene, captureRewardActionFocus, restoreRewardActionFocus, rewardClaimHTML, rewardExitHTML, rewardCardUnitHTML } from '../ui/reward-scene-view.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';

export function createRunResourceController({
  game, UI, dom, getCards, rich, saveGame, captureRunContext, grantEventCard,
  consumeCurrentCell, setBagReturnHook, bagSlots,
}) {
// 物资格先按通用掉落权重抽稀有度，再在档内均分；两张候选同名去重。
async function openResourcePick(done, commit = render => render()) {
  if (nodeContentEndedAt(game)) return false;
  const weights = getCards().DROP_WEIGHTS;
  const pool = getCards().all().filter(c => c.type === '资源' && !cardPackCount(c.id) && getCards().isRandomObtainable(c));
  const pickOne = (taken) => {
    const avail = pool.filter(c => !(taken && taken.has(c.name)));
    const tiers = Object.entries(weights).map(([rarity, weight]) => ({
      cards: avail.filter(c => c.rarity === rarity),
      weight: weight * (game.mode === 'elite' && rarity !== '古朴' ? 1.2 : 1),
    })).filter(tier => tier.cards.length && tier.weight > 0);
    const total = tiers.reduce((sum, tier) => sum + tier.weight, 0);
    if (!total) return null;
    let roll = Random.random('loot', 'reward') * total;
    let selected = tiers[tiers.length - 1];
    for (const tier of tiers) {
      roll -= tier.weight;
      if (roll <= 0) { selected = tier; break; }
    }
    return selected.cards[Math.floor(Random.random('loot', 'reward') * selected.cards.length)];
  };
  const findCard = id => getCards().all().find(card => card.id === id);
  const drawPack = () => findCard(rollResourcePack(weights, game.mode, () => Random.random('loot', 'reward')));
  const record = resourceRewardAt(game, () => {
    const first = pickOne(null);
    const pack = Random.random('loot', 'reward') < 0.2 ? drawPack() : null;
    return [first, pack ?? (first ? pickOne(new Set([first.name])) : null)];
  }, drawPack);
  const bonusIndex = record?.bonus ? record.cardIds.length : -1;
  const cards = [...(record?.cardIds || []), ...(record?.bonus?.cardIds || [])].map(findCard);
  const rewardAt = i => i === bonusIndex ? { reward:record.bonus, index:0, bonus:true } : { reward:record, index:i, bonus:false };
  if (!cards.length) { done(false); return; }
  const current = captureRunContext();
  const key = `${game.layerIdx},${game.trackPos}`;
  game.state = 'modal';
  const page = captureOverlayPage(UI);
  const mayClear = page.hidden || page.closing || !!page.root?.matches?.('.flow-transition');
  let saved = await saveRunCheckpoint(saveGame);
  if (!current() || game.state !== 'modal' || !page.matches({ allowCleared:mayClear })) return false;
  const claimActions = { pick:'resTake', take:'resTake', organize:'resBag' };
  let active;
  const take = async i => {
    if (!active() || !cards[i]) return;
    const { reward, index } = rewardAt(i);
    const previous = new Set(game.ownedCards);
    if (!claimResourceReward(reward, index, id => grantEventCard(findCard(id), { silent:true }),
      () => game.ownedCards.some(entry => !previous.has(entry) && entry.card?.id === reward.cardIds[index]))) return;
    dom.getElementById('cardZoom')?._closeCardZoom?.(true);
    if (record.taken !== null && record.bonus?.taken !== null) consumeCurrentCell();
    saved = await saveRunCheckpoint(saveGame);
    if (!active()) return false;
    UI.refresh(game);
    UI.log(uiText(`[[icon:gem]] 物资格：带走了【<b>${esc(cards[i].name)}</b>】`,
      `[[icon:gem]] Supply Drop: Claimed <b>${esc(displayCardName(cards[i]))}</b>.`), 'loot');
    render();
    showRewardCardFeedback(UI.el?.ovBody, [cards[i]], { mode:'page', token:record, sceneSelector:'.resource-reward-scene',
      isCurrent:() => current() && game.nodeRewards?.[key] === record });
  };
  const render = () => {
  const choiceTaken = record.taken !== null;
  const bonusPending = record.bonus?.taken === null;
  const bonusTaken = record.bonus?.taken === 0;
  const finished = choiceTaken && !bonusPending;
  const body = explorationRewardHTML({ receipt:finished, manifest:{ received:Number(choiceTaken) + Number(bonusTaken), pending:(choiceTaken ? 0 : record.cardIds.length) + Number(bonusPending), forfeited:choiceTaken ? record.cardIds.length - 1 : 0, choice:true, bonusPending:Number(bonusPending) }, className:`reward-v14 resource-reward-scene${finished ? ' no-anim' : ''}`, title:finished ? '物资已领取' : '选择一份物资', source:'物资投放点', count:cards.length,
    cards:cards.map((card, i) => {
      if (!card) return `<p>${uiText('该物资暂不可用', 'This supply is temporarily unavailable.')}</p>`;
      const fits = game.canReceiveCard?.(card) !== false;
      const { reward, index, bonus } = rewardAt(i);
      const resolved = reward.taken !== null;
      const taken = reward.taken === index;
      const action = resolved ? `<span class="reward-unit-state">${taken ? uiText('已入背包', 'In Backpack') : uiText('已永久放弃', 'Forfeited')}</span>`
        : rewardClaimHTML({ index:i, cardName:card.name, choice:!bonus, fits, label:bonus ? '领取附赠卡包' : '', actions:claimActions }) + (!fits ? `<span class="reward-capacity-note">${uiText('当前放不下', 'No room in backpack')}</span>` : '');
      return rewardCardUnitHTML({card,face:getCards().cardHTML(card),index:i,readAction:'resRead',action,className:resolved ? taken ? 'got' : 'dropped' : ''});
    }).join(''),
    actions:rewardExitHTML('resSkip', finished ? '继续探索' : '返回地图'), footer:`<button class="reward-bag" data-act="resBag" data-card-receive-anchor="bag">${uiText('整理背包', 'Organize Backpack')}</button>${!saved ? `<button class="reward-bag" data-act="resRetrySave">${uiText('重试保存', 'Retry Save')}</button>` : ''}<span class="reward-notice" role="status">${!saved ? uiText('物资进度尚未保存成功，请重试保存；暂勿刷新页面。', 'Supply progress has not been saved. Retry saving before refreshing.') : finished ? '' : uiText('物资候选选一份，附赠卡包可单独领取。前往下一节点后未领取内容作废', 'Choose one supply. You can claim a bonus pack separately. Moving to the next location forfeits unclaimed rewards.')}</span>`,
  });
  const currentBody = UI.el?.ovBody;
  const focus = captureRewardActionFocus(currentBody, { trackActiveElement:true });
  if (!currentBody?.querySelector('.resource-reward-scene') || UI.el?.overlay?.hidden
    || !patchRewardScene(currentBody, rich(body))) UI.showOverlay('', body, 'page');
  restoreRewardActionFocus(currentBody, focus, {
    claimActions:['resTake'], returnActions:['resSkip'],
  });
  const binding = nodeActionBinding(game, UI, 'resSkip');
  active = () => current() && binding() && game.nodeRewards?.[key] === record;
  setBagReturnHook(commit => openResourcePick(done, commit));
  UI.act('resRead', data => {
    const i = Number(data.i), card = cards[i];
    if (!active() || !card) return;
    const fits = game.canReceiveCard?.(card) !== false;
    const source = UI.el?.ovBody?.querySelector(`[data-act="resRead"][data-i="${i}"]`);
    const { reward, bonus } = rewardAt(i);
    UI.showCardZoom(card, { from:source, returnFocus:source, hideNote:true, presentation:'expedition',
      footer:reward.taken !== null ? '' : rewardClaimHTML({ index:i, cardName:card.name, choice:!bonus, fits, zoom:true, label:bonus ? '领取附赠卡包' : '', actions:claimActions }) });
  });
  UI.act('resTake', data => take(Number(data.i)));
  UI.act('resBag', () => {
    if (!active()) return;
    dom.getElementById('cardZoom')?._closeCardZoom?.(true);
    bagSlots.showBackpack();
  });
  UI.act('resRetrySave', async () => { if (active()) { saved = await saveRunCheckpoint(saveGame); if (active()) render(); } });
  UI.act('resSkip', async () => {
    if (!active()) return;
    saved = await saveRunCheckpoint(saveGame);
    if (!active()) return false;
    if (!saved) { render(); return false; }
    return await done(record.taken !== null && record.bonus?.taken !== null, true) !== false;
  });
  };
  return commit(render);
}

  return { openResourcePick };
}
