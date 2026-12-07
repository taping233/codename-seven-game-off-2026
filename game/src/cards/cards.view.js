/* ============================================================
 * cards.view.js —— 卡牌视觉渲染（卡面 / 卡背 HTML）
 *
 * 从 cards.js 外迁（2026-09-11 架构批次 1：视图与数据分离）。
 * 只读消费 SDT.Cards 的数据 API 与 SDT.Icons / SDT.Art 资产映射；
 * cards.js 在 SDT.Cards 上保留同名转发属性，既有调用方不受影响。
 * ============================================================ */
import SDT from '../core/sdt-facade.js';
import { termKeyFor } from '../ui/term-tips.js';
import { ENGLISH_TERM_KEYWORDS } from '../ui/term-definitions.js';
import { esc, escAttr } from '../core/shared.js';
import { spellDamageBonus } from './card-description-text.js';
import { displayCardName, localizedCardDescription } from './card-language.js';
import { gameLanguage, translateGameText, uiText } from '../ui/game-language.js';
import { cardFramePresentation } from './card-frame-presentation.js';
import { liveCardOptions, readDisplayNumber, isDisplayNumberUnavailable } from './card-state-presentation.js';

// 描述富文本：对原文识别数字、术语与句首关键字，再逐段转义。
// 不对生成的 HTML 二次替换，避免把 &#39; 等转义实体拆成数值标签。
// 时点短语整体标蓝（2026-09-16 留言）：「对战开始时/回合开始时/回合结束时」必须排在
// 「回合」等单词前面，交替分支按序尝试，长词才会整体命中而不是只染前两个字。
// （09-23 自 buildCardHTML 体内上移模块顶层并导出——选片台描述复用，卡面行为不变。）
const DESC_TERMS = ['对战开始时', '回合开始时', '回合结束时', '攻击伤害', '法术伤害', '固定伤害', '真实伤害', '冰冻', '冻结', '中毒', '流血', '破甲', '护甲', '法伤', '招式', '潜行', '生命', '伤害', '诅咒', '净化', '沉默', '禁疗', '充能', '注能', '发现', '限定', '主动技能', '消耗', '装备', '牌库', '回合', '弃牌', '抽牌', '能量'];
// 词表与数值规则只编译一次；matchAll 复制正则状态，反复渲染不共享游标。
const englishTerms = Object.keys(ENGLISH_TERM_KEYWORDS).sort((a, b) => b.length - a.length);
const DESC_TOKEN_RE = new RegExp('(' + DESC_TERMS.join('|') + '|\\b(?:' + englishTerms.join('|') + ')\\b)|([⁺⁻+-]?[0-9]+(?:\\.[0-9]+)?)', 'gi');
function richDescriptionFragment(text) {
  let html = '', offset = 0;
  for (const match of text.matchAll(DESC_TOKEN_RE)) {
    html += esc(text.slice(offset, match.index));
    if (match[1]) {
      // 具体伤害类型与机制词保留全局委托讲解；常识词保持纯高亮。
      const word = match[1], key = termKeyFor(word);
      html += key ? `<i class="d-term" data-term="${key}">${esc(word)}</i>` : `<i class="d-term">${esc(word)}</i>`;
    } else html += `<b class="d-num">${esc(match[2])}</b>`;
    offset = match.index + match[0].length;
  }
  return html + esc(text.slice(offset));
}
// 内容键避免同 id 改描述后命中旧文案；限制条数和原文长度，定制长文仍正常渲染。
const richDescriptionMemo = new Map();
const RICH_DESCRIPTION_LIMIT = 256;
const RICH_DESCRIPTION_MAX_LENGTH = 2048;
/** @param {*} desc
 * @param {*} [cardId]
 * @param {*} [card]
 * @param {import('./battle-value-context.js').BattleValues | null} [battleValues]
 * @param {import('./card-state-presentation.js').CardDisplayContext | null} [context]
 */
export function descRich(desc, cardId, card, battleValues, context) {
  return richResolvedDescription(localizedCardDescription(desc, cardId, card, battleValues, context));
}

