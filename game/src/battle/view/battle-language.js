import { gameLanguage, translateGameText } from '../../ui/game-language.js';

/** @type {Record<string, string>} */
const battleTerms = {
  '攻击伤害': 'attack damage',
  '法术伤害': 'spell damage',
  '固定伤害': 'fixed damage',
  '真实伤害': 'true damage',
  '军威': 'Commanding Presence',
  '狂乱': 'Frenzy',
  '元素庇幕': 'Elemental Ward',
  '每个回合结束时攻击力 +2': 'Gain 2 Attack at the end of each turn.',
  '每回合攻击两次，每次附加 1 层流血或中毒': 'Attack twice per turn. Each attack applies 1 stack of Bleed or Poison.',
  '偶数回合减免所有伤害（破甲可克制）': 'Blocks damage on even turns. Armor Break bypasses the ward.',
  '流血': 'Bleed',
  '中毒': 'Poison',
  '冰冻': 'Freeze',
  '沉默': 'Silence',
  '破甲': 'Armor Break',
  '禁疗': 'Healing Block',
  '攻击降低': 'Attack Down',
  '攻击强化': 'Attack Up',
  '法术强化': 'Spell Power Up',
  '潜行': 'Stealth',
  '免疫伤害': 'Damage Immunity',
  '减伤': 'Damage Reduction',
  '闪避': 'Dodge',
  '剑仙形态': 'Sword Immortal Form',
  '满月形态': 'Full Moon Form',
  '宇宙形态': 'Cosmic Form',
  '每层使受到的攻击伤害 +1': 'Take 1 extra attack damage per stack.',
  '每层在回合结束时受到 1 点固定伤害': 'Take 1 fixed damage per stack at the end of the turn.',
  '1 回合无法行动': 'Cannot act for 1 turn.',
  '1 回合技能无法生效（攻击除外）': 'Skills have no effect for 1 turn. Attacks still work.',
  '2 回合内无法减免伤害': 'Cannot mitigate damage for 2 turns.',
  '2 回合内无法回复生命': 'Cannot restore HP for 2 turns.',
  '持续期间攻击力降低，到期归还': 'Attack is reduced until this effect expires.',
  '攻击伤害 +N（本场战斗）': 'Gain N attack damage for this battle.',
  '法术伤害 +N（本场战斗）': 'Gain N spell damage for this battle.',
  '无法成为被攻击对象；造成伤害会破除潜行': 'Cannot be targeted by attacks. Dealing damage breaks Stealth.',
  '不受到任何伤害': 'Take no damage.',
  '每次受到的伤害 -N（真实伤害除外）': 'Take N less damage per hit, except for true damage.',
  '避开下一段伤害（每层避开 1 段）': 'Avoid the next hit. Each stack avoids one hit.',
  '回合开始时额外抽 1 张': 'Draw 1 extra card at the start of the turn.',
  '回合开始时额外获得 1 点能量': 'Gain 1 extra Energy at the start of the turn.',
  '本局对战所有卡牌变为 1 费': 'All cards cost 1 Energy for this battle.',
  '直释视为已注能': 'Casting it directly counts as infused.',
  '包含多个或未声明的直接伤害流程，暂未完整预演': 'This preview cannot account for multiple or unspecified direct damage effects.',
  '伤害含尚未预演的条件、动态参数或目标流程': 'This preview cannot account for the damage conditions, variable amounts or targeting.',
  '包含尚未预演的额外伤害或后续施放流程': 'Extra damage or follow-up casts are outside the preview.',
  '仅计算直接伤害；附加效果及后续触发未计入': 'Direct damage only. Added effects and later triggers are excluded.',
  '敌人全灭时停止余下效果': 'Remaining effects stop when all enemies are defeated.',
  '仅计算直接伤害；后续抽牌与触发未计入；敌人全灭时停止余下效果': 'Direct damage only. Later draws and triggers are excluded. Effects stop when all enemies are defeated.',
  '从本场牌库抽取符合类型的牌。': 'Draw matching cards from the battle deck.',
  '当前目标不可用': 'This target is unavailable.',
  '当前不能打出这张牌': 'This card cannot be played right now.',
  '变形卡按当前效果结算，预览无法精算': 'Transformed cards use their current effect, which cannot be previewed exactly.',
  '本次会重复结算': 'This effect resolves more than once.',
  '目标带有复活等特殊生命流程，暂未完整预演': 'The preview does not include special effects such as revival.',
  '冰冻目标的伤害加成尚未提供': 'The damage bonus against frozen targets is unavailable.',
  '这张牌的伤害流程暂不支持预览': 'This card’s damage cannot be previewed.',
  '这张牌带有尚未完整预演的伤害流程': 'This preview does not include all of this card’s damage effects.',
  '这张牌没有可预览的固定伤害流程': 'This card has no fixed damage that can be previewed.',
  '附加效果会在重放之间改变局面，仅基础伤害可确定': 'Added effects may change the battle between repeats. Only base damage is predictable.',
  '庇护': 'Guarded',
  '免伤': 'Immune',
  '结束发现': 'Finish Discovering',
  '取消使用': 'Cancel Use',
  '未知道具': 'Unknown item',
  '消耗牌堆是空的，没有可复原的卡牌': 'The Spent Pile is empty. There are no cards to restore.',
  '合成材料：集齐 2 枚员工通行证A碎片后在背包里合成': 'Crafting material: combine 2 Staff Pass A Fragments in your backpack.',
  '无法脱离首脑战': 'You cannot retreat from a boss battle.',
  '场上没有敌人可用': 'There are no available enemy targets.',
  '装备已不在穿戴栏中': 'This item is no longer equipped.',
  '装备规则暂不可执行': 'This equipment’s rules are unavailable.',
  '此装备没有主动技能': 'This equipment has no active skill.',
  '主动技能本场已经用过了': 'This active skill has already been used in this battle.',
  '请先完成当前动作或选择': 'Finish the current action or selection first.',
  '先取得一张符合条件的手牌再发动': 'Add an eligible card to your hand before activating this skill.',
  '手牌': 'cards in hand',
  '资源卡无法在对战中打出（资源在背包中使用或出售）': 'Use or sell Resource cards from the backpack.',
  '事件卡只能在棋盘的事件格中触发，无法打出': 'Event cards can only be triggered on Event spaces.',
  '生物卡是敌人图鉴，记录敌人信息，无法打出': 'Creature cards record enemy information and cannot be played.',
  '先打出一张武术牌，使本牌变形': 'Play a Martial Art first to transform this card.',
  '封印之牌：抽到时无效果，集齐 5 张封印之牌后破除封印': 'Seal card: no effect when drawn. Collect all 5 Seal cards to break the seal.',
  '首脑战只能使用本场获得的临时道具': 'Only temporary items gained during this boss battle can be used.',
  '场上敌人不足两名，无法互相攻击': 'At least two enemies are needed to make them attack each other.',
  '当前不是可出牌的战斗阶段': 'Cards cannot be played in this battle phase.',
  '这次施放已失效，请重新选牌': 'This play is no longer available. Select a card again.',
  '这张牌已不在当前手牌中': 'This card is no longer in your hand.',
  '当前动作或选择尚未结束': 'Finish the current action or selection first.',
  '回合结束流程正在等待原目标': 'The current target must resolve before the turn ends.',
  '当前卡牌暂不可用': 'This card is currently unavailable.',
  '规则格式非法': 'The card’s rules are invalid.',
  '规则尚未支持': 'The card’s rules are not supported.',
  '回合结束流程中不能开始新的注能选择': 'You cannot start selecting infusion materials while the turn is ending.',
  '注能材料已失效，请返回选材后重新确认': 'These materials are no longer valid. Go back, choose materials and confirm again.',
  '当前战斗已经结束': 'This battle has ended.',
  '当前无法进入注能选择': 'Infusion selection is currently unavailable.',
  '当前有效费用无法用于能量支付': 'This cost cannot be paid with Energy.',
  '刺击': 'Stab',
  '猛击': 'Bash',
  '搜刮': 'Scavenge',
  '圣疗': 'Holy Healing',
  '惩戒': 'Chastise',
  '攻击一次': 'Attack once',
  '1 费 · 造成 2 点固定伤害': '1 Energy · Deal 2 fixed damage',
  '2 费 · 攻击一次（等同打出一张初始攻击）· 不消耗卡牌': '2 Energy · Attack once as if playing a Basic Attack · Consumes no cards',
  '1 费 · 随机获得一张卡牌：道具进入道具栏，其他卡牌入手牌 · 不消耗卡牌': '1 Energy · Gain a random card. Items go to the item bar and other cards go to your hand. Consumes no cards.',
  '1 费 · 随机获得一张非道具卡洗入牌库 · 不消耗卡牌': '1 Energy · Shuffle a random non-item card into your deck · Consumes no cards',
  '1 费 · 随机获得一张卡牌：普通战道具进栏、其他卡牌入手，首脑战排除道具并洗入牌库 · 不消耗卡牌': '1 Energy · Gain a random card. In standard battles, items go to the item bar and other cards go to your hand. In boss battles, shuffle a non-item card into your deck. Consumes no cards.',
  '2 费 · 施放一次火球（4 点法伤）· 不消耗卡牌': '2 Energy · Cast Fireball once (4 spell damage) · Consumes no cards',
  '1 费 · 回复 3 点生命；使用后切换为「惩戒」（3 点法伤）· 不消耗卡牌': '1 Energy · Restore 3 HP, then switch to Chastise (3 spell damage) · Consumes no cards',
  '1 费 · 造成 3 点法术伤害；使用后切换为「圣疗」（回复 3 点生命）· 不消耗卡牌': '1 Energy · Deal 3 spell damage, then switch to Holy Healing (restores 3 HP) · Consumes no cards',
};

