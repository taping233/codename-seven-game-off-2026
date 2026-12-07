import { uiText, translateGameText } from '../../ui/game-language.js';
import { displayCardName } from '../../cards/card-language.js';
import { battleText } from './battle-language.js';
/** @typedef {import("./battle.dom.types.js").BattleElement} BattleElement */
import { isTargetableEnemy } from '../core/battle.target-session.js';
import { requiresInfusion } from '../effects/battle.infusion.js';
import { statusChipsHTML, reconcileStatusChips } from './battle.status-chips.js';
import { isHandArrivalEvent } from '../core/battle.card-presentation.js';
/* 由 battle.view.js 拆出（2026-09-22 六文件重构批5）：手牌与单位区常驻层（批次A/B 差分更新）+ 状态角标 statusChips/curseChips（随用迁入）。
 * 逐字搬迁；本片不 import 壳（壳→片单向）；viewApi 反取已改 battle.core 具名直引。 */
const SDT = window.SDT;
const UI = window.SDT.UI;
import { rect as uiRect, scale as uiScale } from '../../ui/ui-scale.js';
import { characterFor, characterName } from '../../core/characters.js';
import { esc, escAttr, finiteNumber } from '../../core/shared.js';
import { assetUrl } from '../../core/asset-url.js';
import { battleEnemyName, enemyPortraitProfile, planarEnemyPortrait } from '../../core/enemy-portrait-presentation.js';
import { fanLayout } from '../core/battle.hand.js';
import { createHandHitController } from './battle.hand-hit.js';
import { handDisplayLayout as referenceHandLayout } from './battle.hand-layout.js';
import { calculateEnemyIntent } from '../core/battle.enemy-intent.js';
import { intentViewModel, intentSummary } from './battle.intent.view.js';
import { enemyDetails } from './battle.enemy-details.js';
import { equipmentInfoHTML } from '../../ui/equipment-info.js';
import { playerCombatStatsHTML } from '../../ui/battle-hud-info.js';
import { setRunTopBarBattleStats } from '../../ui/run-top-bar.js';
import { isAreaEffect, itemTargetSideFor } from '../effects/battle.target-rules.js';
import { storeGet, storeSet } from '../../core/storage.js';
/* W5-03（2026-09-27 R2）：首次意图图例样式（battle.css 冻结 → head 注入，W2-01 同款）。 */
if (!document.getElementById('stsIntentLegendStyle')) {
  document.head.insertAdjacentHTML('beforeend',
    '<style id="stsIntentLegendStyle">.sts-intent-legend{position:absolute;top:52px;left:50%;transform:translateX(-50%);z-index:9;padding:8px 16px;border:1px solid rgba(217,187,130,.4);border-radius:999px;background:rgba(8,16,24,.92);color:#ecd9ad;font-size:12px;letter-spacing:.5px;pointer-events:none;white-space:nowrap;animation:stsLegendIn .4s cubic-bezier(.22,1,.36,1) both}@keyframes stsLegendIn{from{opacity:0;transform:translateX(-50%) translateY(-8px)}to{opacity:1;transform:translateX(-50%)}}</style>');
}
const unsetIntentLegendToken = Symbol('unset-intent-legend-token');
let lastIsolatedIntentLegendToken = unsetIntentLegendToken;
let lastPlayerIntentLegendToken = unsetIntentLegendToken;
const INTENT_LEGEND_KEY = 'sdt-intent-legend';

function showIntentLegend({ devSample, battleToken }) {
  if (devSample) {
    if (lastIsolatedIntentLegendToken === battleToken) return false;
  } else {
    if (lastPlayerIntentLegendToken === battleToken || storeGet(INTENT_LEGEND_KEY) === '1') return false;
  }

  const host = document.getElementById('overlay') || document.body;
  if (!host || /** @type {BattleElement} */ (host.querySelector('.sts-intent-legend'))) return false;
  const legend = document.createElement('div');
  legend.className = 'sts-intent-legend';
  legend.textContent = uiText("敌方意图 ⚔·数字 = 下回合将对你造成的伤害（冰晶=无法行动）", "Enemy intent: ⚔ and a number show next-turn damage. Ice means the enemy cannot act.");
  host.appendChild(legend);
  setTimeout(() => legend.remove(), 6000);

  if (devSample) lastIsolatedIntentLegendToken = battleToken;
  else {
    lastPlayerIntentLegendToken = battleToken;
    storeSet(INTENT_LEGEND_KEY, '1');
  }
  return true;
}
import { commands, getSnapshot, AFFIX_META, Combat, aegisBlocked, effCostOf, findEffectiveCard as findCard, infusionFuelReason, infuseOf, targetSide, unplayableReason, handCurseSpecs } from '../core/battle.core.js';
  const resolveSlam = commands.resolveSlam;
  const resolveDart = commands.resolveDart;   // 血毒双镖二段点选（2026-09-16 留言）
  const useItemCmd = commands.useItem;
  const HAND_PAGE_SIZE = 9;   // 2026-09-16 老板：每栏最多 9 张（原 battle.view 渲染段，随 updateHand 的 handIndex 落位迁入——批5）