// 已解析的纯文本只做转义与富文本标记；调用方不应再次套用战斗数值加成。
export function richResolvedDescription(text) {
  if (richDescriptionMemo.has(text)) return richDescriptionMemo.get(text);
  const keyword = text.match(/^([^<>：\n]{1,10})：/);
  const html = keyword
    ? `<b class="d-kw">${richDescriptionFragment(keyword[0])}</b>${richDescriptionFragment(text.slice(keyword[0].length))}`
    : richDescriptionFragment(text);
  if (text.length <= RICH_DESCRIPTION_MAX_LENGTH) {
    if (richDescriptionMemo.size >= RICH_DESCRIPTION_LIMIT) richDescriptionMemo.delete(richDescriptionMemo.keys().next().value);
    richDescriptionMemo.set(text, html);
  }
  return html;
}

// 卡背渲染：backId 缺省 = 当前存档装备的卡背（未选档时回退默认）。
// 样式类 hb-* 定义在 index.html；cls 控制尺寸场景（如缩略图）。
export function cardBackHTML(backId, cls) {
  const backs = SDT.Cards.CARD_BACKS;
  let id = backId;
  if (!id) {
    try { id = window.SDT.Base ? window.SDT.Base.backSel() : 'classic'; }
    catch { id = 'classic'; }
  }
  const bd = backs.find(b => b.id === id) || backs[0];
  return `<div class="hs-back hb-${bd.id}${cls ? ' ' + cls : ''}">` +
    `<i class="hsb-frame"></i><span class="hsb-emblem">${SDT.Icons.img(bd.icon || 'cards')}</span><i class="hsb-shine"></i></div>`;
}

// 卡面渲染（em 布局，cls 控制尺寸 sm/lg/xl；game.js / battle.js 共用）
// opts.hideCost：隐去左上角费用角标——仅对 NO_COST_TYPES 生效（背包/搜刮点等界面传 true，卡牌库不传）
// opts.costOverride：{ v } 战斗内实际费用（2026-09-09 需求 #16）——降低 = 绿字，提高 = 红字
// cardHTML 结果缓存：战斗手牌每次 requestBattleRender 都对每叠卡重算 HTML 再签名
// diff 丢弃，其中 rarityOf 对衍生牌全量扫卡库（233+ 张）——渲染路径上反复白算。
// 以卡对象为键的 WeakMap 安全性：对局内卡对象字段不原地改（费用/伤害变化走 opts
// 传入，见 costOverride/dmgOverride）；制作坊 upsert 是整卡替换新对象，旧键随之作废。
// opts 不同的调用（hideCost/low/放大查看）各自命中不同 key，互不污染。
// 规则字段生成的描述参与 key，数值变化不会命中旧文案。
const cardHTMLMemo = new WeakMap();
// 卡库对象可存活整个会话，动态费用/加伤的旧变体只保留最近生成的 32 份。
const CARD_HTML_VARIANTS_LIMIT = 32;
/** @param {*} c
 * @param {*} [cls]
 * @param {{battleValues?: import('./battle-value-context.js').BattleValues | null, context?: import('./card-state-presentation.js').CardDisplayContext | null, [key: string]: any}} [opts]
 */
export function cardHTML(c, cls, opts) {
  const sourceOptions = opts;
  const context = opts?.context;
  // Exclude context without invoking other option getters before their normal use.
  if (opts) {
    const descriptors = Object.getOwnPropertyDescriptors(opts);
    delete descriptors.context;
    opts = Object.create(Object.getPrototypeOf(opts), descriptors);
  }
  opts = liveCardOptions(c, opts, context);
  const description = localizedCardDescription(c.desc, c.id, c, opts?.battleValues, context);
  let key;
  try {
    key = gameLanguage() + '|' + (cls || '') + '|' + JSON.stringify(opts || null, (_name, value) => {
      // A reference back to the original options could expose its context again.
      if (sourceOptions && value === sourceOptions) throw new TypeError('Circular card options');
      if (isDisplayNumberUnavailable(value)) throw new TypeError('Unavailable display cost');
      return value;
    }) + '|' + description;
  }
  catch { return buildCardHTML(c, cls, opts, description); }   // opts 含循环引用等异常：放弃缓存直算
  let variants = cardHTMLMemo.get(c);
  if (variants?.has(key)) return variants.get(key);
  const html = buildCardHTML(c, cls, opts, description);
  if (!variants) {
    variants = new Map();
    cardHTMLMemo.set(c, variants);
  }
  if (variants.size >= CARD_HTML_VARIANTS_LIMIT) variants.delete(variants.keys().next().value);
  variants.set(key, html);
  return html;
}

