import { esc } from '../core/shared.js';
import { translateGameText, uiText } from '../ui/game-language.js';
import { containerRuleOf } from '../core/card-capacity.js';
import { canReplaceBagCard } from '../hub/game.bag.rules.js';
import { recodeSourceSnapshot, recodeSourceMatches } from './event-recode-candidates.js';
import { patchRewardScene, rewardCardUnitHTML, rewardClaimHTML, rewardExitHTML, rewardSceneHTML, captureRewardActionFocus, restoreRewardActionFocus } from '../ui/reward-scene-view.js';
import { captureOverlayReturnState, restoreOverlayReturnState } from '../ui/overlay-return-state.js';
import { createRoomCheckpoint } from '../ui/room-actions.js';

// 新分支继续使用事件节点的选项记录、骰子和结算；候选确定后不因暂离重抽。
export function createEventBranchChoiceController({
  game, UI, SDT, getCards, eventCommands, nodeEventAt, captureEventContext,
  eventPageBinding, setBagReturnHook, bagSlots, saveGame,
  drawEventCards, finishEventRoll, closeEventFlow, transformCandidates,
}) {
  const ordinary = card => ['古朴', '普通'].includes(card.rarity) && !card.cls;
  const pool = types => getCards().all().filter(card => types.includes(card.type) && getCards().isRandomObtainable(card));
  const matchesTrade = (card, entry) => card.rarity === entry.card.rarity && card.id !== entry.card.id && card.name !== entry.card.name;
  const stock = (kind, entry) => kind === 'recode' ? transformCandidates(entry.card)
    : pool(['装备']).filter(card => matchesTrade(card, entry));
  const canOffer = (kind, entry) => !entry.safe && !entry.stored && !entry.pouchOf && !(entry.heroRoadBattles > 0)
    && !entry.card?.hero && !containerRuleOf(entry.card)
    && (kind === 'recode' ? ['武术', '法术', '装备'].includes(entry.card?.type) : entry.card?.type === '装备');
  const currentStock = (kind, entry) => game.ownedCards.includes(entry) && canOffer(kind, entry) ? stock(kind, entry) : [];
  const sources = kind => {
    const offered = game.ownedCards.filter(entry => canOffer(kind, entry));
    if (!offered.length) return offered;
    if (kind === 'recode') return offered.filter(entry => transformCandidates(entry.card).length);
    const equipment = pool(['装备']);
    return offered.filter(entry => equipment.some(card => matchesTrade(card, entry)));
  };
  const capacity = (entry, card) => canReplaceBagCard(game, game.ownedCards.indexOf(entry), card, {
    usedSlots:() => game.usedSlots(), bagCap:() => game.bagCap(), baseCap:() => SDT.Base.bagCap(),
  });
  const titleOf = kind => ({ equipment:'咬人宝箱', arrows:'哨塔报道', purchase:'抽卡盲盒', recode:'改装台', trade:'军需转运站' })[kind];
  let viewSequence = 0, zoomToken = null;
  const presentations = new WeakMap();
  const closeBranchZoom = () => {
    const zoom = document.getElementById('cardZoom');
    const owner = /** @type {HTMLElement} */ (zoom?.querySelector('.cz-foot [data-branch-view]'));
    if (zoomToken !== null && owner?.dataset.branchView === zoomToken)
      /** @type {HTMLElement & {_closeCardZoom?: (immediate?: boolean) => void}} */ (zoom)._closeCardZoom?.(true);
    zoomToken = null;
  };

  async function choose(kind, candidates, source = null) {
    const owner = nodeEventAt(game), current = captureEventContext();
    if (!owner || owner.settled) return false;
    if (!owner.branchPick) owner.branchPick = {
      kind, cardIds:candidates.map(card => card.id), source:source ? recodeSourceSnapshot(source) : null,
    };
    const record = owner.branchPick;
    if (record.kind !== kind) return false;
    let saving = false, presentation = presentations.get(record) || null;
    const continueAfterSave = (paint, settled = false) => {
      const checkpoint = createRoomCheckpoint({ UI, save:saveGame, pageRequired:false,
        isCurrent:() => current() && nodeEventAt(game) === owner && owner.branchPick === record
          && !!owner.settled === settled,
        complete:(_current, commit) => commit(paint),
        renderRetry:({ saved, run, isCurrent:retryCurrent }) => {
          closeBranchZoom();
          setBagReturnHook(null);
          game.state = 'modal';
          UI.showOverlay(translateGameText(titleOf(kind)), `<section class="event-branch-retry"><p class="reward-notice" role="status">${saved
            ? '事件进度已保存，结果页面尚未恢复。重试只继续显示，不会再次扣费或发牌。'
            : '事件选择与当前结算结果已保留，进度尚未保存，请重试。'}</p><button type="button" class="ov-btn ok" data-act="eventBranchRetry">${saved ? '继续显示结果' : '保存并继续'}</button></section>`, 'page');
          UI.act('eventBranchRetry', () => retryCurrent() ? run() : false);
        },
      });
      return checkpoint.run();
    };
    const render = (notice = '', selectedIndex = null) => {
      if (!current() || nodeEventAt(game) !== owner || owner.settled) return;
      closeBranchZoom();
      const viewToken = String(++viewSequence);
      const catalog = getCards();
      const available = catalog.all();
      const cards = record.cardIds.map(id => available.find(card => card.id === id));
      const price = kind === 'purchase' ? 2 : kind === 'recode' ? 3 : 0;
      const entry = record.source ? game.ownedCards.find(item => item.uid === record.source.uid) : null;
      const sourceValid = !record.source || (recodeSourceMatches(entry, record.source) && currentStock(kind, entry).length > 0);
      const fits = card => !record.source ? game.canReceiveCard(card) : !sourceValid || capacity(entry, card);
      const label = record.source ? price ? `支付 ${price} 币更换` : '确认更换' : price ? `支付 ${price} 币购买` : '领取此牌';
      const claimHTML = (index, fitsCard, zoom = false) => {
        const html = rewardClaimHTML({ index, cardName:cards[index].name, choice:true, fits:fitsCard,
          disabled:fitsCard && (!sourceValid || price > (game.coins || 0)), zoom, label,
          actions:{ pick:'eventBranchPick', organize:'eventBranchPick' } });
        return zoom ? html.replace('data-cancel="false"', `data-cancel="false" data-branch-view="${viewToken}"`) : html;
      };
      const previousBody = UI.el?.ovBody, previousPage = previousBody?.querySelector('.event-branch-reward');
      if (previousPage) {
        presentation = captureOverlayReturnState(previousPage);
        presentations.set(record, presentation);
      }
      const focus = captureRewardActionFocus(previousPage, { intent:Number.isInteger(selectedIndex)
        ? { action:'eventBranchPick', index:String(selectedIndex) } : null });
      game.state = 'modal';
      const html = rewardSceneHTML({ className:'reward-v14 event-branch-reward reward-standalone-picker',
        title:'选择 1 张', source:titleOf(kind), count:cards.length,
        rule:record.source ? uiText(`以「${esc(record.source.name)}」换取一张同类型、同稀有度的卡牌${price ? '，确认时支付 3 币' : ''}。原卡在确认前保留。`, `Exchange ${esc(translateGameText(record.source.name))} for a card of the same type and rarity${price ? ` for ${price} Gold` : ''}. You keep the original until you confirm.`)
          : price ? '这张招式售价 2 币，可以先查看；确认购买时才扣币。' : `从以下 ${cards.length} 张卡中选择 1 张。`,
        cards:cards.map((card, index) => {
          if (!card) return `<p class="reward-notice">${uiText("该候选暂不可用，选择已保留。", "This option is unavailable. Your choice was kept.")}</p>`;
          const fitsCard = fits(card);
          return rewardCardUnitHTML({ card, face:catalog.cardHTML(card), index, readAction:'eventBranchRead',
            action:claimHTML(index, fitsCard) + (!fitsCard ? `<span class="reward-capacity-note">${uiText("当前放不下", "No room in backpack")}</span>` : '') });
        }).join(''),
        actions:rewardExitHTML('eventExit', '返回地图'),
        footer:`<span class="reward-capacity">[[icon:bag]] ${esc(game.bagCapacityText?.() || `${game.usedSlots()}/${game.bagCap()} 格`)}</span><button type="button" class="reward-bag" data-act="eventBranchBag">${uiText("整理背包", "Organize Backpack")}</button><button type="button" class="reward-bag danger" data-act="eventBranchLeave">${uiText("放弃并离开", "Leave Without Claiming")}</button>`,
        warning:`<p class="reward-notice" role="status" aria-live="polite">${esc(notice || (!sourceValid ? uiText("原卡已变化，请放弃本次更换。", "The original card has changed. Leave this exchange.") : price > (game.coins || 0) ? uiText(`需要 ${price} 币，当前货币不足，尚未扣费。`, `Requires ${price} Gold. You do not have enough and have not been charged.`) : ''))}</p>`,
      });
      if (!previousPage || UI.el?.overlay?.hidden || !patchRewardScene(previousBody, SDT.Icons.rich(html))) UI.showOverlay('', html, 'page');
      setBagReturnHook(commit => {
        if (!current() || nodeEventAt(game) !== owner || owner.settled) return false;
        return commit(() => render());
      });
      const page = UI.el?.ovBody?.firstElementChild;
      const binding = eventPageBinding('eventExit', current);
      const active = () => binding() && String(viewSequence) === viewToken && nodeEventAt(game) === owner
        && !owner.settled && owner.branchPick === record && (!page || UI.el?.ovBody?.firstElementChild === page);
      const rememberPresentation = (target = null) => {
        presentation = captureOverlayReturnState(page, target);
        presentations.set(record, presentation);
      };
      UI.act('eventBranchRead', data => {
        const index = Number(data.i), card = cards[index];
        if (saving || !active() || !Number.isInteger(index) || !card) return false;
        const source = page?.querySelector(`[data-act="eventBranchRead"][data-i="${index}"]`);
        UI.showCardZoom(card, { from:source, returnFocus:source, hideNote:true, presentation:'expedition', footer:claimHTML(index, fits(card), true) });
        zoomToken = viewToken;
      });
      UI.act('eventExit', () => { if (!saving && active()) { closeBranchZoom(); rememberPresentation(); return closeEventFlow(); } });
      UI.act('eventBranchBag', () => {
        if (!saving && active()) { closeBranchZoom(); rememberPresentation(); return bagSlots.showBackpack(); }
      });
      UI.act('eventBranchLeave', () => {
        if (!saving && active()) { closeBranchZoom(); return finishEventRoll(() => { game.state = 'idle'; }); }
      });
      const pick = async index => {
        const card = cards[index];
        if (saving || !active() || !card || owner.settled || owner.branchPick !== record) return false;
        if (price > (game.coins || 0)) { render('货币不足，尚未扣费。'); return false; }
        if (record.source && (!recodeSourceMatches(entry, record.source)
          || !currentStock(kind, entry).some(candidate => candidate.id === card.id))) {
          render('原卡或候选条件已变化，尚未更换或扣费。'); return false;
        }
        if (record.source && !capacity(entry, card)) { render('更换后背包放不下，请先整理背包。'); return false; }
        saving = true;
        try {
          const completed = await finishEventRoll(() => {
            if (price > (game.coins || 0)) return false;
            if (record.source) {
              if (!capacity(entry, card) || !eventCommands.recode([entry], [card], [record.source], item => stock(kind, { card:item }))) return false;
              game.coins -= price;
            } else {
              if (!game.canReceiveCard(card)) return false;
              game.coins -= price;
              if (!eventCommands.claimCard(card)) { game.coins += price; return false; }
            }
            game.state = 'idle';
            return true;
          });
          if (!completed) render('本次领取或更换尚未完成，候选与原卡保留。');
          else if (current()) {
            // Acceptance is not a persistence receipt. Retry only this checkpoint and presentation.
            await continueAfterSave(() => {
              setBagReturnHook(null);
              game.state = 'idle';
              UI.hideOverlay();
              UI.refresh(game);
              UI.showCardReward(card);
              return true;
            }, true);
          }
          return completed;
        } finally { saving = false; }
      };
      UI.act('eventBranchPick', data => {
        const index = Number(data.i), card = cards[index];
        if (saving || !active() || !Number.isInteger(index) || !card || (data.branchView !== undefined && data.branchView !== viewToken)) return false;
        closeBranchZoom();
        if (sourceValid && !fits(card)) {
          rememberPresentation(page?.querySelector(`[data-act="eventBranchPick"][data-i="${index}"]`));
          render('请先腾出背包位置，候选、原卡和货币仍保留。', index);
          bagSlots.showBackpack();
          return;
        }
        return pick(index);
      });
      UI.refresh(game);
      restoreOverlayReturnState(page, presentation, { isCurrent:active });
      restoreRewardActionFocus(page, focus,
        { claimActions:['eventBranchPick'], returnActions:['eventExit', 'eventBranchBag'] });
    };
    return continueAfterSave(() => render());
  }

  function open(kind) {
    const owner = nodeEventAt(game);
    if (!owner || owner.settled) return false;
    if (owner?.branchPick) return choose(kind, []);
    if (kind === 'trade' || kind === 'recode') {
      const eligible = sources(kind), current = captureEventContext();
      if (!eligible.length) { UI.log('没有可交换的随身卡牌，原物资未消耗。', 'warn'); closeEventFlow(); return false; }
      let selected = false, presentation = presentations.get(owner) || null;
      const render = (available = eligible) => {
        if (selected || !current() || nodeEventAt(game) !== owner) return;
        closeBranchZoom();
        const viewToken = String(++viewSequence);
        const previousBody = UI.el?.ovBody, previousPage = previousBody?.querySelector('.event-branch-source');
        if (previousPage) {
          presentation = captureOverlayReturnState(previousPage);
          presentations.set(owner, presentation);
        }
        const focus = captureRewardActionFocus(previousPage);
        const availableEntries = new Set(available);
        const claimHTML = (index, disabled, zoom = false) => {
          const html = rewardClaimHTML({ index, cardName:eligible[index].card.name, label:'选择这张', zoom,
            disabled, actions:{ take:'eventBranchSource' } });
          return zoom ? html.replace('data-cancel="false"', `data-cancel="false" data-branch-view="${viewToken}"`) : html;
        };
        game.state = 'modal';
        const html = rewardSceneHTML({ className:'reward-v14 event-branch-source reward-standalone-picker',
          title:'选择原卡', source:titleOf(kind), count:eligible.length,
          rule:kind === 'recode' ? '先选一张招式或装备，投骰抽出最多三张同类型、同稀有度的候选。确认更换时支付 3 币。'
            : '选择一件随身装备，换取最多三件同稀有度候选中的一件。安全格、容器与已收纳装备不参与交换。',
          cards:eligible.map((entry, index) => rewardCardUnitHTML({ card:entry.card, face:getCards().cardHTML(entry.card), index,
            readAction:'eventBranchSourceRead', action:claimHTML(index, !availableEntries.has(entry)) })).join(''),
          actions:rewardExitHTML('eventExit', '返回地图'),
          footer:`<span class="reward-notice">${uiText("选择原卡后投骰；原卡与货币在确认更换前保留。", "Choose a card and roll for options. You keep the original card and your gold until you confirm.")}</span><button type="button" class="reward-bag danger" data-act="eventBranchCancel">${uiText("放弃并离开", "Leave Without Claiming")}</button>`,
        });
        if (!previousPage || UI.el?.overlay?.hidden || !patchRewardScene(previousBody, SDT.Icons.rich(html))) UI.showOverlay('', html, 'page');
        setBagReturnHook(commit => {
          if (selected || !current() || nodeEventAt(game) !== owner || owner.settled) return false;
          return commit(() => render(sources(kind)));
        });
        const page = UI.el?.ovBody?.firstElementChild;
        const binding = eventPageBinding('eventBranchSource', current);
        const active = () => binding() && String(viewSequence) === viewToken && nodeEventAt(game) === owner
          && !owner?.settled && (!page || UI.el?.ovBody?.firstElementChild === page);
        UI.act('eventExit', () => {
          if (!selected && active()) {
            closeBranchZoom();
            presentation = captureOverlayReturnState(page);
            presentations.set(owner, presentation);
            return closeEventFlow();
          }
        });
        UI.act('eventBranchCancel', () => {
          if (!selected && active()) { closeBranchZoom(); return finishEventRoll(() => { game.state = 'idle'; }); }
        });
        UI.act('eventBranchSourceRead', data => {
          const index = Number(data.i), entry = eligible[index];
          if (selected || !active() || !Number.isInteger(index) || !entry) return false;
          const source = page?.querySelector(`[data-act="eventBranchSourceRead"][data-i="${index}"]`);
          UI.showCardZoom(entry.card, { from:source, returnFocus:source, hideNote:true, presentation:'expedition',
            footer:claimHTML(index, currentStock(kind, entry).length === 0, true) });
          zoomToken = viewToken;
        });
        UI.act('eventBranchSource', data => {
          if (selected || !active() || (data.branchView !== undefined && data.branchView !== viewToken)) return false;
          const index = Number(data.i), entry = eligible[index];
          if (!Number.isInteger(index) || !entry) return;
          const candidates = currentStock(kind, entry), count = Math.min(3, new Set(candidates.map(card => card.name)).size);
          if (!count) return;
          closeBranchZoom();
          selected = true;
          owner.branchSource = recodeSourceSnapshot(entry);
          drawEventCards(titleOf(kind), `branch-${kind}:${entry.uid}`, Array(count).fill(candidates), cards => choose(kind, cards, entry));
        });
        UI.refresh(game);
        restoreOverlayReturnState(page, presentation, { isCurrent:active });
        restoreRewardActionFocus(page, focus,
          { claimActions:['eventBranchSource'], returnActions:['eventExit', 'eventBranchCancel'] });
      };
      if (owner.branchSource) {
        const entry = eligible.find(item => recodeSourceMatches(item, owner.branchSource));
        if (!entry) { UI.log('原卡已变化，尚未更换或扣费。', 'warn'); closeEventFlow(); return false; }
        const candidates = stock(kind, entry), count = Math.min(3, new Set(candidates.map(card => card.name)).size);
        return drawEventCards(titleOf(kind), `branch-${kind}:${entry.uid}`, Array(count).fill(candidates), cards => choose(kind, cards, entry));
      }
      return render();
    }
    const candidates = kind === 'arrows' ? pool(['武术','法术','装备']).filter(card => /箭/.test(card.name) && card.rarity !== '职业' && !card.cls)
      : pool(kind === 'equipment' ? ['装备'] : ['武术','法术']).filter(ordinary);
    const count = Math.min(kind === 'arrows' ? 3 : 1, new Set(candidates.map(card => card.name)).size);
    if (!count) { UI.log('暂时没有符合条件的候选，尚未扣费。', 'warn'); closeEventFlow(); return false; }
    return drawEventCards(titleOf(kind), `branch-${kind}`, Array(count).fill(candidates), cards => choose(kind, cards));
  }
  return { open };
}