import { animateSafe } from './battle.anim.view.js';
import { commitInstantHealthBars, setHealthBarWidth } from './battle.health-bars.js';
import { schedulePresentationMs } from '../runtime/battle.clock.js';
import { aim, clickSelectedUid, clickSelectedTarget, setTargetable, startAim, cancelBattleSelection, selectCardByClick, syncSubmittedCardPoses } from './battle.aim.js';
import { readCardInstanceUid, setCardInstanceUid } from '../../ui/card-instance-dom-identity.js';
import { cardRuleHint } from './battle.preview.js';
import { updateHandAcquisitionFeedback } from './battle.effect-feedback.js';
  // 数字键选牌 / Esc 取消（原在 aim 片：需读手牌层 handLayer，随迁本片解 aim↔layers 环——2026-09-22 批5）
  const onHandKeydown = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (/** @type {BattleElement} */ (UI.el.ovBody?.querySelector('.battle-secondary-panel'))) return;
    if (e.key === 'Escape') {
      // 输入法组合中（keyCode 229）：Esc 是取消拼音组合，不是取消瞄准/点选/注能
      if (e.isComposing || e.keyCode === 229) return;
      if (e.defaultPrevented || !/** @type {BattleElement} */ (UI.el.ovBody?.querySelector('.battle-stage'))) return;
      if (cancelBattleSelection({ restoreFocus:true })) {
        e.preventDefault(); e.stopPropagation();
      }
      return;
    }
    if (!handLayer || e.defaultPrevented) return;
    if (e.shiftKey) return;
    if (e.target instanceof Element && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (!/^[1-9]$/.test(e.key)) return;
    const el = handLayer.querySelector(`.bt-card[data-hand-index="${e.key}"]`);
    if (!el) return;
    e.preventDefault();
    activateHandCardByKey(el);
  };
  document.addEventListener('keydown', onHandKeydown);
  if (import.meta.hot) import.meta.hot.dispose(() => document.removeEventListener('keydown', onHandKeydown));
  function onTargetKeydown(e) {
    if (e.target.closest('.sts-hand-tools')) return;
    if (e.isComposing || e.keyCode === 229) return;
    if (e.target !== e.currentTarget || !e.currentTarget.classList.contains('can-target')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.click();
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const targets = [.../** @type {NodeListOf<BattleElement>} */ (document.querySelectorAll('#btSelf.can-target, .bt-foe.can-target'))];
    if (targets.length < 2) return;
    const index = targets.indexOf(e.currentTarget);
    if (index < 0) return;
    e.preventDefault();
    e.stopPropagation();
    targets[(index + (e.key === 'ArrowRight' ? 1 : -1) + targets.length) % targets.length].focus();
  }
  const curseChips = (status, opts) => statusChipsHTML(status, Combat, opts);
  // ---------- 手牌常驻层（架构批次A：手牌区不随整屏重渲染重建） ----------
  // ovBody 每次渲染整块重建，但 .sts-hand 由本模块持有、跨渲染复用（showOverlay 之后
  // replaceWith 挂回新舞台）。每叠同名卡一个常驻槽位节点：
  //   - 扇形位 = CSS 变量目标值（--fx/--fy/--frot/--fs），位置变化用可取消 WAAPI 补间，
  //     对齐 STS2 NHandCardHolder「SetTargetPosition + 可取消动画 + 误差吸附」结构；
  //   - hover / 指向拎起 / 双击放大只碰类名，不触发重建；
  //   - 卡面内容按序列化签名 diff，内容没变不重写 innerHTML（图片不重载、悬停态不闪）。
  let handLayer = null, handHit = null, handPlay = null;
  const handSlots = new Map();   // key -> { slot, card, sig, rect, isNew }
  let handLayoutSlots = [], handLayoutWidth = 0, handResizeObserver = null;
  // 两层分别核对拥有者；单位先挂载不能提前替手牌消耗换场检查。
  let handBattleToken = null;
  let unitBattleToken = null;

  function captureHandFocus() {
    const element = document.activeElement;
    if (!element || !handLayer?.contains(element)) return null;
    const entry = [...handSlots.entries()].find(([, rec]) => rec.card.contains(element));
    if (!entry) return null;
    const [key, rec] = entry;
    const rules = /** @type {BattleElement} */ (rec.card.querySelector('.hsc-desc'));
    return { element, key, token:handBattleToken, uid:rec.group.uids[0],
      uids:[...(rec.group?.uids || [])], order:handLayoutSlots.map(item => item.slot),
      index:handLayoutSlots.indexOf(rec), reading:!!rules?.contains(element), scrollTop:rules?.scrollTop || 0 };
  }

  function restoreHandFocus(previous, ordered) {
    if (!previous || previous.token !== handBattleToken || !handLayer?.isConnected) return;
    const active = document.activeElement;
    // Rebuilding a focused subtree usually leaves body focused. Any deliberate
    // transfer to a target, another hand control, or an overlay keeps ownership.
    if (active && active !== previous.element && active !== document.body && active !== document.documentElement) return;
    const visible = ordered.filter(rec => rec.slot.isConnected && !rec.slot.closest('[hidden], [aria-hidden="true"], [inert]'));
    const same = visible.find(rec => handSlotKey(rec.group) === previous.key)
      || visible.find(rec => rec.group.uids.includes(previous.uid))
      || visible.find(rec => rec.group.uids.some(uid => previous.uids.includes(uid)));
    if (same?.card.contains(previous.element) && active === previous.element) return;
    let nearest = null, distance = Infinity;
    visible.forEach(rec => {
      const oldIndex = previous.order.indexOf(rec.slot);
      if (oldIndex < 0) return;
      const nextDistance = Math.abs(oldIndex - previous.index);
      if (nextDistance < distance) { nearest = rec; distance = nextDistance; }
    });
    const rec = same || nearest || visible[Math.min(Math.max(previous.index, 0), visible.length - 1)];
    const rules = /** @type {BattleElement} */ (same?.card.querySelector('.hsc-desc'));
    const stage = handLayer.closest('.battle-stage');
    const target = rec
      ? (previous.reading && same ? /** @type {BattleElement} */ (same.card.querySelector('.hsc-desc[tabindex]')) : null) || /** @type {HTMLButtonElement} */ (rec.card.querySelector('.hs-card[role="button"]'))
      : /** @type {BattleElement} */ (stage?.querySelector('.bt-hand-page:not(:disabled)')) || /** @type {BattleElement} */ (stage?.querySelector('.sts-options > summary'));
    if (!target) return;
    target.focus({ preventScroll:true });
    if (rules) rules.scrollTop = previous.scrollTop;
  }

  function handSlotKey(g) {
    return (g.self ? 'self|' : '') + g.key;
  }
  function setHandAttribute(node, name, value) {
    if (value === null) {
      if (node.hasAttribute(name)) node.removeAttribute(name);
    } else if (node.getAttribute(name) !== String(value)) node.setAttribute(name, String(value));
  }
  function setHandVariable(slot, name, value) {
    const text = String(value);
    if (slot.style.getPropertyValue(name) !== text) slot.style.setProperty(name, text);
  }
  function setSlotVars(slot, L) {
    setHandVariable(slot, '--fx', L.x + 'px');
    setHandVariable(slot, '--fy', L.y + 'px');
    setHandVariable(slot, '--frot', L.rot + 'deg');
    setHandVariable(slot, '--counter-rot', -L.rot + 'deg');
    setHandVariable(slot, '--fs', L.scale);
    setHandVariable(slot, '--hand-index', L.index ?? 0);
    setHandVariable(slot, '--hand-rest', (L.rest ?? 64) + 'px');
    setHandVariable(slot, '--hand-visible-width', (L.visibleWidth ?? 204) + 'px');
  }
  // 只改变手牌视图位置；分组、顺序、出牌 UID 与差分槽位保持原语义。
  function handDisplayLayout(index, count, width) {
    if (count > 9) return fanLayout(index, count);
    return referenceHandLayout(index, count, width);
  }
  function syncHandWidth() {
    if (!handLayer?.isConnected) return;
    const width = handLayer.clientWidth;
    if (width <= 0 || width === handLayoutWidth) return;
    handLayoutWidth = width;
    handLayoutSlots.forEach((rec, index) => setSlotVars(rec.slot, handDisplayLayout(index, handLayoutSlots.length, width)));
  }
  function observeHandWidth() {
    if (!handResizeObserver && typeof ResizeObserver !== 'undefined') {
      handResizeObserver = new ResizeObserver(syncHandWidth);
      handResizeObserver.observe(handLayer);
    }
  }
  if (import.meta.hot) import.meta.hot.dispose(() => { handResizeObserver?.disconnect(); handHit?.dispose(); });
  // N1 视图侧闭环（2026-09-25）：注能选牌态整叠同名卡共享一个槽位节点，点击发的
  // dataset.uid 渲染时固定为叠代表（g.uids[0]）——连点永远发同一个 uid，引擎 per-uid
  // toggle（99daf74）下就是 0→1→0 循环，一叠选不满 need 张。这里按「轮转」算本次
  // 按下应发的 uid：
  //   容量未满且组内有未选 → 从组内最近被选的那张之后（循环）发下一个未选 uid；
  //   容量已满或组内全被选 → 发组内最早被选的 uid（引擎 delete 它 = 取消第一张）。
  // 容量按全局 picked.length vs need 判（引擎 add 校验是全局容量）：组内还有未选但
  // need 已被占满时，发未选 uid 只会被引擎拒收成死点击，改发取消才能「再点轮转回取消」。
  // picked 为快照冻结数组（引擎 Set 插入序 = 点选时间序）；返回 null 表示无需轮转。
  function infuseRotateUid(g, infusing) {
    if (!g || g.self || !infusing || !infusing.picked) return null;
    const uids = g.uids;
    if (!uids?.length) return null;
    if (uids.length === 1) return uids[0];
    const inGroup = infusing.picked.filter(u => uids.includes(u));   // 组内已选，按点选先后
    if (inGroup.length >= uids.length || infusing.picked.length >= infusing.need) return inGroup[0] ?? null;
    const cursor = inGroup.length ? uids.indexOf(inGroup[inGroup.length - 1]) : -1;
    for (let step = 1; step <= uids.length; step++) {
      const u = uids[(cursor + step) % uids.length];
      if (!infusing.picked.includes(u)) return u;
    }
    return null;
  }
  function activateHandCardByKey(card, group = undefined) {
    const snapshot = getSnapshot();
    if (snapshot.handSelecting) {
      handPlay?.({ uid: readCardInstanceUid(card.dataset) });
    } else if (snapshot.infusing) {
      const activeGroup = group ?? handLayoutSlots.find(entry => entry.card === card)?.group;
      const uid = infuseRotateUid(activeGroup, snapshot.infusing);
      if (uid != null) commands.selectInfusion(uid);
    } else {
      selectCardByClick(readCardInstanceUid(card.dataset), true, { autoSingleTarget: false, snapshot });
    }
  }
  // 单叠手牌的即时视图状态：side/类名/提示语/卡面内容一次算全（原 render 内联计算外提）
  function handGroupState(g, ctx) {
    const { infusingNow, infusing, pendingTarget, spellBonus, mode } = ctx;
    const uid = g.uids[0];
    const isSelf = infusingNow && g.self;
    const pickedN = infusingNow ? g.uids.filter(u => infusing.picked.includes(u)).length : 0;
    const targeted = !infusingNow && pendingTarget && pendingTarget.uid === uid;
    const effCost = g.costOverride?.v ?? effCostOf(g.card, uid);
    const availability = !infusingNow && !ctx.materialSelection
      ? commands.getCardPlayAvailability(uid, undefined, false, ctx.handRuleContext) : null;
    const blocked = infusingNow ? (!isSelf && infusionFuelReason(uid))
      : ctx.materialSelection ? unplayableReason(g.card, ctx.handRuleContext)
        : availability?.status === 'rejected' ? availability.reason.message : '';
    const blockedReason = blocked || '';
    const blockedLabel = battleText(blockedReason);
    const rawSide = (!infusingNow && !blocked) ? targetSide(g.card) : null;
    // 2026-09-09 老板 #7：招式若无对敌方施加的效果，拖到敌我中间空地即可打出（side 'any'）
    const side = rawSide || (blocked || infusingNow ? null : 'any');
    let cls = '';
    if (infusingNow) cls = isSelf ? ' infuse-self' : blocked ? ' off' : (pickedN ? ' sel' : '');
    else if (blocked) cls = ' off';
    else if (targeted) cls = ' targeting';
    const costTip = effCost === g.card.cost ? '' : effCost === 0
      ? uiText('（[[icon:bolt]] 当前按 0 费打出）', ' ([[icon:bolt]] Play for free)')
      : uiText(`（[[icon:sparkles]] 费用变化：按 ${effCost} 费打出）`, ` ([[icon:sparkles]] Current cost: ${effCost} Energy)`);
    const dynamic = g.card.rules?.triggers?.onPlay?.find(op => op.op === 'damage' && op.hits?.perPlayedMoves !== undefined);
    const hits = ctx.playedMovesThisTurn || 0;
    const amount = dynamic ? +(dynamic.amount ?? g.card.dmg ?? 0) : 0;
    let ruleHint = dynamic ? uiText(`当前 ${hits} 段 × ${amount} 基础伤害，共 ${hits * amount}；目标防御与加成另计。`, `${hits} hits × ${amount} base damage = ${hits * amount}, before target defenses and modifiers.`) : battleText(cardRuleHint(g.card, mode));
    const infN = infuseOf(g.card);
    const materialsFull = infusingNow && infusing.picked.length >= infusing.need;
    const canDeselect = pickedN && (pickedN === g.uids.length || materialsFull);
    const materialStatus = canDeselect ? uiText(' · 再点取消1张', ' · Select again to remove 1')
      : materialsFull ? uiText(' · 材料已选满', ' · All materials selected') : '';
    const infusionPrompt = infN > 0 && requiresInfusion(g.card)
      ? uiText('必须先注能；点「注能」按钮选材料', 'Infusion is required. Select Infuse to choose materials')
      : uiText('点「注能」按钮选材料；也可拖拽使用', 'Select Infuse to choose materials, or drag the card to play it');
    const tip = infusingNow
      ? (isSelf ? uiText('正在注能的卡牌', 'Card being infused') : blockedLabel || uiText(
        `点击选择注能材料 · 已选 ${pickedN}/${g.uids.length} 张 · 剩余 ${g.uids.length - pickedN} 张${materialStatus}`,
        `Select an infusion material · ${pickedN}/${g.uids.length} selected · ${g.uids.length - pickedN} remaining${materialStatus}`))
      : blockedReason
        ? uiText(`无法打出：${blockedReason}`, `Cannot Play: ${blockedLabel}`)
        : infN > 0
        ? uiText(`费用 ${effCost}${costTip} · ${infusionPrompt}；鼠标按卡面拿起，Esc 取消；聚焦卡面按 Enter 选材料`,
          `Cost ${effCost}${costTip}. ${infusionPrompt}. Press Esc to cancel, or focus the card and press Enter to choose materials.`)
        : side === 'enemy'
        ? uiText(`费用 ${effCost}${costTip} · 点击选择敌人；也可直接拖到${isAreaEffect(g.card) ? '战场空地或敌人身上' : '敌人身上'}使用`,
          `Cost ${effCost}. Select an enemy or drag onto ${isAreaEffect(g.card) ? 'the battlefield or an enemy' : 'an enemy'} to play.`)
        : side === 'self'
          ? uiText(`费用 ${effCost}${costTip} · 点击选择自己；也可直接拖到战场空地或左侧人物使用`,
            `Cost ${effCost}. Select yourself or drag onto the battlefield or player character to play.`)
          : side === 'any'
            ? uiText(`费用 ${effCost}${costTip} · 拖至战场空地使用；拿起后 Esc 取消；聚焦卡面按 Enter 直接使用`,
              `Cost ${effCost}. Drag onto the battlefield, or focus the card and press Enter. Press Esc to cancel.`)
            : uiText(`费用 ${effCost}${costTip} · 规则见卡面`, `Cost ${effCost}. See card rules.`);
    // 需求 #16：费用变动显示在卡牌左上角费用处——降低 = 绿字，提高 = 红字
    // （天狼长弓等「变为0费」的临时卡带 _baseCost：按原费用对比显示绿色 0）
    const baseCost = (g.card._baseCost != null) ? g.card._baseCost : g.card.cost;
    // 注能角标直接进入选材料，不消耗卡牌。
    const infChip = (!infusingNow && !blocked && infN > 0)
      ? `<button class="bt-infchip" data-act="btInfuseStart" data-uid="${escAttr(uid)}"${typeof uid === 'number' ? ' data-uid-kind="number"' : ''}
          title="${uiText(`开始注能(${infN})，点击手牌选择材料`, `Start infusion (${infN}). Select materials from your hand.`)}">${uiText(`[[icon:infuse]] 注能${infN}`, `[[icon:infuse]] Infuse ${infN}`)}</button>`
      : '';
    const cnt = g.uids.length > 1 ? `<span class="bt-count" title="${uiText(`同名卡 ${g.uids.length} 张堆叠为一叠`, `${g.uids.length} copies of this card`)}">×${g.uids.length}</span>` : '';
    // 诅咒之刃（2026-09-10 需求）：卡面规则阅读区显示手牌招式（武术+法术）提供的全部诅咒
    // 诅咒名称与层数作为文字补充，不在插画上叠放图标。
    const curseChip = (g.card.id === 'cc-cursed-blade' && typeof handCurseSpecs === 'function')
      ? (() => {
          const specs = handCurseSpecs();
          if (!specs.length) {
            ruleHint = [ruleHint, uiText("当前手牌无可附加诅咒。", "No curses can be added to the current hand.")].filter(Boolean).join(' ');
            return '';
          }
          const items = specs.map(s => {
            const meta = Combat.CURSE_META[s.key] || { name: s.key, icon: '', stack: false, desc: '' };
            return `${battleText(meta.name)}${meta.stack ? '×' + s.n : ''}`;
          }).join(uiText('、', ', '));
          ruleHint = [ruleHint, uiText(`当前附加：${items}。`, `Currently applies: ${items}.`)].filter(Boolean).join(' ');
          return '';
        })()
      : '';
    const inner = SDT.Cards.cardHTML(g.card, 'sm', {
        costOverride: { v: effCost, base: baseCost },
        ...(spellBonus > 0 && g.card.dmgType === 'spell' && +(g.card.dmg || 0) > 0
          ? { dmgOverride: { bonus: spellBonus } } : {}),
      })
      + cnt + infChip + curseChip;
    const handState = infusingNow ? 'infusing' : blockedReason ? 'blocked' : targeted || clickSelectedUid === uid ? 'selected' : 'ready';
    return { g, uid, side, cls, tip, inner, ruleHint, handState, blockedReason, pickedN, infusingNow, effCost };
  }
  // 挂载：把手牌常驻层接回刚重建的舞台（占位节点 → 常驻节点）。
  // 战斗实例令牌变了 = 上一场战斗已收尾/新战斗开打：清掉旧槽位再开新局。
  // （不能用 isConnected 判定——showOverlay 整块重建 ovBody，常驻层每次挂载前都脱离文档）
  // A supplied owner is a capability for this exact mounted stage, never a
  // hint that can silently fall through to a newer battle's DOM.
  function currentMountOwner(body, token, mounts) {
    return mounts && mounts.body === body && mounts.token === token
      && mounts.stage && mounts.stage._battleToken === token
      && mounts.stage.parentElement === body && body.firstElementChild === mounts.stage;
  }
  function ensureMountClass(node, className) {
    for (const name of className.split(' ')) if (!node.classList.contains(name)) node.classList.add(name);
  }
  function ownedMountRoot(mounts, key, selector) {
    const root = mounts[key];
    if (root?.parentElement === mounts.stage) {
      ensureMountClass(root, selector.slice(1));
      return root;
    }
    return (mounts[key] = mounts.stage.querySelector(`:scope > ${selector}`));
  }
  function repairOwnedMount(parent, cached, selector, className, unitName) {
    // Identity and placement prove ownership; a corrupted class/attribute is
    // repaired in place, not mistaken for absence and duplicated beside itself.
    const attached = cached?.parentElement === parent;
    const node = attached ? cached : [...parent.children].find(node => node.matches(selector))
      || (cached?.nodeType === 1 ? cached : document.createElement('div'));
    if (className) ensureMountClass(node, className);
    if (unitName === 'self' && node === selfUnit) {
      if (node.id !== 'btSelf') node.id = 'btSelf';
      ensureMountClass(node, 'sts-unit sts-me');
    } else if (unitName && node.dataset.unitMount !== unitName) node.dataset.unitMount = unitName;
    if (node.parentElement !== parent) parent.appendChild(node);
    return node;
  }
  function mountHandLayer(body, tip, token, onPlay, mounts) {
    if (mounts && !currentMountOwner(body, token, mounts)) return null;
    const hud = mounts ? ownedMountRoot(mounts, 'hud', '.sts-hud') : null;
    if (mounts && !hud) return null;
    const mount = mounts
      ? (mounts.hand = repairOwnedMount(hud, mounts.hand, '.sts-hand', 'bt-hand sts-hand'))
      : body.querySelector('.sts-hud .sts-hand');
    if (!mount) return null;
    handPlay = onPlay || null;
    if (!handLayer) {
      handLayer = document.createElement('div');
      handHit = createHandHitController(handLayer, {
        getCards: () => handLayoutSlots.map(rec => rec.card), scale: uiScale,
        isAiming: () => !!aim,
        onPointerDown: (event, card) => { if (card.dataset.aim === '1') startAim(event, card); },
        onPlay: uid => handPlay?.({ uid }),
      });
    }
    if (token === handBattleToken) {
      if (!handLayer.classList.contains('bt-hand')) handLayer.classList.add('bt-hand');
      if (!handLayer.classList.contains('sts-hand')) handLayer.classList.add('sts-hand');
    } else handLayer.className = 'bt-hand sts-hand';
    setHandAttribute(handLayer, 'role', 'group');
    setHandAttribute(handLayer, 'aria-label', uiText("当前手牌", "Current Hand"));
    const changedBattle = token !== handBattleToken;
    if (changedBattle) {
      handHit.reset();
      handSlots.forEach(rec => rec.slot.remove());
      handSlots.clear();
      // 离场动画的槽已退Map但尚留DOM；新场次不可继承这些旧UID点击区。
      handLayer.replaceChildren();
      handLayoutSlots = []; handLayoutWidth = 0;
    }
    handBattleToken = token;
    // 2026-09-19 留言 #19/#7：不再挂原生 title（系统白底黑字提示框）——描述就在卡面上，
    // 黑框 tooltip（UI.showTooltip）也已全局停用
    // The normal stage diff already contains this persistent layer. Replacing
    // it with itself would detach its focused descendant before updateHand.
    if (mount !== handLayer) mount.replaceWith(handLayer);
    if (mounts) mounts.hand = handLayer;
    observeHandWidth();
    if (mount !== handLayer || changedBattle) syncHandWidth();
    return handLayer;
  }
  // 差分更新：新建/保留/移除槽位 + 目标扇形位补间 + 新牌飞入。返回动画时长供飘字延迟取用。
  function updateHand(snapshot, prev, pageGroups, events, extra) {
    if (!handLayer) return { flightMs: 0 };
    const previousFocus = captureHandFocus();
    const readable = pageGroups.length <= 6 ? 'true' : 'false';
    if (handLayer.dataset.readable !== readable) handLayer.dataset.readable = readable;
    const evs = events || [];
    const drawn = new Set(), played = new Set();
    evs.forEach(ev => { if (isHandArrivalEvent(ev)) drawn.add(ev.uid); else if (['play', 'dump', 'burn'].includes(ev.kind)) played.add(ev.uid); });
    const submitted = new Set(evs.filter(ev => ev.kind === 'play').map(ev => ev.uid));
    drawn.forEach(u => played.delete(u));   // 打出又回手（不朽斩）：同帧两事件抵消不演
    // Only arrivals need old stack membership; capture before replacing rec.group.
    const previousUids = drawn.size ? new Map([...handSlots.values()].filter(rec => rec.slot.isConnected)
      .map(rec => [rec.slot, new Set(rec.group.uids)])) : null;
    const ctx = {
      infusingNow: !!snapshot.infusing, infusing: snapshot.infusing,
      pendingTarget: snapshot.pendingTarget, energy: snapshot.energy, busy: snapshot.busy, playedMovesThisTurn: snapshot.playedMovesThisTurn,
      spellBonus: (extra && extra.spellBonus) || 0,
      mode: extra && extra.mode,
      handRuleContext: extra && extra.handRuleContext,
      materialSelection: extra?.materialSelection,
    };
    // —— 第一遍：算状态 / 更新目标值与内容 / 建缺失槽位 ——
    const ordered = [];
    // ResizeObserver keeps the active layer's width current. Avoid reading
    // layout again after toggling hand state on every battle render.
    const handWidth = (handResizeObserver && handLayoutWidth) || handLayer.clientWidth;
    const keys = pageGroups.map(handSlotKey);
    const geometryChanged = handWidth !== handLayoutWidth || keys.length !== handLayoutSlots.length
      || keys.some((key, i) => {
        const rec = handSlots.get(key);
        return !rec?.slot.isConnected || rec !== handLayoutSlots[i];
      });
    // Only a slot insertion, move or geometry change needs the before/after
    // layout reads. Availability and card-face updates leave the slots fixed.
    if (geometryChanged) {
      handLayoutSlots.forEach(rec => { rec.rect = rec.slot.isConnected ? uiRect(rec.slot) : null; });
    }
    pageGroups.forEach((g, i) => {
      const key = keys[i];
      const st = handGroupState(g, ctx);
      const selection = extra?.materialSelection;
      if (selection) {
        const picked = selection.selection.picked.includes(st.uid);
        st.blockedReason = selection.reason(st.uid);
        st.side = null;
        st.cls = st.blockedReason ? ' off' : picked ? ' hand-effect-selected' : '';
        st.handState = st.blockedReason ? 'blocked' : picked ? 'selected' : 'ready';
        st.tip = battleText(st.blockedReason) || (picked ? uiText("已选中，再点撤选", "Selected. Click again to deselect.") : uiText("点击选择这张手牌", "Select this card"));
        st.inner = st.inner.replace(/<button class="bt-infchip"[\s\S]*?<\/button>/g, '');
      }
      // Keep card identity and shortcut assignment; close visual gaps after a card leaves.
      const L = handDisplayLayout(i, pageGroups.length, handWidth);
      let rec = handSlots.get(key);
      if (!(rec && rec.slot.isConnected)) {
        rec = { slot: document.createElement('div'), card: document.createElement('div'), sig: '', rect: null, isNew: true };
        rec.slot.className = 'bt-slot';
        // 同槽抬牌负责悬停阅读，规则保留在卡面上。
        rec.card.addEventListener('mouseenter', () => UI.hideTooltip?.());
        rec.card.addEventListener('keydown', (e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.defaultPrevented || e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
          const face = /** @type {HTMLButtonElement} */ (rec.card.querySelector('.hs-card[role="button"]'));
          // 阅读区与词条子控件保留自己的键盘行为，只有卡面本身负责选牌。
          if (!face || e.target !== face) return;
          e.preventDefault();
          if (e.shiftKey) return;
          activateHandCardByKey(rec.card, rec.group);
        });
        rec.slot.appendChild(rec.card);
        handSlots.set(key, rec);
      }
      rec.group = g;   // 实时分组供 click / 键盘按当前快照逐张选材。
      setSlotVars(rec.slot, L);
      // 紧凑态恒挂；固定选区控制阅读类，键盘焦点保留 CSS 阅读态。
      setHandAttribute(rec.card, 'class', 'bt-card compact' + st.cls
        + (st.side === 'enemy' || st.side === 'self' ? ' need-target' : '')
        + (st.side === 'any' ? ' free-drop' : '')
        + (clickSelectedUid === st.uid ? ' click-selected' : ''));
      setCardInstanceUid(rec.slot, st.uid);
      setHandAttribute(rec.slot, 'data-act', 'btPlay');
      setCardInstanceUid(rec.card, st.uid);
      setHandAttribute(rec.card, 'data-hand-index', (g.displayIndex ?? i) + 1);
      setHandAttribute(rec.card, 'data-act', 'btPlay');
      setHandAttribute(rec.card, 'data-aim', st.side ? '1' : '');
      setHandAttribute(rec.card, 'data-side', st.side || '');
      setHandAttribute(rec.card, 'data-hand-state', st.handState);
      setHandAttribute(rec.card, 'data-block-reason', st.blockedReason || null);
      rec.__tip = st.tip;
      const cardName = displayCardName(g.card);
      rec.__name = uiText(`${cardName} · ${st.effCost} 费`, `${cardName} · ${st.effCost} Energy`);
      setHandAttribute(rec.card, 'role', 'group');
      setHandAttribute(rec.card, 'tabindex', -1);
      setHandAttribute(rec.card, 'aria-label', `${rec.__name}${uiText('。', '. ')}${st.ruleHint ? st.ruleHint + ' ' : ''}${st.tip || uiText("按回车或空格使用", "Press Enter or Space to use")}`);
      // 操作提示由局面说明和可访问名称提供，原生 title 不再挂。
      setHandAttribute(rec.card, 'title', null);
      // 卡面外的角标（目标侧/费用变化/注能/诅咒）带 [[icon:]] 宏——写入时统一渲染，否则宏原文直接上屏
      // One reading hint: a current block takes priority over supplementary rules.
      const readingHint = st.blockedReason ? uiText(`无法打出：${st.blockedReason}`, `Cannot Play: ${battleText(st.blockedReason)}`) : st.ruleHint;
      if (rec.sig !== st.inner) {
        rec.card.innerHTML = SDT.Icons.rich(st.inner);
        rec.sig = st.inner;
        rec.hintSig = null;
      }
      // Busy/energy/target hints change independently of the rendered card face.
      // Keep the face and its controls connected when only the reading hint changes.
      const hintSig = `${st.ruleHint}\u0000${st.blockedReason}`;
      if (rec.hintSig !== hintSig) {
        const desc = /** @type {BattleElement} */ (rec.card.querySelector('.hsc-desc'));
        /** @type {BattleElement} */ (desc?.querySelector('.bt-rulehint'))?.remove();
        const blockedPrefix = `【${g.card.name}】无法打出：`;
        const blockedReading = st.blockedReason?.startsWith(blockedPrefix)
          ? st.blockedReason.slice(blockedPrefix.length) : st.blockedReason;
        if (desc && readingHint && !desc.textContent.includes(blockedReading || readingHint)) {
          const hint = document.createElement('span');
          hint.className = 'bt-rulehint';
          hint.textContent = readingHint;
          if (st.blockedReason) desc.prepend(hint);
          else desc.appendChild(hint);
        }
        rec.hintSig = hintSig;
      }
      const face = /** @type {BattleElement} */ (rec.card.querySelector('.hs-card'));
      if (face) {
        setHandAttribute(face, 'role', 'button'); setHandAttribute(face, 'tabindex', 0);
        setHandAttribute(face, 'aria-disabled', st.blockedReason ? 'true' : 'false');
        setHandAttribute(face, 'aria-label', `${rec.__name}${uiText('。', '. ')}${st.ruleHint} ${st.tip}`);
        setHandAttribute(face, 'aria-pressed', st.infusingNow
          ? st.pickedN === g.uids.length ? 'true' : st.pickedN ? 'mixed' : 'false'
          : selection ? selection.selection.picked.includes(st.uid) ? 'true' : 'false' : clickSelectedUid === st.uid ? 'true' : 'false');
      }
      ordered.push(rec);
    });
    handLayoutSlots = ordered;
    // Background-only rendering masks selection fields; use the live state so
    // entering and leaving those overlays still invalidates an old gesture.
    handHit?.sync(handBattleToken, extra?.liveInteractionSnapshot ?? getSnapshot());
    handLayoutWidth = handWidth;
    // —— 顺序校正（DOM 序 = 扇形叠放序）：失序才搬节点 ——
    const current = [.../** @type {NodeListOf<BattleElement>} */ (handLayer.querySelectorAll('.bt-slot'))];
    if (current.length !== ordered.length || current.some((el, i) => el !== ordered[i].slot)) {
      ordered.forEach(rec => handLayer.appendChild(rec.slot));
    }
    // —— 空手牌提示（原模板 N=0 分支的等价物） ——
    const emptyHint = /** @type {BattleElement} */ (handLayer.querySelector('.ov-empty'));
    if (!ordered.length) {
      const msg = snapshot.hand.length ? uiText("本栏已空；切换其他栏继续使用手牌。", "This hand page is empty. Switch pages to play more cards.") : extra.mode === 'boss'
        ? (snapshot.drawPile.length ? uiText("手牌已空，下回合开始从牌库抽牌。", "Hand empty. Draw cards at the start of your next turn.") : uiText("手牌与牌库已空；消耗牌堆仅由卡牌效果取回。", "Your hand and deck are empty. Only card effects retrieve consumed cards."))
        : uiText("手牌已空；普通战不自动抽牌，消耗牌堆仅由卡牌效果取回。", "Hand empty. Standard battles have no automatic draws. Only card effects retrieve consumed cards.");
      const hint = emptyHint || handLayer.appendChild(Object.assign(document.createElement('p'), { className: 'ov-empty' }));
      if (hint.dataset.k !== msg) { hint.dataset.k = msg; hint.textContent = msg; }
    } else if (emptyHint) emptyHint.remove();
    // —— 第二遍：量新矩形，幸存者归位补间 + 新牌错峰飞入 ——
    let overlayRect;
    let flightMs = 0;
    let drawIdx = 0;
    if (geometryChanged) ordered.forEach(rec => {
      const r = uiRect(rec.slot);
      if (rec.isNew) {
        rec.isNew = false;
        if (drawn.has(readCardInstanceUid(rec.card.dataset)) && !evs.some(event => event.kind === 'draw' && event.acquired && event.uid === readCardInstanceUid(rec.card.dataset))) {
          // 发现选卡飞入起点：由壳（battle.view.js）经 extra.discoverSrcRect 传入，
          // 消费后的置空也归壳（render 里调用 updateHand 后统一 discoverSrcRect = null）
          let src = prev?.drawPile || extra.discoverSrcRect;
          if (!src) {
            overlayRect ??= uiRect(UI.el.overlay);
            src = { left: overlayRect.width - 150, top: overlayRect.height - 110, width: 56, height: 80 };
          }
          const dx = src.left + src.width / 2 - (r.left + r.width / 2);
          const dy = src.top + src.height / 2 - (r.top + r.height / 2);
          const delay = drawIdx++ * 300;
          if (!SDT.Motion?.reduceMotion?.()) animateSafe(rec.slot, [
            { transform: `translate(${dx}px,${dy}px) rotate(9deg) scale(.72)`, opacity: 0 },
            { transform: `translate(${dx * 0.18}px,${dy * 0.18}px) rotate(3deg) scale(1.04)`, opacity: 1, offset: 0.72 },
            { transform: 'translate(0px,0px) rotate(0deg) scale(1)', opacity: 1 },
          ], { duration: 900, delay, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards', composite: 'add' });
          flightMs = Math.max(flightMs, 900 + (drawIdx - 1) * 300);   // drawIdx 已自增：末张 delay=(n-1)×300，旧式多算一档
        }
      } else if (rec.rect) {
        const dx = rec.rect.left + rec.rect.width / 2 - (r.left + r.width / 2);
        const dy = rec.rect.top + rec.rect.height / 2 - (r.top + r.height / 2);
        if (Math.hypot(dx, dy) >= 2) {
          animateSafe(rec.slot, [
            { transform: `translate(${dx}px,${dy}px)` },
            { transform: 'translate(0px,0px)' },
          ], { duration: 210, easing: 'cubic-bezier(.22,.9,.3,1)', composite: 'add' });
        }
      }
      rec.rect = r;
    });
    // —— 移除：本轮不在手牌里的槽位离场（打出/弃置交给克隆飞行，其余下沉淡出） ——
    const keptKeys = new Set(keys);
    handSlots.forEach((rec, key) => {
      if (keptKeys.has(key)) return;
      handSlots.delete(key);
      if (extra?.materialSelection || rec.group.key.startsWith('hand-choice:') || played.has(readCardInstanceUid(rec.card.dataset)) || !rec.slot.isConnected) { rec.slot.remove(); return; }
      animateSafe(rec.slot, [
        { transform: 'translate(0px,0px)', opacity: 1 },
        { transform: 'translateY(46px)', opacity: 0 },
      ], { duration: 200, easing: 'ease-in', fill: 'forwards' });
      schedulePresentationMs(() => rec.slot.remove(), 240);
    });
    // 手牌重建后立即补解码（img 是 lazy）：衍生牌等未走开局预热的卡面防首帧黑窗；
    // 已解码图 decode() 立即兑现，重复调用无副作用。
    if (SDT.Art && SDT.Art.decodeIn) SDT.Art.decodeIn(handLayer);
    // Pose ownership ends on the original play event even when play + draw
    // cancel the flight animation for a card that immediately returns to hand.
    syncSubmittedCardPoses(submitted);
    restoreHandFocus(previousFocus, ordered);
    updateHandAcquisitionFeedback(handLayer.closest('.battle-stage'), snapshot, ordered, previousUids, evs);
    return { flightMs };
  }

  // ---------- 单位区常驻层（架构批次B：玩家/随从/敌人节点不随整屏重渲染重建） ----------
  // 模式照抄手牌常驻层：ovBody 每次渲染整块重建，单位节点由本模块持有、showOverlay
  // 之后 replaceWith/appendChild 挂回新舞台。立绘、血条、意图、状态角标都是常驻节点
  // 内的局部差分更新（按序列化签名 diff，内容没变不重写 innerHTML，图片不重载），
  // 受击抖动/死亡演出（CSS fx-die）/血条宽度过渡因此只播一次、不被重渲染腰斩。
  let selfUnit = null, selfParts = null, selfSig = null;
  const allySlots = new Map();   // key -> { slot, parts, sig }
  const foeSlots = new Map();    // key -> { slot, parts, sig }

  function mountUnitLayer(body, token, mounts) {
    if (mounts && !currentMountOwner(body, token, mounts)) return null;
    const arena = mounts ? ownedMountRoot(mounts, 'arena', '.sts-arena') : null;
    const hud = mounts ? ownedMountRoot(mounts, 'hud', '.sts-hud') : null;
    if (mounts && (!arena || !hud)) return null;
    const selfMount = mounts
      ? (mounts.self = repairOwnedMount(arena, mounts.self, '[data-unit-mount="self"], #btSelf', '', 'self'))
      : body.querySelector('[data-unit-mount="self"]');
    const alliesMount = mounts
      ? (mounts.allies = repairOwnedMount(arena, mounts.allies, '[data-unit-mount="allies"]', 'sts-allies', 'allies'))
      : body.querySelector('[data-unit-mount="allies"]');
    const foesMount = mounts
      ? (mounts.foes = repairOwnedMount(arena, mounts.foes, '[data-unit-mount="foes"]', 'sts-foes', 'foes'))
      : body.querySelector('[data-unit-mount="foes"]');
    if (!alliesMount || !foesMount) return null;
    // 09-24 起同场战斗走 showBattleStage 复用（ovBody 不重建），self 挂载点首轮已被
    // replaceWith(selfUnit) 消耗——selfUnit 仍在原位时直接复用，不能再因找不到挂载点
    // return null：那会把 updateUnits（敌我血条/意图/死亡演出 dead 类差分）整层冻结，
    // 实机表现即老板 09-25 报的「敌人死亡动画和贴图丢失」。
    const selfAnchor = selfMount
      || (selfUnit && selfUnit.isConnected && body.contains(selfUnit) ? selfUnit : null);
    if (!selfAnchor) return null;
    // 战斗实例令牌变了 = 上一场战斗已收尾：清掉旧槽位再开新局（口径同手牌层；
    // 不能用 isConnected 判定——ovBody 每次渲染整块重建，挂载前常驻节点必然脱离文档）
    if (selfUnit && token !== unitBattleToken) {
      allySlots.forEach(rec => rec.slot.remove());
      foeSlots.forEach(rec => rec.slot.remove());
      allySlots.clear(); foeSlots.clear();
      selfUnit = null; selfParts = null; selfSig = null;
    }
    unitBattleToken = token;
    if (!selfUnit) {
      selfUnit = document.createElement('div');
      selfUnit.className = 'sts-unit sts-me';
      selfUnit.id = 'btSelf';
      selfUnit.title = uiText("你自己——治疗 / 净化 / 护盾 / 格挡类卡牌拖到这里打出", "Self. Drop healing, cleanse, shield or block cards here.");
      selfUnit.addEventListener('click', (e) => {
        if (e.target.closest('.sts-equip, .sts-hand-tools')) return;
        const snap = getSnapshot();
        if (snap.pendingItem || snap.slamPending) return;
        clickSelectedTarget('self');
      });
      selfUnit.addEventListener('keydown', onTargetKeydown);
      selfParts = makeUnitSkeleton(selfUnit, { equips: true });
      selfSig = {};
    }
    if (selfAnchor !== selfUnit) selfAnchor.replaceWith(selfUnit);
    if (mounts) mounts.self = selfUnit;
    // A rebuilt HUD owns the fresh tools; the retained player may still carry the
    // previous stage's tools. Replace those rather than selecting them first.
    // Incremental renders have no HUD placeholder and keep the live tools intact.
    const toolsHost = selfParts.actions;
    const cachedTools = mounts?.tools;
    const validTools = cachedTools && (cachedTools.parentElement === hud || cachedTools.parentElement === toolsHost || cachedTools.parentElement === selfUnit);
    if (validTools) ensureMountClass(cachedTools, 'sts-hand-tools');
    const careerTools = mounts
      ? (validTools ? cachedTools : hud.querySelector(':scope > .sts-hand-tools') || toolsHost.querySelector(':scope > .sts-hand-tools') || selfUnit.querySelector(':scope > .sts-hand-tools')
        || (cachedTools?.nodeType === 1 ? cachedTools : null))
      : body.querySelector('.sts-hud > .sts-hand-tools') || toolsHost.querySelector(':scope > .sts-hand-tools');
    if (careerTools) ensureMountClass(careerTools, 'sts-hand-tools');
    if (careerTools && careerTools.parentElement !== toolsHost) {
      const previousTools = toolsHost.querySelector(':scope > .sts-hand-tools');
      if (previousTools) previousTools.replaceWith(careerTools);
      else toolsHost.prepend(careerTools);
    }
    if (mounts) mounts.tools = careerTools;
    return { alliesMount, foesMount };
  }
  // 单位固定骨架：立绘、脚下生命条与技能/装备共同行、上方属性/状态/意图，各段按签名差分。
  function makeUnitSkeleton(slot, opts = {}) {
    const parts = {};
    if (opts.intent) {
      parts.intent = document.createElement('div');
      parts.intent.className = 'sts-intent';
      parts.intent.style.display = 'none';
    }
    parts.fig = document.createElement('div');
    parts.fig.className = 'sts-figure';
    slot.appendChild(parts.fig);
    const np = document.createElement('div');
    np.className = 'sts-nameplate';
    parts.head = document.createElement('div');
    parts.head.className = 'sts-headrow';
    if (opts.intent) {
      parts.head.tabIndex = 0;
      parts.head.setAttribute('data-ui-tip', '');
      parts.head.addEventListener('click', event => event.stopPropagation());
      parts.head.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); }
      });
    }

    parts.hp = document.createElement('div');
    parts.hp.className = 'bt-hpwrap sts-hp';
    parts.hpGhost = document.createElement('i');   // STS2 式幽灵条：掉血时延迟收缩的黄尾
    parts.hpGhost.className = 'sts-hp-ghost';
    parts.hpBar = document.createElement('i');
    parts.hpBar.className = 'sts-hp-main';
    parts.hpTxt = document.createElement('span');
    parts.armor = document.createElement('b');
    parts.armor.className = 'sts-hp-armor';
    parts.armor.hidden = true;
    parts.hp.appendChild(parts.hpGhost);
    parts.hp.appendChild(parts.hpBar);
    parts.hp.appendChild(parts.hpTxt);
    parts.hp.appendChild(parts.armor);
    parts.vitals = document.createElement('div');
    parts.vitals.className = 'sts-unit-vitals';
    parts.vitals.appendChild(parts.hp);
    slot.appendChild(parts.vitals);
    (opts.intent ? parts.vitals : np).appendChild(parts.head);
    if (!opts.intent) {
      parts.stats = document.createElement('div');
      parts.stats.className = 'sts-stats';
      np.appendChild(parts.stats);
    }
    parts.chips = document.createElement('div');
    parts.chips.className = 'sts-chips';
    np.appendChild(parts.chips);
    if (opts.equips) {
      parts.actions = document.createElement('div');
      parts.actions.className = 'sts-unit-actions';
      parts.actions.setAttribute('role', 'group');
      parts.actions.setAttribute('aria-label', uiText("技能与装备", "Skills and Equipment"));
      parts.equips = document.createElement('div');
      parts.equips.className = 'sts-equips';
      parts.equips.style.display = 'none';
      parts.actions.appendChild(parts.equips);
      parts.vitals.appendChild(parts.actions);
    }
    // Head-level information has its own anchor; HP and equipment stay below
    // the figure, so growing equipment rows cannot move or cover combat status.
    // Enemy details belong to the name; intent icons remain passive readouts.
    if (parts.intent) np.appendChild(parts.intent);
    slot.appendChild(np);
    return parts;
  }
  // 差分工具：html 变了才重写 innerHTML
  function setSection(el, sig, key, html) {
    if (sig[key] === html) return;
    sig[key] = html;
    el.innerHTML = SDT.Icons.rich(html);
  }
  function setStatusSection(el, sig, html) {
    if (sig.chips === html) return;
    sig.chips = html;
    reconcileStatusChips(el, html, value => SDT.Icons.rich(value));
  }
  // Compare live DOM values so retained or externally changed nodes stay authoritative.
  // Unlike optional hand attributes, native metadata setters stringify null/undefined.
  function setUnitAttribute(node, name, value) {
    const text = String(value);
    if (node.getAttribute(name) !== text) node.setAttribute(name, text);
  }
  function setUnitVariable(node, name, value) {
    const text = String(value);
    if (node.style.getPropertyValue(name) !== text) node.style.setProperty(name, text);
  }
  // 血条局部更新：主条快速过渡；幽灵条走自身延迟过渡形成掉血拖尾（STS2 NHealthBar 口径）。
  // 首次填充禁用两条的过渡，避免从空/满状态滑到位
  function setUnitHP(parts, sig, hp, maxHp, instantBars) {
    const current = finiteNumber(hp) ?? 0;
    const maximum = finiteNumber(maxHp);
    const ratio = maximum ? finiteNumber(current / maximum * 100) : null;
    const pct = Math.max(0, ratio ?? 0).toFixed(1) + '%';
    const txt = Math.max(0, current) + '/' + (maximum ?? '—');
    if (sig.hpPct !== pct) {
      sig.hpPct = pct;
      setHealthBarWidth([parts.hpBar, parts.hpGhost], pct, instantBars);
    }
    if (sig.hpTxt !== txt) { sig.hpTxt = txt; parts.hpTxt.textContent = txt; }
  }
  function updateUnits(mounts, snapshot, ctx) {
    setRunTopBarBattleStats(UI, snapshot);
    const instantBars = [];
    ctx = { ...ctx, devSample: !!snapshot.opts?.devSample, battleToken: snapshot.battleToken,
      turn: snapshot.turn || 1, playerStatus: snapshot.pstat?.status || null };
    try {
      updateSelfUnit(snapshot, ctx, instantBars);
      updateAllies(mounts.alliesMount, snapshot.allies || [], instantBars);
      updateFoes(mounts.foesMount, snapshot.foes || [], ctx, instantBars);
    } finally {
      commitInstantHealthBars(instantBars);
    }
  }
  function updateSelfUnit(snapshot, ctx, instantBars) {
    const { player, pdef, pstat, equipped } = snapshot;
    const sig = selfSig;
    const playerIdentity = player.characterId || player.myClass;
    const portrait = characterFor(playerIdentity) && SDT.Art.classArt(playerIdentity);
    setSection(selfParts.fig, sig, 'fig', portrait || SDT.Icons.img('helmet'));
    const sourceName = characterName(playerIdentity);
    const playerName = sourceName === '无' ? uiText('无', 'Wu') : translateGameText(sourceName);
    selfUnit.toggleAttribute('data-roster-art', !!portrait);
    setSection(selfParts.head, sig, 'head', playerIdentity ? esc(playerName) : '');
    setUnitAttribute(selfUnit, 'data-character-id', player.characterId || '');
    setUnitAttribute(selfParts.fig, 'role', 'img');
    setUnitAttribute(selfParts.fig, 'aria-label', playerName);
    const playerImage = selfParts.fig.querySelector('img');
    if (playerImage) setUnitAttribute(playerImage, 'alt', playerName);
    setUnitHP(selfParts, sig, player.hp, player.maxHp, sig.init ? undefined : instantBars);
    if (selfParts.armor.hidden !== !(pdef.armor > 0)) selfParts.armor.hidden = !(pdef.armor > 0);
    const armorText = uiText(`甲 ${pdef.armor || 0}`, `Armor ${pdef.armor || 0}`);
    if (selfParts.armor.textContent !== armorText) selfParts.armor.textContent = armorText;
    setUnitAttribute(selfParts.armor, 'aria-label', uiText(`护甲 ${pdef.armor || 0}`, `Armor ${pdef.armor || 0}`));
    // 常驻显示合计，强化来源可聚焦查看；护甲已在生命栏旁显示。
    setSection(selfParts.stats, sig, 'stats', playerCombatStatsHTML(player, pdef, pstat.status));
    setStatusSection(selfParts.chips, sig, curseChips(pstat.status) + (snapshot.playerEffects || []).map(effect =>
      `<span class="bt-buff" tabindex="0" data-status-key="effect:${escAttr(effect.key)}" data-player-effect="${escAttr(effect.key)}" data-term="${escAttr(effect.key)}" data-ui-tip data-ui-tip-title="${escAttr(effect.name)}" data-ui-tip-text="${escAttr(effect.description)}" data-ui-tip-note="${escAttr(effect.duration)}">[[icon:${escAttr(effect.icon)}]] ${esc(effect.name)} ${esc(effect.duration)}</span>`).join(' '));
    // 状态挂件（P2）：玩家自己被冰冻时同样点亮常驻状态光
    selfUnit.classList.toggle('fx-frozen', (pstat.status.freeze || 0) > 0);
    const pendingCard = ctx.pendingTarget && findCard(ctx.pendingTarget.uid);
    const clickCard = clickSelectedUid != null && findCard(clickSelectedUid);
    const cardTargetUid = pendingCard && targetSide(pendingCard.card) === 'self' ? ctx.pendingTarget.uid
      : clickCard && targetSide(clickCard.card) === 'self' ? clickSelectedUid : null;
    setTargetable(selfUnit, cardTargetUid != null && commands.getCardPlayAvailability(cardTargetUid, 'self').status !== 'rejected', uiText(`${playerName}，自己，按 Enter 确认目标`, `${playerName}, self, press Enter to confirm target`));
    if (!selfUnit.classList.contains('can-target')) selfUnit.setAttribute('aria-label', uiText(`${playerName}，自己`, `${playerName}, self`));
    // 已穿戴装备（2026-09-09 老板 #9）：名称 + 说明 tooltip；带限定技能的可点击发动
    const equipsHTML = (equipped || []).map(e => equipmentInfoHTML(e, snapshot.busy, snapshot)).join('');
    setSection(selfParts.equips, sig, 'equips', equipsHTML);
    const equipsDisplay = equipsHTML ? '' : 'none';
    if (selfParts.equips.style.display !== equipsDisplay) selfParts.equips.style.display = equipsDisplay;
    sig.init = true;
  }
  // 随从替你承伤、每回合自动攻击；旧召唤名称也可匹配现行形象。
  function allyFigure(name) {
    if (SDT.game?.nestActive) return SDT.Icons.img('runner');
    const source = {
      '米高芬': 'assets/portraits/allies/migaofen-v1.webp',
      '步兵': 'assets/portraits/allies/migaofen-v1.webp',
      '联邦巡防兵': 'assets/portraits/allies/federal-patrol-v1.webp',
      '联邦射手': 'assets/portraits/allies/federal-shooter-v1.webp',
      '封锁线枪手': 'assets/portraits/enemies/archer.webp',
      '截道拾荒者': 'assets/portraits/enemies/bandit.webp',
      '硬化感染者': 'assets/portraits/enemies/orc_axe.webp',
      '增生感染者': 'assets/portraits/enemies/grass_el.webp',
      '封锁线突击兵': 'assets/portraits/enemies/cavalry.webp',
      '裂颚匍行体': 'assets/portraits/enemies/wolf_rider.webp',
      '板壳畸变体': 'assets/portraits/enemies/orc_axe.webp',
      '囊生畸变体': 'assets/portraits/enemies/grass_el.webp',
      '灼囊畸变体': 'assets/portraits/enemies/fire_el.webp',
      '渗蚀畸变体': 'assets/portraits/enemies/water_el.webp',
      '封街巨躯': 'assets/portraits/enemies/dragon.webp',
      '封控指挥官': 'assets/portraits/enemies/boss_general.webp',
      '囊巢母体': 'assets/portraits/enemies/boss_orc.webp',
      '隔离区看守': 'assets/portraits/enemies/boss_elem.webp',
      '拾能囊虫': 'assets/portraits/enemies/greedy_imp.webp',
      '覆板缄默者': 'assets/portraits/enemies/tin_mute.webp',
      '封识信徒': 'assets/portraits/enemies/cultist.webp',
      '黑诊配药人': 'assets/portraits/enemies/fake_apothecary.webp',
      '封印肢体': 'assets/portraits/allies/sealed-limb-v1.webp',
    }[name];
    return typeof source === 'string'
      ? `<img class="ally-portrait" src="${assetUrl(source)}" alt="" draggable="false" decoding="async">`
      : SDT.Icons.img('runner');
  }

  function updateAllies(mount, allies, instantBars) {
    mount.style.display = allies.length ? '' : 'none';
    const ordered = [];
    const seen = {};
    allies.forEach((a, i) => {
      const base = a.name || ('ally' + i);
      seen[base] = (seen[base] || 0) + 1;
      const key = base + '#' + seen[base];
      let rec = allySlots.get(key);
      if (!rec) {   // 断连的旧槽位直接复用（末尾 appendChild 挂回），弹层返回后仍是同一节点
        const slot = document.createElement('div');
        slot.className = 'sts-unit sts-ally';
        slot.title = uiText("你的随从：优先替你承受伤害，每回合自动攻击敌人", "Your ally takes damage for you and attacks automatically each turn.");
        rec = { slot, parts: makeUnitSkeleton(slot), sig: {}, key };
        allySlots.set(key, rec);
      }
      rec.slot.classList.toggle('dead', !!a.dead);
      rec.slot.dataset.allyI = i;
      setSection(rec.parts.fig, rec.sig, 'fig', allyFigure(a.name));
      const allyName = battleText(a.name);
      rec.slot.setAttribute('aria-label', uiText(`${allyName}，你的随从`, `${allyName}, your ally`));
      rec.parts.fig.setAttribute('role', 'img');
      rec.parts.fig.setAttribute('aria-label', allyName);
      // 无攻血场面物件（封印肢体，同天国之门口径）：不显示血条与攻击力
      rec.parts.vitals.hidden = !!a.statless;
      rec.parts.stats.parentElement.hidden = !!a.statless;
      if (a.statless) {
        setSection(rec.parts.stats, rec.sig, 'stats', '');
      } else {
        setUnitHP(rec.parts, rec.sig, a.hp, a.maxHp, rec.sig.init ? undefined : instantBars);
        setSection(rec.parts.stats, rec.sig, 'stats', uiText(`[[icon:swords]] 攻 ${finiteNumber(a.atk) ?? '—'}`, `[[icon:swords]] ATK ${finiteNumber(a.atk) ?? '—'}`));
      }
      setSection(rec.parts.head, rec.sig, 'head', esc(allyName));
      setStatusSection(rec.parts.chips, rec.sig, curseChips(a.status || {}, {compact:true}));
      rec.sig.init = true;
      ordered.push(rec);
    });
    // 移除消失的随从；实际 DOM 顺序一致时保留节点原位，避免无效搬移。
    const kept = new Set(ordered.map(r => r.key));
    allySlots.forEach((rec, key) => {
      if (!kept.has(key)) { rec.slot.remove(); allySlots.delete(key); }
    });
    if (mount.children.length !== ordered.length || ordered.some((rec, i) => mount.children[i] !== rec.slot)) {
      ordered.forEach(rec => mount.appendChild(rec.slot));
    }
  }
  // 敌方单位（右下站立横排；意图气泡在头顶；词缀角标；免伤高亮）
  function updateFoes(mount, foes, ctx, instantBars) {
    setUnitVariable(mount, '--battle-foe-count', String(Math.max(1, foes.length)));
    setUnitAttribute(mount, 'data-count', String(foes.length));
    const portraits = foes.map(foe => {
      const planar = planarEnemyPortrait(foe.id);
      if (planar) return { ...planar, imageScale:1, bottom:0, x:-50 };
      return enemyPortraitProfile(foe.id) || {
        height:ctx.isBoss ? 318 : 236, aspect:.65, imageScale:1, bottom:0, x:-50,
      };
    });
    // All bodies share one fitted unit. Wide silhouettes must not be scaled
    // down again by their individual slot while narrow silhouettes keep height.
    const packWidth = portraits.reduce((sum, portrait) => sum + Math.max(180, portrait.height * portrait.aspect) + 24, 0);
    setUnitVariable(mount, '--enemy-pack-width', Math.max(1, packWidth));
    setUnitVariable(mount, '--enemy-pack-gaps', `${Math.max(0, foes.length - 1) * 28}px`);
    const ordered = [];
    const seen = {};
    foes.forEach((f, idx) => {
      const portrait = portraits[idx];
      const displayName = translateGameText(battleEnemyName(f));
      const base = f.id || f.name || ('foe' + idx);
      seen[base] = (seen[base] || 0) + 1;
      const key = base + '#' + seen[base];
      let rec = foeSlots.get(key);
      if (!rec) {   // 断连的旧槽位直接复用（末尾 appendChild 挂回），弹层返回后仍是同一节点
        const slot = document.createElement('div');
        slot.className = 'sts-unit sts-foe bt-foe';
        rec = { slot, parts: makeUnitSkeleton(slot, { intent: true }), sig: {}, key };
        // 常驻节点只绑一次点击：砸击/药水点选（需求 #9 / 药水栏）——点击时读实时快照防闭包过期
        slot.addEventListener('click', () => {
          const snap = getSnapshot();
          if (snap.dartPending) {
            if (!slot.classList.contains('dead')) resolveDart(slot.dataset.eidx);
            return;
          }
          if (snap.slamPending) {
            if (!slot.classList.contains('dead')) resolveSlam(slot.dataset.eidx);
            return;
          }
          if (snap.pendingItem) {
            if (!slot.classList.contains('dead')) useItemCmd(snap.pendingItem.uid, slot.dataset.eidx);
            return;
          }
          if (!slot.classList.contains('dead')) clickSelectedTarget('enemy', +slot.dataset.eidx);
        });
        slot.addEventListener('keydown', onTargetKeydown);
        foeSlots.set(key, rec);
      }
      const slot = rec.slot, parts = rec.parts, sig = rec.sig;
      // Damage feedback stages hpBefore on this persistent node. An overlay can replace
      // ovBody before queued hpAfter feedback finds the foe again, leaving the detached
      // node stale while this signature still matches the authoritative snapshot.
      // Reconcile the whole HP presentation when that node is mounted again.
      const reattached = !slot.isConnected;
      if (reattached) { sig.hpPct = null; sig.hpTxt = null; }
      const aff = f.affix && AFFIX_META[f.affix];
      if (slot.hasAttribute('title')) slot.removeAttribute('title');
      const immune = aegisBlocked(f);
      slot.classList.toggle('dead', !!f.dead);
      slot.classList.toggle('bt-death-pending', !!f.deathFxPending);
      slot.classList.toggle('aegis', !!immune);
      const pendingCard = ctx.pendingTarget && findCard(ctx.pendingTarget.uid);
      const clickCard = clickSelectedUid != null && findCard(clickSelectedUid);
      const cardTargetUid = pendingCard && targetSide(pendingCard.card) === 'enemy' ? ctx.pendingTarget.uid
        : clickCard && targetSide(clickCard.card) === 'enemy' ? clickSelectedUid : null;
      const cardTargetsEnemy = cardTargetUid != null
        && commands.getCardPlayAvailability(cardTargetUid, idx).status !== 'rejected';
      // W5-06（2026-09-27 R2）：道具按目标侧过滤——自用道具不再高亮敌人（与 aim.js 同式）
      // 反馈1021·9：点选态判据取 itemTargetSideFor（usePotion 进点选的同一条规则），
      // targetSideFor 对只有 rules.bag.use 的药水恒 null → 一个敌人都不亮，点选永远收不了口。
      const itemTargetsEnemy = !!(ctx.pendingItem && ctx.pendingItem.card && itemTargetSideFor(ctx.pendingItem.card) === 'enemy');
      setTargetable(slot, !!(cardTargetsEnemy || itemTargetsEnemy || ctx.slamPending || ctx.dartPending) && isTargetableEnemy(f, idx, ctx.pendingTarget?.excludedTargetIndex), uiText(`${displayName}，按 Enter 确认目标`, `${displayName}, press Enter to confirm target`));   // dartPending：血毒双镖二段点选也高亮（2026-09-17 留言）
      if (!slot.classList.contains('can-target')) slot.setAttribute('aria-label', `${displayName}${f.dead ? uiText("，已倒下", ", defeated") : uiText("，敌方单位", ", enemy unit")}`);
      setUnitAttribute(slot, 'data-foe-id', f.id || f.name);
      setUnitVariable(slot, '--enemy-body-height', portrait.height);
      setUnitVariable(slot, '--enemy-body-width', portrait.height * portrait.aspect);
      setUnitVariable(slot, '--enemy-body-aspect', portrait.aspect);
      setUnitVariable(slot, '--enemy-image-scale', portrait.imageScale);
      setUnitVariable(slot, '--enemy-art-bottom', portrait.bottom);
      setUnitVariable(slot, '--enemy-art-x', `${portrait.x}%`);
      setUnitAttribute(slot, 'data-eidx', idx);
      setUnitVariable(slot, '--foe-idle-phase', `${-(idx * 0.61)}s`);
      // 冰冻敌人显示专用意图图标（2026-09-09 玩法定版）：冰冻中无法行动，
      // 用冰晶图标替换原攻击/蓄力预告，解冻后恢复正常意图显示
      const frozen = !f.dead && f.status && (f.status.freeze || 0) > 0;
      // 状态挂件（P2）：诅咒持续期间的常驻视觉——冰冻青晶边光
      slot.classList.toggle('fx-frozen', frozen);
      /** @type {{icon: string, label: string, damage?: number | null, kind: string, hits?: number, totalDamage?: number, bleedBonus?: number}[]} */
      const intents = frozen
        ? [{ icon: '[[icon:status-freeze]]', label: uiText("冰冻·无法行动", "Frozen · Unable to Act"), damage: null, kind: 'frozen' }]
        // 意图伤害渲染时现算（U12-b/2026-09-29 夜班 F2）：foe.intent 仍是回合末快照
        // （快照序列化/读档/AI 顾问消费契约不动），角标按实时 foe.atk+玩家流血重算——
        // 玩家回合内挂 atkDown 后显示值与 playerTakeHit 实伤一致（STS2 RefreshIntents 的渲染层等价）。
        : intentViewModel(calculateEnemyIntent(f, ctx.turn || 1, ctx.playerStatus))
          .map(intent => ({ ...intent, label: translateGameText(intent.label) }));
      // All enemies share one visible name and one hover/focus explanation.
      slot.classList.toggle('is-elite', !!f.elite);
      setSection(parts.head, sig, 'head', `${f.elite ? uiText("<span class=\"battle-elite-label\">精英</span>", "<span class=\"battle-elite-label\">Elite</span>") : ''}${esc(displayName)}`);
      setUnitAttribute(parts.head, 'data-ui-tip-title', displayName);
      setUnitAttribute(parts.head, 'data-ui-tip-text', enemyDetails(f, intents, Combat, aff));
      if (!f.dead && intents.length) {
        setSection(parts.intent, sig, 'intent',
          intents.map(intent => {
            // 摘要保留复合效果；流血加成来源与多段总伤仍在完整说明中。

            const actionText = intent.damage == null ? '' : `${intent.damage}${intent.hits > 1 ? `×${intent.hits}` : ''}`;
            return `<span class="bt-intent-part" data-intent-kind="${escAttr(intent.kind)}">${intent.icon}<span class="bt-intent-short"><span class="bt-intent-action">${esc(actionText)}</span></span></span>`;
          }).join(''));
        setUnitAttribute(parts.intent, 'aria-label', uiText(`${displayName}的意图：${intentSummary(intents)}`, `${displayName}’s intent: ${intentSummary(intents)}`));
        if (parts.intent.style.display !== '') parts.intent.style.display = '';
        // W5-03（2026-09-27 R2，B-4）：一次性解释图例；QA/devSample 与玩家偏好隔离。
        try { showIntentLegend({ devSample: !!ctx.devSample, battleToken: ctx.battleToken }); }
        catch { /* 页面销毁等 DOM 异常时不影响战斗渲染 */ }
      } else if (parts.intent.style.display !== 'none') parts.intent.style.display = 'none';
      setSection(parts.fig, sig, 'fig', f.id && SDT.Art.has(f.id)
        ? (SDT.Art.battleMonsterArt?.(f.id) || SDT.Art.monsterArt(f.id)) : SDT.Icons.img('slime'));
      setStatusSection(parts.chips, sig, f.dead ? '' : curseChips(f.status || {}, { compact:true }));
      setUnitAttribute(parts.fig, 'role', 'img');
      setUnitAttribute(parts.fig, 'aria-label', displayName);
      const foeImage = parts.fig.querySelector('img');
      if (foeImage) setUnitAttribute(foeImage, 'alt', displayName);
      // Name and attack readout stay above the figure; HP stays at the feet.
      setUnitHP(parts, sig, f.hp, f.maxHp, reattached || !sig.init ? instantBars : undefined);
      sig.init = true;
      ordered.push(rec);
    });
    // 移除消失的敌人 + 按数组序重排（appendChild 已连接节点只是搬移，不重建）
    // 09-25：顺序没变的槽位不再重复 appendChild——同节点搬移会重置 CSS 动画，
    // 把 fx-die/foeDieVanish 死亡演出反复打回起点，尸体永远停在白闪前收不了尾。
    const kept = new Set(ordered.map(r => r.key));
    foeSlots.forEach((rec, key) => {
      if (!kept.has(key)) { rec.slot.remove(); foeSlots.delete(key); }
    });
    ordered.forEach((rec, i) => {
      if (mount.children[i] !== rec.slot) mount.appendChild(rec.slot);
    });
  }

export { mountHandLayer, updateHand, mountUnitLayer, updateUnits, showIntentLegend, HAND_PAGE_SIZE };