function buildCardHTML(c, cls, opts, description) {
  // 2026-09-28 代码线：体内同名局部 esc/escAttr（3 字符/缺单引号）已删，统一走顶层 core/shared 满配版
  const hideCost = c.type === '资源' || (!!(opts && opts.hideCost) && SDT.Cards.NO_COST_TYPES.includes(c.type));
  const costBase = (opts && opts.costOverride && opts.costOverride.base != null)
    ? readDisplayNumber(opts.costOverride.base, 'unary') : readDisplayNumber(c._baseCost ?? c.cost ?? 0, 'unary');
  const currentCost = readDisplayNumber(opts?.costOverride?.v ?? c.cost ?? 0, 'unary');
  const costMod = currentCost !== null && costBase !== null && currentCost !== costBase
    ? { v: currentCost, base: costBase, down: currentCost < costBase } : null;
  const dmg = readDisplayNumber(c.dmg || 0, 'unary');
  const isDmgType = SDT.Cards.DMG_TYPES.includes(c.type);
  // 稀有度展示（2026-09-04 定版）：有效稀有度一律经 rarityOf 推导——
  // 能力卡与其衍生牌 = 棱彩（rv-prism 渐变流转，传说英雄走金光变体 rv-gold）；
  // 衍生物继承创造者稀有度；攻击词条允许负数字。
  const ro = SDT.Cards.rarityOf(c);
  const isPrism = ro === '棱彩';
  const rvCls = isPrism
    ? ('rv-prism' + ((c.rarity === '传说' ||
        (c.tokenOf && (SDT.Cards.all().find(x => x.id === c.tokenOf) || {}).rarity === '传说')) ? ' rv-gold' : ''))
    : 'rv' + Math.max(0, SDT.Cards.RARITIES.indexOf(ro));
  const ti = Math.max(0, SDT.Cards.TYPES.indexOf(c.type));
  const showDmg = isDmgType && dmg !== null && (dmg > 0 || (dmg < 0 && c.dmgType === 'attack'));
  let mark = showDmg ? SDT.Cards.dmgMark(c.dmgType, dmg) : null;
  // 战斗内法伤加成同步（2026-09-09 需求）：卡面描述的数值随加成实时增加，
  // 数字略微放大以示区别——由 battle.view 传入 dmgOverride = { bonus }
  const dmgOverride = opts && opts.dmgOverride;
  const dmgUp = !!(showDmg && dmgOverride && (readDisplayNumber(dmgOverride.bonus || 0, 'unary') ?? 0) > 0);
  const bonus = dmgUp ? c.dmgType === 'spell' ? spellDamageBonus(c, dmgOverride.bonus) : dmgOverride.bonus : 0;
  if (dmgUp) mark = SDT.Cards.dmgMark(c.dmgType, dmg + bonus);
  const ghostDmg = !showDmg && dmg !== null && isDmgType && c._preview;
  // 桌游道具卡的币值角标（右下角金色硬币）
  const val = SDT.Cards.sellPrice(c);
  const showVal = !opts?.hideValue;
// 框色=职业（2026-09-12 v3 卡面定调）：战士赤铁/侠客青锋/法师秘法/牧师圣辉/降临者虚空，
// 无职业卡不带 cf-* 落到默认青灰；颜色变量见 winter.css 末尾 v3 卡框块。
const CF_SLUGS = { '战士': 'cf0', '侠客': 'cf1', '法师': 'cf2', '牧师': 'cf3', '降临者': 'cf4' };
// 长描述按长度降级字号（B5）：≥22 字收一档、≥32 字两档，防 sm 卡面底部裁字；
// 正文始终保留全文；共用样式按密度缩放并在阅读区内滚动。
function descLenCls(description) {
  const n = description.length;
  return n >= 32 ? ' long xlong' : n >= 22 ? ' long' : '';
}
// 无正文时的效果提示；有正文的卡面避免重复展示相同词条。
const drawN = readDisplayNumber(c.draw || 0, 'unary'), infN = readDisplayNumber(c.infuse || 0, 'unary');
  const healN = readDisplayNumber(c.heal || 0, 'unary'), armN = readDisplayNumber(c.armor || 0, 'unary');
  const kwArr = [];
  if (drawN !== null && drawN > 0) kwArr.push(`<span class="kw-draw" title="${uiText(`从本场牌库抽 ${drawN} 张牌`, `Draw ${drawN} from the battle deck`)}">${SDT.Icons.img('draw-card')}${uiText('抽', 'Draw')} ${drawN}</span>`);
  if (infN !== null && infN > 0) {
    const alt = SDT.Cards.infuseAlt(c);
    const hint = alt
      ? `注能(${infN})：打出时需先选择 ${infN} 张手牌消耗。该卡注能前后效果不同——${alt}`
      : `注能(${infN})：打出时需先选择 ${infN} 张手牌消耗才能发动`;
    const enHint = `Infuse (${infN}): Consume ${infN} cards from your hand${alt ? ' to apply the infused effect described on the card.' : ' to activate this card.'}`;
    kwArr.push(`<span class="kw-infuse${alt ? ' alt' : ''}" title="${escAttr(uiText(hint, enHint))}">${SDT.Icons.img('infuse')}${uiText('注能', 'Infuse')} ${infN}</span>`);
  }
  if (healN !== null && healN > 0) kwArr.push(`<span class="kw-heal" title="${uiText(`回复 ${healN} 点生命（禁疗时无效）`, `Restore ${healN} HP unless Healing Block is active`)}">${SDT.Icons.img('heart')}${uiText('回', 'Heal')} ${healN}</span>`);
  if (armN !== null && armN > 0) kwArr.push(`<span class="kw-armor" title="${uiText(`获得 ${armN} 点护甲`, `Gain ${armN} Armor`)}">${SDT.Icons.img('plate')}${uiText('甲', 'Armor')} ${armN}</span>`);
  const kwHTML = kwArr.length ? `<div class="hsc-kw">${kwArr.join('')}</div>` : '';
  // 卡面插画按卡牌语义映射到统一位图家族。
  // opts.low：低倍率场景（卡牌库网格/悬停预览）取 448 宽缩略图，见 art.js cardIcon。
  const artOptions = gameLanguage() === 'en' ? { ...opts, alt: displayCardName(c) } : opts;
  const artHTML = (window.SDT.Art && window.SDT.Art.cardIcon && window.SDT.Art.cardIcon(c, artOptions)) ||
    SDT.Icons.img(SDT.Icons.TYPE_ART[c.type] || 'question');
  const ruleLength = description.length;
  const ruleDensity = ruleLength > 90 ? 'very-dense' : ruleLength > 55 ? 'dense' : ruleLength > 30 ? 'long' : 'normal';
  const frame = cardFramePresentation(ro, c.cls);
  const costHTML = hideCost ? '' : currentCost === null
    ? `<div class="hsc-cost" title="${uiText('费用数值不可用', 'Cost unavailable')}">?</div>` : costMod
    ? `<div class="hsc-cost cost-mod ${costMod.down ? 'mod-down' : 'mod-up'}" title="${uiText(`费用变化：按 ${costMod.v} 费打出（原 ${costMod.base} 费）`, `Costs ${costMod.v} Energy (originally ${costMod.base})`)}">${costMod.v}</div>`
    : (c.cost != null ? `<div class="hsc-cost">${currentCost}</div>` : '');
  const state = c._presentation || {};
  const transforming = state.transforming || !!c.rules?.battle?.handTransform || c.id === 'tt7-imitate';
  const stateClass = `${state.temporary ? ' is-temporary' : ''}${transforming || state.transformed ? ' is-transforming' : ''}`;
  const stateLabels = [state.temporary ? uiText('临时', 'Temporary') : '', transforming ? uiText('随动变形', 'Adaptive') : state.transformed ? uiText('已变形', 'Transformed') : ''].filter(Boolean);
  const originName = translateGameText(state.originName);
  const transformHint = transforming ? uiText(`随操作改变卡名与卡面${state.originName ? `；来源：${state.originName}` : ''}`,
    `Changes its name and appearance based on your actions.${originName ? ` Original card: ${originName}.` : ''}`)
    : state.transformed ? uiText(`由「${state.originName || '原卡'}」变化而来`, `Transformed from ${originName || 'the original card'}.`) : '';
  const stateTitle = [state.temporary ? uiText('本场临时牌，按来源规则到期消散或消耗', 'Temporary battle card. Its source determines when it expires or is consumed.') : '', transformHint].filter(Boolean).join(uiText('；', ' '));
  const damageTitle = showDmg ? uiText(dmgUp ? `${mark.tip}（含法伤加成 +${bonus}）`
    : c.dmgType === 'spell' ? `${mark.tip} · 受法伤加成` : mark.tip, ({
    attack:'Attack damage equals your Attack plus the shown modifier, to a minimum of 0. It can trigger Bleed.',
    spell: dmgUp ? `Spell damage includes your +${bonus} Spell Power bonus.` : 'Spell damage increases with Spell Power.',
    fixed:'Fixed damage ignores damage bonuses.', true:'True damage bypasses defenses.',
  })[c.dmgType] || 'Fixed damage ignores damage bonuses.') : '';
  return `<div class="hs-card tp${ti} ${rvCls}${CF_SLUGS[c.cls] ? ' ' + CF_SLUGS[c.cls] : ''}${cls ? ' ' + cls : ''}${stateClass}" data-card-layout="split" data-card-id="${escAttr(c.id || '')}" data-rarity="${escAttr(ro)}" data-frame="${frame.key}" data-has-description="${!!description}" data-rule-density="${ruleDensity}">
    ${stateLabels.length ? `<i class="hsc-state-aura" aria-hidden="true"></i><span class="hsc-state-label" title="${escAttr(stateTitle)}">${stateLabels.join(' · ')}</span>` : ''}
    ${isPrism ? '<i class="hsc-prism-halo" aria-hidden="true"></i>' : ''}
    ${ro === '传说' ? '<i class="hsc-gold-halo" aria-hidden="true"></i>' : ''}
    ${costHTML ? `<div class="hsc-cost-layer" style="${frame.style}">${costHTML}</div>` : ''}
    <div class="hsc-face" style="${frame.style}">
    ${isPrism ? '<i class="rv-beam" aria-hidden="true"></i>' : ''}
    ${ro === '传说' ? '<i class="hsc-gold-beam" aria-hidden="true"></i>' : ''}
    <div class="hsc-art">${artHTML}</div>
    <div class="hsc-type"><span class="hsc-type-label"><span class="hsc-type-primary">${c.type === '能力卡' ? `<span data-term="ability">${uiText('能力卡', 'Ability')}</span>` : esc(translateGameText(c.type || '?'))}</span><span class="hsc-type-secondary">${esc(translateGameText(ro === '职业' ? c.cls || ro : ro))}</span></span></div>
    <div class="hsc-copy">
    <div class="hsc-name"><span>${esc(displayCardName(c))}</span></div>
    <div class="hsc-desc${descLenCls(description)}"${ruleDensity === 'dense' || ruleDensity === 'very-dense' ? ` tabindex="0" aria-label="${uiText('完整卡牌规则，可滚动阅读', 'Full card rules, scroll to read')}"` : ''}>${description ? `<span>${richResolvedDescription(description)}</span>` : ''}</div>
    ${kwHTML}</div></div>
    <img class="hsc-frame" src="${escAttr(frame.src)}" width="${frame.width}" height="${frame.height}" alt="" aria-hidden="true" decoding="async"${opts?.defer ? ' loading="lazy"' : ''}>
    ${showDmg ? `<div class="hsc-dmg${dmgUp ? ' dmg-up' : ''}" title="${escAttr(damageTitle)}">${mark.icon}<b>${mark.text}</b>${c.dmgType === 'spell' ? `<i data-term="spellPower">${uiText('法伤', 'Spell')}</i>` : ''}</div>` : ''}
    ${ghostDmg ? `<div class="hsc-dmg ghost">${SDT.Icons.img('swords')}<b>0</b></div>` : ''}
    ${showVal ? `<div class="hsc-val" title="${uiText(`币值 ${val}`, `Value ${val}`)}${SDT.Cards.isSellable(c) ? uiText(' · 可出售', ' · Sellable') : uiText(' · 不可出售', ' · Cannot be sold')}"><i>[[icon:coin]]</i><b>${val}</b></div>` : ''}
  </div>`;
}
