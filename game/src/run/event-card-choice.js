import { esc } from '../core/shared.js';
import { uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';
import { eventChoiceRewardAt, nodeActionBinding } from './node-reward-state.js';
import { setBagReturnHook } from '../hub/bag-return-hook.js';
import { bagSlots } from '../hub/game.bag.bridge.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { createEventCommands } from './event-commands.js';
import { patchRewardScene, rewardCardUnitHTML, rewardClaimHTML, rewardExitHTML, rewardSceneHTML, captureRewardActionFocus, restoreRewardActionFocus } from '../ui/reward-scene-view.js';
import { captureOverlayReturnState, restoreOverlayReturnState } from '../ui/overlay-return-state.js';
import { captureOverlayPage } from '../ui/overlay-page.js';

const PRESENTATIONS = {
  'ev19-potions': {
    title:'药水商贩', asset:'scene-event-potions', paidCoins:0,
    sub:'从随机药水中免费选择 1 瓶，或支付 6 币全部买下。',
  },
  'ev19-quartermaster': {
    title:'军需转运站', asset:'scene-event-quartermaster', paidCoins:3,
    sub:'已支付 3 币转运费。从货位上的 3 件装备中选择 1 件。',
  },
  'ev26-blood-box': {
    title:'鲜血魔匣', asset:'scene-event-ev26-blood-box', paidCoins:0,
    sub:'可以用生命逐张购买，至少保留 1 点生命。',
  },
};

const BLOOD_PRICES = { 稀有:3, 史诗:4, 传说:5 };

// The reward record, paid coins, and received card share the existing run save.
// Only rendering callbacks remain in memory; reopening never draws or pays again.
export function createEventCardChoiceController({
  game, UI, SDT, saveGame, getActiveSlot, nodeShell, grantEventCard, consumeCurrentCell, captureContext, close, openFixedRewardsOnCell,
}) {
  let viewSequence = 0;
  let choiceZoomToken = null;
  const pendingSaves = new WeakSet();
  const presentationStates = new WeakMap();
  const persist = async () => await saveRunCheckpoint(saveGame);
  const capturePage = () => {
    const page = captureOverlayPage(UI);
    const mayClear = page.hidden || page.closing;
    return () => page.matches({ allowCleared:mayClear });
  };
  const commands = createEventCommands({ state:game, grantCard:grantEventCard });
  const closeChoiceZoom = () => {
    // 引用卡往返会重建特写 DOM；按当前详情动作的归属关闭，不持有旧节点。
    const zoom = document.getElementById('cardZoom');
    const owner = zoom?.querySelector('.cz-foot [data-act="eventCardPick"][data-choice-view]');
    if (choiceZoomToken !== null && /** @type {HTMLElement} */ (owner)?.dataset.choiceView === choiceZoomToken) /** @type {HTMLElement & {_closeCardZoom?: (immediate?: boolean) => void}} */ (zoom)._closeCardZoom?.(true);
    choiceZoomToken = null;
  };
  function renderSaveRetry(record, current = captureContext()) {
    if (!current()) return false;
    const key = `${game.layerIdx},${game.trackPos}`;
    if (game.nodeRewards?.[key] !== record || !pendingSaves.has(record)) return false;
    closeChoiceZoom();
    const token = ++viewSequence;
    game.state = 'modal';
    nodeShell({ tone:'event', asset:PRESENTATIONS[record.eventId].asset, icon:'[[icon:cards]]', title:'已领取，尚未保存',
      sub:'卡牌已在当前背包中，选择已完成。重试只保存进度，不会再次发牌。',
      body:`<p class="reward-notice" role="status">${uiText("保存未成功，请在刷新或关闭游戏前重试。", "Could not save. Retry before refreshing or closing the game.")}</p><button type="button" class="ov-btn ok" data-act="eventCardSaveRetry">${uiText("重试保存并返回地图", "Retry Save and Return to Map")}</button>` });
    const pageSnapshot = captureOverlayPage(UI), page = pageSnapshot.root;
    const binding = nodeActionBinding(game, UI, 'eventCardSaveRetry');
    const active = () => current() && token === viewSequence && binding() && game.nodeRewards?.[key] === record
      && pageSnapshot.matches({ includeRevision:false, includeRoot:!!page });
    setBagReturnHook(commit => {
      if (!current() || game.nodeRewards?.[key] !== record || !pendingSaves.has(record)) return false;
      return commit(() => renderSaveRetry(record, current));
    });
    const retry = async () => {
      if (!active()) return false;
      const saved = await persist();
      if (saved) pendingSaves.delete(record);
      if (!active()) return false;
      if (!saved) return renderSaveRetry(record, current);
      return record.taken === null ? render(record, current) : await close() !== false;
    };
    UI.act('eventCardSaveRetry', retry);
    UI.act('eventExit', retry);
    UI.refresh(game);
    return true;
  }
  function render(record, current = captureContext(), notice = '', selectedIndex = null) {
    if (!current()) return false;
    const key = `${game.layerIdx},${game.trackPos}`;
    if (game.nodeRewards?.[key] !== record || record.taken !== null) return false;
    closeChoiceZoom();
    const viewToken = String(++viewSequence);
    const spec = PRESENTATIONS[record.eventId];
    const blood = record.eventId === 'ev26-blood-box';
    const buyAll = record.eventId === 'ev19-potions' && record.eventRules === 2 && record.cardIds.length > 1;
    const cards = record.cardIds.map(id => SDT.Cards.all().find(card => card.id === id));
    const capacity = game.bagCapacityText?.() || `${game.usedSlots?.() ?? 0}/${game.bagCap?.() ?? SDT.Base.bagCap()} 格`;
    const fits = card => card.id === 'tt2-apollo' || game.canReceiveCard(card);
    const cardFits = cards.map(card => !!card && fits(card));
    const noFit = !cardFits.some(Boolean);
    const claimActions = { pick:'eventCardPick', take:'eventCardPick', organize:'eventCardPick' };
    const claimHTML = (index, zoom = false, canFit = fits(cards[index])) => {
      const cost = blood ? BLOOD_PRICES[cards[index].rarity] : 0;
      if (blood && record.bought.includes(index)) return `<span class="reward-capacity-note">${uiText("已购买", "Purchased")}</span>`;
      if (blood && !cost) return `<span class="reward-capacity-note">${uiText("暂不可购买", "Unavailable")}</span>`;
      if (blood && game.hp <= cost) return `<span class="reward-capacity-note">${uiText(`需 ${cost} 生命 · 生命不足`, `Requires ${cost} HP. Not enough HP.`)}</span>`;
      const html = rewardClaimHTML({ index, cardName:cards[index].name, choice:!blood, fits:canFit, zoom,
        ...(blood ? { label:uiText(`消耗 ${cost} 生命购买`, `Buy for ${cost} HP`) } : {}), actions:claimActions });
      const claim = zoom ? html.replace('data-cancel="false"', `data-cancel="false" data-choice-view="${viewToken}"`) : html;
      return blood && !canFit ? `<span class="reward-capacity-note">${uiText(`消耗 ${cost} 生命`, `Costs ${cost} HP`)}</span>${claim}` : claim;
    };
    const previousBody = UI.el?.ovBody, previousPage = previousBody?.querySelector('.event-reward-scene');
    const presentation = previousPage ? captureOverlayReturnState(previousPage) : presentationStates.get(record);
    const focus = captureRewardActionFocus(previousPage, { intent:Number.isInteger(selectedIndex)
      ? { action:'eventCardPick', index:String(selectedIndex) } : null });
    game.state = 'modal';
    const html = rewardSceneHTML({ className:'reward-v14 event-reward-scene reward-standalone-picker',
      title:blood ? '购买法匣卡牌' : '选择 1 张', source:spec.title,
      rule:record.eventId === 'ev19-potions' && !buyAll ? '选择 1 瓶随机药水。' : spec.sub, count:cards.length,
      cards:cards.map((card, index) => card ? rewardCardUnitHTML({ card, face:SDT.Cards.cardHTML(card), index, readAction:'eventCardRead',
        action:claimHTML(index, false, cardFits[index]) + (!cardFits[index] ? `<span class="reward-capacity-note">${uiText("当前放不下", "No room in backpack")}</span>` : '') })
        : `<p class="reward-notice">${uiText("这张候选卡暂时不可用，奖励已保留。", "This option is unavailable. The reward was kept.")}</p>`).join(''),
      actions:rewardExitHTML('eventCardReturn', '返回地图') + (buyAll
        ? `<button type="button" class="ov-btn ok" data-act="eventCardBuyAll" ${game.coins >= 6 ? '' : 'disabled'}>[[icon:coin]] 支付 6 币全部买下</button>` : ''),
      footer:`<span class="reward-capacity">[[icon:bag]] ${esc(capacity)}</span>
        <button type="button" class="reward-bag" data-act="eventCardBag">${uiText("整理背包", "Organize Backpack")}</button>
        <span class="reward-notice">${uiText("当前节点可整理后继续选择；前往下一节点后未领候选作废。", "Make room here and return to choose. Moving to the next location forfeits unclaimed cards. ")}${blood ? '' : uiText("单独领取后其余放弃。", "Claiming one forfeits the other choices. ")}${record.paidCoins ? uiText("已付转运费不退。", "Paid fees are nonrefundable.") : ''}</span>`,
      warning:`<p class="reward-notice" data-event-capacity role="status" aria-live="polite">${esc(notice || (noFit ? uiText("当前候选都放不下，请先整理背包，返回后可继续选择。", "None of these cards fit. Make room in your backpack, then return to choose.") : ''))}</p>`,
    });
    if (!previousPage || UI.el?.overlay?.hidden || !patchRewardScene(previousBody, SDT.Icons.rich(html))) UI.showOverlay('', html, 'page');
    setBagReturnHook(commit => {
      if (!current() || game.nodeRewards?.[key] !== record || record.taken !== null) return false;
      return commit(() => render(record, current, '', selectedIndex));
    });
    const pageSnapshot = captureOverlayPage(UI), page = pageSnapshot.root;
    const binding = nodeActionBinding(game, UI, 'eventCardReturn');
    let saving = false;
    const active = () => !saving && current() && binding() && game.nodeRewards?.[key] === record && record.taken === null
      && pageSnapshot.matches({ includeRevision:false, includeRoot:!!page });
    const rememberPresentation = (target = null) => presentationStates.set(record, captureOverlayReturnState(page, target));
    const returnToMap = () => { if (active()) { closeChoiceZoom(); rememberPresentation(); return close(); } };
    UI.act('eventExit', returnToMap);
    UI.act('eventCardBag', () => { if (active()) { closeChoiceZoom(); rememberPresentation(); bagSlots.showBackpack(); } });
    UI.act('eventCardReturn', returnToMap);
    UI.act('eventCardRead', data => {
      if (!active()) return false;
      const index = Number(data.i), card = cards[index];
      if (!Number.isInteger(index) || !card) return false;
      const source = page?.querySelector(`[data-act="eventCardRead"][data-i="${index}"]`);
      UI.showCardZoom(card, { from:source, returnFocus:source, hideNote:true, presentation:'expedition', footer:claimHTML(index, true) });
      choiceZoomToken = viewToken;
      return true;
    });
    const choiceCurrent = () => !saving && current() && String(viewSequence) === viewToken
      && game.nodeRewards?.[key] === record && record.taken === null;
    const handoff = (rewardCards, index, cost = 0) => {
      if (!choiceCurrent() || game.coins < cost) return false;
      if (typeof openFixedRewardsOnCell !== 'function' || typeof SDT.Chests?.restore !== 'function' || typeof SDT.Chests?.serialize !== 'function') {
        render(record, current, '领奖页暂未就绪，候选已保留，请稍后重试。');
        return false;
      }
      const visited = game.visited || (game.visited = {});
      const hadVisited = Object.prototype.hasOwnProperty.call(visited, key), previousVisited = visited[key];
      let beforeReward = null;
      try { beforeReward = SDT.Chests.serialize(game); } catch { /* 下方独立核对接收结果。 */ }
      record.taken = index;
      if (cost) game.coins -= cost;
      consumeCurrentCell();
      let opened = false;
      try { opened = openFixedRewardsOnCell(rewardCards, spec.title) === true; }
      catch { /* 保留已建立的待领奖励。 */ }
      let pending = null;
      try { pending = SDT.Chests.serialize(game); } catch { /* 没有可核对的待领奖励。 */ }
      const adopted = pending && pending.seed === game.seed && pending.layerIdx === game.layerIdx
        && pending.trackPos === game.trackPos && pending.current?.cards?.[0]?.id === rewardCards[0].id
        && JSON.stringify(pending) !== JSON.stringify(beforeReward);
      if (opened || adopted) { setBagReturnHook(null); return true; }
      record.taken = null;
      if (cost) game.coins += cost;
      if (game.visited === visited) {
        if (hadVisited) visited[key] = previousVisited;
        else delete visited[key];
      }
      if (current()) render(record, current, '领奖页未能打开，请重试。');
      return false;
    };
    UI.act('eventCardBuyAll', () => active() && buyAll && cards.every(Boolean) && handoff(cards, 0, 6));
    const pick = async index => {
      if (!choiceCurrent()) return false;
      const ownsPage = capturePage();
      const card = cards[index];
      if (!Number.isInteger(index) || !card) return false;
      closeChoiceZoom();
      if (!blood && card.id === 'tt2-apollo') return handoff([card], index);
      // 先预留选择，核心授予后再演出；日志/展示的同步回调不能重领。
      let granted;
      if (blood) {
        const cost = BLOOD_PRICES[card.rarity];
        if (!cost || game.hp <= cost || record.bought.includes(index)) return false;
        record.bought.push(index);
        game.hp -= cost;
        granted = commands.claimCard(card);
        if (!granted) { record.bought.pop(); game.hp += cost; }
        else if (record.bought.length === cards.length) record.taken = index;
      } else granted = commands.claimChoice({ record, key, index, card, current:choiceCurrent });
      if (!granted) {
        const message = UI.el?.ovBody?.querySelector('[data-event-capacity]');
        const notice = uiText(`「${card.name}」当前放不下，请整理背包后重试；本次候选已保留。`, `${displayCardName(card)} does not fit. Your choices are saved while you make room.`);
        if (message) message.textContent = notice;
        else render(record, current, notice, index);
        return false;
      }
      consumeCurrentCell();
      saving = true;
      const saved = await persist();
      saving = false;
      if (!saved) pendingSaves.add(record);
      if (!current() || !ownsPage()) return true;
      if (!saved) renderSaveRetry(record, current);
      else if (record.taken === null) render(record, current, '', index);
      else if (await close() === false) return true;
      try { UI.showCardReward(card); }
      catch (error) { console.warn('[event-choice] 卡牌已领取，演出未完成', error); }
      return true;
     };
    UI.act('eventCardPick', data => {
      if (!active() || (data.choiceView !== undefined && data.choiceView !== viewToken)) return false;
      const index = Number(data.i), card = cards[index];
      if (!Number.isInteger(index) || !card) return false;
      if (blood && (!BLOOD_PRICES[card.rarity] || game.hp <= BLOOD_PRICES[card.rarity] || record.bought.includes(index))) return false;
      if (!fits(card)) {
        closeChoiceZoom();
        rememberPresentation(page?.querySelector(`[data-act="eventCardPick"][data-i="${index}"]`));
        setBagReturnHook(null);
        bagSlots.organizeReward({ card, current:choiceCurrent,
          onReturn:() => choiceCurrent() ? render(record, current, '', index) : false,
          onClaim:() => choiceCurrent() ? pick(index) : false,
          onFullBag:() => {
            if (!choiceCurrent() || !render(record, current, '', index)) return false;
            presentationStates.set(record, captureOverlayReturnState(UI.el?.ovBody?.firstElementChild));
            return bagSlots.showBackpack();
          },
        });
        return false;
      }
      return pick(index);
    });
    UI.refresh(game);
    restoreRewardActionFocus(page, focus,
      { claimActions:['eventCardPick'], returnActions:['eventCardReturn', 'eventCardBag'] });
    restoreOverlayReturnState(page, presentation, { isCurrent:active });
    return true;
  }

  function resume() {
    const completed = game.nodeRewards?.[`${game.layerIdx},${game.trackPos}`];
    if (completed && pendingSaves.has(completed)) return renderSaveRetry(completed);
    const record = eventChoiceRewardAt(game);
    return record ? render(record) : false;
  }

  async function open(eventId, candidates) {
    if (resume()) return true;
    const spec = PRESENTATIONS[eventId];
    const cards = candidates.filter(Boolean);
    if (!spec || !cards.length) {
      UI.log('本次可用卡池为空，尚未领取奖励', 'warn');
      await close();
      return false;
    }
    game.nodeRewards ||= {};
    const key = `${game.layerIdx},${game.trackPos}`;
    if (game.nodeRewards[key]?.type === 'event-choice') return false;
    const eventRules = game.nodeRewards[key]?.eventRules;
    const record = game.nodeRewards[key] = {
      version:1, type:'event-choice', eventId, cardIds:cards.map(card => card.id), paidCoins:spec.paidCoins, taken:null,
      ...(eventRules ? { eventRules } : {}), ...(eventId === 'ev26-blood-box' ? { bought:[] } : {}),
    };
    consumeCurrentCell(); // 事件选项已确定；未领取候选仍由上方 resume 入口承接。
    game.state = 'modal';
    const current = captureContext(), ownsPage = capturePage();
    const saved = await persist();
    if (!current() || !ownsPage()) return false;
    const notice = saved === false && getActiveSlot()
      ? '候选已留在当前对局，但尚未保存成功。请检查存储状态，刷新前先重试保存。' : '';
    return render(record, current, notice);
  }

  return { open, resume };
}
