import { uiText } from '../../ui/game-language.js';
/** @typedef {import("./battle.dom.types.js").BattleElement} BattleElement */
import { bindBattlePageAction } from './battle.page-activity.js';
import { readCardInstanceUid, cardInstanceUidKey } from '../../ui/card-instance-dom-identity.js';
import { battleConsumedLabel, consumedPileUids } from './battle.piles.view.js';
/* 由 battle.view.js 拆出（2026-09-22 六文件重构批5）：独立弹层渲染（renderDeckSelection / renderGrave / renderDeckPileView）。
 * 逐字搬迁；本片不 import 壳（壳→片单向）；viewApi 反取已改 battle.core 具名直引。 */
const SDT = window.SDT;
const UI = window.SDT.UI;
import { createBattleDecisionPresenter, bindBattleDecisionInspection } from './battle.decision-shell.js';
import { battlePileBodyHTML } from './battle.decision-content.js';
import { esc, escAttr, finiteNumber } from '../../core/shared.js';
import { BattleSession, commands, getSnapshot, getBattleLiveness, AFFIX_META, R, findEffectiveCard as findCard } from '../core/battle.core.js';
const readPresentationSnapshot = () => BattleSession.getPresentationSnapshot?.() ?? getSnapshot();
  const closeGrave = commands.closeGrave;
  const closeDeckView = commands.closeDeckView;
  const selectDeckCard = commands.selectDeckCard;
  const confirmDeck = commands.confirmDeck;
  const cancelDeck = commands.cancelDeck;