/** @type {Record<string, string>} */
const damageKinds = { 攻击: 'attack', 法术: 'spell', 固定: 'fixed', 真实: 'true' };
/** @type {Record<string, string>} */
const targets = { 目标: 'target', 所有敌人: 'all enemies', 自己: 'self' };
/** @type {[RegExp, (match: RegExpMatchArray) => string][]} */
const amountPatterns = [
  [/^自己获得 (\d+) 点护甲$/, ([, amount]) => `Gain ${amount} Armor`],
  [/^从本场牌库抽 (\d+) 张牌$/, ([, amount]) => `Draw ${amount} cards from the battle deck`],
  [/^抽 (\d+) 张牌$/, ([, amount]) => `Draw ${amount} cards`],
  [/^(\d+) 点(攻击|法术|固定|真实)伤害$/, ([, amount, type]) => `${amount} ${damageKinds[type]} damage`],
  [/^(目标|所有敌人|自己)附加 (\d+) (层|回合)(.+)$/, ([, target, amount, unit, effect]) =>
    `Apply ${amount} ${unit === '层' ? 'stacks' : 'turns'} of ${battleText(effect)} to ${targets[target]}`],
  [/^(目标|所有敌人|自己)已有的(.+)延长 (\d+) 回合（未附带时无效）$/, ([, target, effect, amount]) =>
    `Extend existing ${battleText(effect)} on ${targets[target]} by ${amount} turns`],
  [/^已选 (\d+) 张材料：选择【(.+)】的目标$/, ([, amount, card]) => `${amount} materials selected: choose a target for ${battleText(card)}`],
  [/^【([^】]+)】无法打出：(.+)$/, ([, card, reason]) => `${battleText(card)} cannot be played: ${battleText(reason)}`],
  [/^【([^】]+)】需要先注能才能打出，未注能时没有效果$/, ([, card]) => `Infuse ${battleText(card)} before playing it. It has no effect without infusion.`],
  [/^能量不足：【([^】]+)】需要 (\d+) 点能量$/, ([, card, amount]) => `Not enough Energy. ${battleText(card)} costs ${amount} Energy.`],
  [/^手牌不足：【([^】]+)】注能\((\d+)\) 需要消耗 (\d+) 张手牌，当前只有 (\d+) 张可选$/, ([, card, infusion, need, have]) =>
    `${battleText(card)} requires ${need} cards for Infuse (${infusion}). Only ${have} eligible cards are in your hand.`],
  [/^手牌中的(?:「([^」]+)」)?卡牌不足（需要 (\d+) 张，现有 (\d+) 张）$/, ([, type, need, have]) =>
    `Not enough ${type ? battleText(type) + ' ' : ''}cards in your hand: ${need} needed, ${have} available.`],
  [/^最多同时装配 (\d+) 件装备（已装配 (\d+) 件）——本场无法再穿戴$/, ([, max, worn]) => `Equipment limit reached (${worn}/${max} equipped).`],
  [/^转换目标「([^」]+)」缺失，暂时无法使用$/, ([, name]) => `Missing transformation target: ${battleText(name)}. This card cannot be used.`],
  [/^(\d+) 段；目标倒下后按战场顺序转移。$/, ([, hits]) =>
    `${hits} hits. Each remaining hit moves to the next enemy in battlefield order when a target falls.`],
  [/^先消耗 (\d+) 张([^；]+)；(\d+) 段，目标倒下后按战场顺序转移。$/, ([, amount, type, hits]) =>
    `Consume ${amount} ${battleText(type)} first. ${hits} hits then move to the next enemy in battlefield order when a target falls.`],
];

/** @template {string | null | undefined} T @param {T} text */
export function battleText(text) {
  if (gameLanguage() !== 'en' || typeof text !== 'string') return text;
  if (Object.hasOwn(battleTerms, text)) return battleTerms[text];
  for (const [pattern, render] of amountPatterns) {
    const match = text.match(pattern);
    if (match) return render(match);
  }
  return translateGameText(text);
}

/** @param {string} label */
export function unadornedHandPageLabel(label) {
  return label.replace(/(?:，其他栏新增 \d+ 张手牌|, \d+ new cards on other pages)$/, '');
}
