export const OLD_GOD_EVENT_ID = 'ev26-face-old-god';

const events = [
  ['tt6-demondeal', '咬人宝箱', '受到 4～6 点伤害，存活时获得 1 个军用保险柜。也可直接离开。'],
  ['tt6-bandits', '土匪横行', '迎战 3～5 名土匪，每名土匪的攻击力和生命均为 3 点。获胜后获得 2 个密封物资箱。也可直接离开。', '武装截查'],
  ['tt6-goldmine', '破旧契约', '获得 3 金币，或受到 3 点伤害并获得 6 金币。', '塌陷地下库'],
  ['tt6-goldhammer', '矮人馈赠', '获得「闪金之锤」，或让下一个补给站的 1 个随机商品免费。', '中断的接应'],
  ['tt6-systemsupply', '路边补给', '获得 2 张随机古朴招式，或获得 1 张随机装备。', '撤离登记台'],
  ['tt6-chestdraw', '宝箱戏法', '随机获得 1 个小型物资箱、密封物资箱或军用保险柜。', '封存储备库'],
  ['tt6-airdrop', '空投', '选择获得 1 张木材、1 张口粮、1 瓶随机药水，或回复 6 点生命。', '封锁区投送'],
  ['cmtn7qttxqo4', '破庙冥想', '复原 1 张招式，或获得 1 张随机稀有招式。', '战地整备'],
  ['ev19-vital', '巫医祝福', '你的生命上限增加 3～5 点。', '封存针剂'],
  ['ev19-pearlbox', '漂流宝藏', '获得 1 个装有随机物资的「珍珠盒」。', '撤离遗存'],
  ['ev19-fireballs', '火种残余', '获得 3 张「火球」。', '封装火种'],
  ['ev19-classchest', '过期聘书', '获得 1 个职业·密封物资箱。', '无署名封条'],
  ['ev19-recode', '改装台', '选择 2 张招式或装备，分别随机转换为同类型、同稀有度的卡牌。', '异常改装台'],
  ['ev19-potions', '药水商贩', '发现 1 瓶随机药水，也可支付 6 金币购买全部候选药水。', '应急药品站'],
  ['ev19-arrows', '哨塔报道', '随机获得 2 张非职业箭系卡牌。', '撤防射击位'],
  ['ev19-gamble', '抽卡盲盒', '奖品共 3 份，包含 1 张随机装备和 3 张随机招式。每次花费 3 金币，最多抽 5 次。单次中奖率为 50%。中奖后有 90% 概率获得 1 份奖品，10% 概率获得全部剩余奖品。', '暗巷赌约'],
  ['ev19-quartermaster', '军需转运站', '支付 3 金币，发现 1 张装备牌。也可直接离开。', '转运军需'],
  ['ev26-recode-upgrade', '异变改装台', '选择 1 张最高为史诗稀有度的招式或装备，随机转换为同类型、高一级稀有度的卡牌。'],
  ['ev26-traveling-merchant', '旅行商人', '支付 6 金币，购买 1 个普通卡包。也可直接离开。'],
  ['ev26-hero-path', '英雄之路', '获得 1 张暂时锁定的随机传说卡牌，赢得 3 场战斗后解锁。'],
  ['ev26-gunslinger', '枪术对决', '与西部枪手掷骰比点数，平局重掷。胜利获得 1 个军用保险柜，失败受到 6 点伤害并获得 2 张枪术招式。也可直接离开。'],
  ['ev26-blood-box', '鲜血魔匣', '受到 3 点伤害后，查看 3 张稀有或更高稀有度的卡牌，可消耗生命购买。也可直接离开。'],
  [OLD_GOD_EVENT_ID, '直面古神', '捡起指南针，跳过祭坛仪式并获得 1 张本职业随机觉醒卡，或不作理会直接离开。'],
];

export const EVENT_DEFINITIONS = Object.freeze(events.map(([id, name, desc]) => Object.freeze({
  id, name, desc, cost: 0, rarity: '衍生', type: '事件', value: 0, sellable: false, unrandom: true,
  ...(id === 'tt6-bandits' ? { battle: true } : {}),
})));

export const ACTIVE_EVENT_IDS = new Set(EVENT_DEFINITIONS.map(card => card.id));

// Retain the briefly published names for card-library and history compatibility.
export const EVENT_REPLACED_NAMES = new Map(events
  .filter(([, , , replacedName]) => replacedName)
  .map(([id, , , replacedName]) => [id, replacedName]));