const showBattleDecision = createBattleDecisionPresenter({ UI, getSnapshot:readPresentationSnapshot, R });


  function renderDeckSelection(snapshot) {
    const { deckSelection } = snapshot;
    const selected = deckSelection.selected;
    const need = Math.min(deckSelection.need, deckSelection.cards.length);
    const excess = Math.max(0, selected.length - deckSelection.max);
    const ready = selected.length >= need && excess === 0;
    const selectedCount = selected.length + deckSelection.starterCount;
    const confirmText = excess > 0 ? uiText(`移出 ${excess} 张后开战`, `Remove ${excess} cards to start`)
      : ready ? uiText(`开始战斗（牌库 ${selectedCount} 张）`, `Start Battle (${selectedCount} cards)`)
        : uiText(`还需编入 ${need - selected.length} 张`, `Add ${need - selected.length} more cards`);
    const capacitySummary = deckSelection.max > deckSelection.need
      ? uiText(`已编入 · 上限 ${deckSelection.max} 张`, `Added · Limit ${deckSelection.max} cards`) : uiText('已编入', 'Added');
    const capacityBonus = deckSelection.max - R().bossDeckSize;
    const capacityRuleText = capacityBonus > 0 ? uiText(`「混沌之眼」让编组上限增加 ${capacityBonus} 张，可选择最多 ${deckSelection.max} 张。`,
      `Eye of Chaos adds ${capacityBonus} slots. Choose up to ${deckSelection.max} cards.`) : '';
    const isStartEquip = (card) => card && card.type === '装备' && /对战开始时/.test(String(card.desc || ''));
    const cardsHTML = deckSelection.cards.length
      ? deckSelection.cards.map((entry, index) => {
          // 「对战开始时」装备已并入套牌池（2026-09-16 定版）：编入即生效，挂角标提示
          const startEquip = isStartEquip(entry.card);
          return `
          <div class="battle-select-slot"><button type="button" class="bt-card${selected.includes(entry.uid) ? ' sel' : ''}" data-act="bossSel" data-uid="${escAttr(entry.uid)}"${typeof entry.uid === 'number' ? ' data-uid-kind="number"' : ''} aria-label="${uiText(`编入或移出 ${escAttr(entry.card.name)}`, `Add or remove ${escAttr(entry.card.name)}`)}" aria-pressed="${selected.includes(entry.uid)}" title="点击 编入/移出 牌库${startEquip ? '——「对战开始时」装备：编入即在本场开战自动生效' : ''}">
            ${SDT.Cards.cardHTML(entry.card, 'sm')}
            <span class="battle-card-action boss-selection-state">${selected.includes(entry.uid) ? uiText("已编入", "Added") : uiText("点击编入", "Add to Deck")}</span>
            ${startEquip ? uiText("<span class=\"boss-start-note\">开战自动装配 · 占装备栏</span>", "<span class=\"boss-start-note\">Equips at Battle Start · Takes an Equipment Slot</span>") : ''}
          </button><button type="button" class="battle-card-inspect" data-act="btDecisionInspect" data-i="${index}" aria-label="${uiText(`查看 ${escAttr(entry.card.name)} 详情`, `View ${escAttr(entry.card.name)} details`)}">${uiText("查看详情", "View Details")}</button></div>`;
        }).join('')
      : uiText("<p class=\"ov-empty\">背包中没有可编入牌库的卡牌</p>", "<p class=\"ov-empty\">No eligible cards in your backpack</p>");
    const boss = deckSelection.boss;
    const affix = boss && boss.affix ? AFFIX_META[boss.affix] : null;
    const mounted = /** @type {BattleElement} */ (UI.el.ovBody.querySelector('[data-decision-kind="formation"]'));
    const poolKey = JSON.stringify(deckSelection.cards.map(entry => [cardInstanceUidKey(entry.uid), entry.card]));
    if (mounted?._battleToken === snapshot.battleToken && mounted._formationPoolKey === poolKey) {
      for (const button of /** @type {NodeListOf<BattleElement>} */ (mounted.querySelectorAll('[data-act="bossSel"]'))) {
        const on = selected.includes(readCardInstanceUid(button.dataset));
        button.classList.toggle('sel', on);
        button.setAttribute('aria-pressed', String(on));
        button.querySelector('.boss-selection-state').textContent = on ? uiText("已编入", "Added") : uiText("点击编入", "Add to Deck");
      }
      /** @type {BattleElement} */ (mounted.querySelector('.boss-formation-progress strong')).innerHTML = `${selected.length}<small> / ${need}</small>`;
      mounted.querySelector('[data-formation-capacity]').textContent = capacitySummary;
      const capacityRule = /** @type {BattleElement} */ (mounted.querySelector('[data-formation-capacity-rule]'));
      capacityRule.textContent = capacityRuleText;
      capacityRule.hidden = !capacityRuleText;
      const confirm = /** @type {HTMLButtonElement} */ (mounted.querySelector('[data-act="bossGo"]'));
      confirm.disabled = !ready;
      confirm.textContent = confirmText;
      return;
    }
    showBattleDecision(uiText("[[icon:demon]] 首脑战 · 编组牌库", "[[icon:demon]] Boss Battle · Build Your Deck"), `
      <div class="ov-stats boss-formation-summary"><div><span class="boss-formation-kicker">${uiText("本局首脑", "Boss")}</span><b>${esc(boss && boss.name || '???')}</b><span>${boss ? uiText(`攻击 ${finiteNumber(boss.atk) ?? '—'} · 生命 ${finiteNumber(boss.maxHp || boss.hp) ?? '—'}`, `ATK ${finiteNumber(boss.atk) ?? '—'} · HP ${finiteNumber(boss.maxHp || boss.hp) ?? '—'}`) : uiText("属性未知", "Stats Unknown")}</span></div><div class="boss-formation-progress"><strong>${selected.length}<small> / ${need}</small></strong><span data-formation-capacity>${capacitySummary}</span></div></div>
      ${affix ? `<p class="boss-formation-affix"><b>${affix.icon} ${esc(affix.name)}</b><span>${esc(affix.desc)}</span></p>` : ''}
      <p class="boss-formation-instruction">${uiText(`选入招式、装备或能力卡。本场已固定编入 ${deckSelection.starterCount} 张初始攻击。`, `Choose move, equipment or ability cards. This battle includes ${deckSelection.starterCount} Starter Attacks.`)}</p>
      ${deckSelection.cards.length < deckSelection.need ? `<p class="ov-note">${uiText(`背包中有 ${deckSelection.cards.length} 张可选卡牌，全部编入即可开战。`, `There are ${deckSelection.cards.length} eligible cards in your backpack. Add them all to start.`)}</p>` : ''}
      <details class="boss-formation-rules"><summary>${uiText("编组与抽牌规则", "Deck and Draw Rules")}</summary><p>${uiText(`开局抽 ${R().battleStartDraw} 张牌。每回合抽 ${R().battleTurnDraw} 张牌，有 ${R().battleEnergy} 点基础能量。`, `Draw ${R().battleStartDraw} cards at battle start. Each turn, draw ${R().battleTurnDraw} cards and gain ${R().battleEnergy} base energy.`)}</p><p>${uiText("编入带「对战开始时」效果的装备，开战时会自动装配、触发效果并消耗卡牌。初始攻击不足时由本场补给，无需占用背包格。", "Equipment with battle-start effects is equipped and consumed at battle start. Any missing Starter Attacks are supplied for this battle without using backpack slots.")}</p><p data-formation-capacity-rule ${capacityRuleText ? '' : 'hidden'}>${capacityRuleText}</p></details>
      <h3 class="set-h">${uiText("携带卡牌", "Carried Cards")} <span class="bs-count">${uiText("点击编入 / 再点移出", "Click to add or remove")}</span></h3>
      <div class="bt-hand boss-formation-grid" data-selection-scroll>${cardsHTML}</div>
      <div class="ov-btns">
        <button class="ov-btn ok" data-act="bossGo" ${ready ? '' : 'disabled'}>${ready ? '[[icon:swords]] ' : ''}${confirmText}</button>
        <button class="ov-btn" data-act="bossCancel" data-cancel="default">${uiText("↩ 放弃挑战", "↩ Leave Challenge")}</button>
      </div>`, true, snapshot);
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'bossSel', data => selectDeckCard(readCardInstanceUid(data)));
    bindBattleDecisionInspection({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot, cards:deckSelection.cards.map(entry => entry.card) });
    const formation = /** @type {BattleElement} */ (UI.el.ovBody.querySelector('[data-decision-kind="formation"]'));
    if (formation) formation._formationPoolKey = poolKey;
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'bossGo', confirmDeck);
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'bossCancel', cancelDeck);
    UI.refresh(SDT.game);
  }

  function renderGrave(snapshot) {
    const uids = consumedPileUids(snapshot);
    const cards = (typeof BattleSession.findEffectiveCards === 'function'
      ? BattleSession.findEffectiveCards(uids) : uids.map(findCard)).filter(Boolean);
    const { html, stacks } = battlePileBodyHTML({ cards, cardHTML:SDT.Cards.cardHTML, kind:'grave', isBoss:!!snapshot.opts.isBoss });
    showBattleDecision(`[[icon:consumed-pile]] ${battleConsumedLabel()}`, html, true, snapshot);
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btGraveBack', closeGrave);
    bindBattleDecisionInspection({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, cards:stacks.map(stack => stack.card), snapshot });
    UI.refresh(SDT.game);
  }

  // 两种战斗共用只读牌库网格；展示排序与实际抽牌顺序分离。
  function renderDeckPileView(snapshot) {
    const cards = (typeof BattleSession.findEffectiveCards === 'function'
      ? BattleSession.findEffectiveCards(snapshot.drawPile) : snapshot.drawPile.map(findCard)).filter(Boolean);
    const { html, stacks } = battlePileBodyHTML({ cards, cardHTML:SDT.Cards.cardHTML, kind:'deck', isBoss:!!snapshot.opts.isBoss });
    showBattleDecision(uiText("[[icon:draw-pile]] 牌库", "[[icon:draw-pile]] Draw Pile"), html, true, snapshot);
    bindBattlePageAction({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, snapshot }, 'btDeckBack', closeDeckView);
    bindBattleDecisionInspection({ UI, getSnapshot:readPresentationSnapshot, getBattleLiveness, cards:stacks.map(stack => stack.card), snapshot });
    UI.refresh(SDT.game);
  }

export { renderDeckSelection, renderGrave, renderDeckPileView, showBattleDecision };
