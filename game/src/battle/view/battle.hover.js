import { uiText } from '../../ui/game-language.js';
import { battleText } from './battle-language.js';
/** @typedef {import("./battle.dom.types.js").BattleElement} BattleElement */
/* 由 battle.view.js 拆出（2026-09-22 六文件重构批5）：指向悬停效果预览（layers 与 aim 共用，故独立成片）。
 * 逐字搬迁；本片不 import 壳（壳→片单向）；viewApi 反取已改 battle.core 具名直引。 */
const SDT = window.SDT;
import { esc } from '../../core/shared.js';
import { battleEnemyName } from '../../core/enemy-portrait-presentation.js';
import { isFiniteResultError } from '../../core/finite-result.js';
import { cardRuleHint, previewAction } from './battle.preview.js';
import { commands, getSnapshot, Combat, getPreviewContext } from '../core/battle.core.js';
  // ---------- 指向悬停效果预览（松手前暗示打出结果；card = 指向中的卡） ----------
  function showFoePreview(el, idx, uid, card, interactionMode, hoverSnapshot = null, handRuleContext = null) {
    // 气泡每次都用同一时刻的当前快照/上下文重算，避免拖拽缓存与新 core 状态混用。
    if (interactionMode === 'click') {
      /** @type {NodeListOf<BattleElement>} */ (document.querySelectorAll('.bt-foe .bt-fpreview[data-preview-mode="click"]')).forEach(preview => {
        if (preview.parentElement !== el) preview.remove();
      });
    }
    const existing = /** @type {BattleElement} */ (el.querySelector('.bt-fpreview'));
    const previousMode = existing && existing.dataset.previewMode;
    if (existing) existing.remove();
    const snapshot = hoverSnapshot || getSnapshot();
    const foe = snapshot.foes[idx];
    const useCard = card || (snapshot.pendingTarget && snapshot.pendingTarget.card) || null;
    if (!foe || foe.dead || !useCard) return;
    const previewUid = uid ?? snapshot.pendingTarget?.uid;
    let context = getPreviewContext(previewUid, idx, handRuleContext);
    if (!context) return;
    // 仅普通手牌选靶复用真实提交检查；道具/技能/免费施放预览沿用自身上下文。
    const ordinaryHandTarget = previewUid != null
      && (interactionMode === 'click' || interactionMode === 'drag')
      && snapshot.hand?.some(entry => (typeof entry === 'object' ? entry?.uid : entry) === previewUid)
      && !context.isFreeCast && !snapshot.pendingItem && !snapshot.slamPending && !snapshot.dartPending;
    if (ordinaryHandTarget) {
      const availability = handRuleContext
        ? commands.getCardPlayAvailability(previewUid, idx, false, handRuleContext)
        : commands.getCardPlayAvailability(previewUid, idx);
      if (availability.status === 'rejected') context = {
        ...context, legal: false, illegalReason: availability.reason?.message || uiText("当前无法打出这张牌", "This card cannot be played right now"),
      };
    }
    let result;
    try {
      result = previewAction({ snapshot, action: { kind: 'play-card', uid: previewUid, targetIndex: idx }, cardContext: context });
    } catch (error) {
      if (!isFiniteResultError(error)) throw error;
      result = {
        legal: context.legal !== false,
        cost: +(context.effectiveCost ?? context.card?.cost ?? 0),
        damage: null,
        knownEffects: [],
        unknownEffects: [],
        reasons: [uiText("伤害数值超出可预览范围", "Damage exceeds the preview range")],
      };
    }
    const cost = uiText(`费${result.cost}`, `${result.cost} Energy`);
    const unknown = result.unknownEffects.map(battleText);
    let main, sub;
    if (result.legal && !result.damage && result.knownEffects?.length) {
      main = uiText("[[icon:question]] 卡牌效果", "[[icon:question]] Card Effects");
      const known = result.knownEffects.map(battleText).join(uiText('；', '; '));
      sub = [cost, uiText(`基础效果：${known}`, `Known Effects: ${known}`), ...unknown].join(' · ');
    } else if (!result.legal || !result.damage) {
      main = result.legal ? uiText("[[icon:question]] 伤害预览：无法精算", "[[icon:question]] Damage Preview: Estimate Unavailable") : uiText("[[icon:cross]] 当前无法打出", "[[icon:cross]] Cannot Play Right Now");
      const ruleHint = battleText(cardRuleHint(useCard, snapshot.mode));
      sub = [cost, result.reasons.map(battleText).join(' · ') || uiText("当前效果超出可证明范围", "The current effect cannot be predicted"), ruleHint].filter(Boolean).join(' · ');
    } else {
      const d = result.damage;
      const segments = d.hits.length > 1
        ? d.hits.map((hit, i) => {
          const hitTarget = snapshot.foes[d.targetIndexesByHit?.[i] ?? idx];
          const target = esc(hitTarget ? battleText(battleEnemyName(hitTarget)) : uiText('目标', 'Target'));
          return uiText(`${i + 1}段→${target} -${hit}`, `Hit ${i + 1} → ${target} −${hit}`);
        }).join(uiText('；', '; '))
        : '';
      const defeated = (d.defeatedTargetIndexes || []).map(index => snapshot.foes[index]).filter(Boolean).map(foe => battleText(battleEnemyName(foe)));
      const defeatedNames = [...new Set(defeated)].map(esc).join(uiText('、', ', '));
      const killSummary = defeated.length
        ? uiText(`，预计击败 ${defeated.length} 名：${defeatedNames}`, ` · Expected defeats: ${defeated.length} (${defeatedNames})`)
        : '';
      const damageType = battleText(Combat.TYPE_NAME[d.type]);
      const direct = uiText(`直接伤害：<b>${d.total}</b> 点${damageType}`, `Direct Damage: <b>${d.total}</b> ${damageType}`);
      main = `[[icon:${defeated.length ? 'skull' : 'bolt'}]] ${direct}${segments ? ` (${segments})` : ''}${killSummary}`;
      const details = [cost];
      if (d.blockedBy === 'aegis') details.push(uiText("元素庇幕完全减免", "Elemental Ward blocks all damage"));
      if (d.blockedBy === 'protected') details.push(uiText("存活护卫者庇护，伤害偏转", "A surviving guard intercepts the damage"));
      if (d.shieldBefore !== d.shieldAfter) details.push(`${uiText('护盾', 'Shield')} ${d.shieldBefore}→${d.shieldAfter}`);
      if (d.armorBefore !== d.armorAfter) details.push(`${uiText('护甲', 'Armor')} ${d.armorBefore}→${d.armorAfter}`);
      if (d.dodgeBefore !== d.dodgeAfter) details.push(`${uiText('闪避', 'Dodge')} ${d.dodgeBefore}→${d.dodgeAfter}`);
      if (new Set(d.targetIndexesByHit || [idx]).size > 1) details.push(uiText("目标倒下后按战场顺序转向首个存活敌人", "After a target falls, redirect to the first surviving enemy in battlefield order"));
      details.push(...d.notes.map(battleText), ...unknown);
      sub = [...new Set(details)].join(' · ') || uiText("无伤害修正", "No damage modifiers");
    }
    const div = document.createElement('div');
    div.className = 'bt-fpreview';
    div.dataset.previewMode = interactionMode || 'drag';
    const tip = !result.legal ? uiText("先解决出牌条件", "Meet the card’s play requirements first") : interactionMode === 'click' ? uiText("点击该敌人打出", "Select this enemy to play the card") : uiText("松手打出", "Release to play");
    div.innerHTML = `<b>${main}</b><span>${esc(sub)}</span><span class="bt-fpreview-tip">—— ${tip} ——</span>`;
    el.appendChild(div);
    if (result.legal && interactionMode !== 'click' && previousMode !== interactionMode) SDT.Sound.sfx('hover');
  }
  function clearFoePreview(el) {
    const p = /** @type {BattleElement} */ (el.querySelector('.bt-fpreview'));
    if (p) p.remove();
  }

  let thoughtBubbleTimer = 0;
  function showThoughtBubble(reason, persist = false) {
    reason = battleText(reason);
    const stage = /** @type {BattleElement} */ (document.querySelector('#overlay .battle-stage'));
    const speaker = stage && /** @type {BattleElement} */ (stage.querySelector('#btSelf'));
    if (!stage || !speaker || !reason) return;
    const current = /** @type {BattleElement} */ (speaker.querySelector('.bt-thought-bubble'));
    if (current?.dataset.reason === reason) {
      clearTimeout(thoughtBubbleTimer);
      thoughtBubbleTimer = persist ? 0 : setTimeout(clearThoughtBubble, 1500);
      return;
    }
    clearThoughtBubble();
    const bubble = document.createElement('div');
    bubble.className = 'bt-thought-bubble';
    bubble.dataset.reason = reason;
    bubble.textContent = reason;
    speaker.appendChild(bubble);
    thoughtBubbleTimer = persist ? 0 : setTimeout(clearThoughtBubble, 1500);
  }

  function clearThoughtBubble() {
    clearTimeout(thoughtBubbleTimer);
    thoughtBubbleTimer = 0;
    /** @type {NodeListOf<BattleElement>} */ (document.querySelectorAll('#overlay .bt-thought-bubble')).forEach(bubble => bubble.remove());
  }

export { showFoePreview, clearFoePreview, showThoughtBubble, clearThoughtBubble };
