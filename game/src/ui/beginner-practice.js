import { entrySupplyGate } from '../run/node-reward-state.js';
import englishRunGuide from '../../data/locale/en/run-guide.json';
import { gameLanguage, uiText } from './game-language.js';

const guideText = text => uiText(text, englishRunGuide[text] ?? text);
const step = (id, title, hint, target, placement = 'left') => ({ id, title:guideText(title), hint:guideText(hint), target, placement });

function visible(root, selector) {
  if (!root) return null;
  return Array.from(root.querySelectorAll(selector)).find(node =>
    !node.closest('[hidden], [inert], [aria-hidden="true"]') &&
    !node.matches(':disabled, [aria-disabled="true"]')) || null;
}

const onAction = (scope, name) => visible(scope, `[data-act="${name}"]`);

function departureStep(panel) {
  const home = visible(panel, '#hubMain.base-home');
  const standard = visible(home, '[data-act="selMode"][data-mode="standard"][aria-pressed="false"]');
  if (standard) return step('base-mode', '选择正常入城', '第一次出征可从正常入城开始。选好后进入出征整备。', standard);
  const deploy = visible(home, '#btnDeploy[data-act="deploy"]');
  if (deploy) return step('base-deploy', '开始出征整备', '点击出征整备，选择这次入城的人物。', deploy);
  const roster = visible(panel, '.cls2-page[data-base-departure="true"]');
  const character = onAction(roster, 'pickClass');
  if (character) return step('base-character-confirm', '确认出征人物', '查看人物的技能与初始卡牌，选定后进入出征整备。', character);
  const choose = visible(roster, '[data-act="selClass"][aria-pressed="false"]');
  if (choose) return step('base-character', '选择出征人物', '点击人物头像查看技能，再确认本局出征人物。', choose);
  const packing = visible(panel, '#depMain');
  const launch = onAction(packing, 'confirmDeploy');
  if (launch) return step('base-launch', '整备行囊并出发', '从左侧仓库选入想用的卡，给战利品留几格空位。核对携带后点出发。', launch);
  return null;
}

function battleStep(panel) {
  const formation = visible(panel, '[data-decision-kind="formation"]');
  if (formation) {
    const start = onAction(formation, 'bossGo');
    if (start) return step('battle-boss-start', '开始首脑战', '开局抽五张，之后每回合抽一张。先看敌人意图，再安排攻击和防护。', start);
    const card = visible(formation, '[data-act="bossSel"][aria-pressed="false"]');
    return step('battle-boss-deck', '编组首脑战牌库', '按界面所需数量编入招式、装备或能力卡。初始攻击已经固定编入。', card);
  }
  const stage = visible(panel, '.battle-stage:is([data-phase="player"], [data-phase="targeting"])');
  if (!stage || visible(panel, '.battle-decision') || stage.matches('[data-battle-entry="loading"], [data-battle-entry="waiting"]')) return null;
  const foe = visible(stage, '.bt-foe.can-target[data-eidx]');
  if (foe) return step('battle-target', '选择敌人', '点击高亮的敌人，确认这次攻击的目标。', foe);
  const self = visible(stage, '#btSelf.can-target');
  if (self) return step('battle-self', '选择自己', '这张牌对自己生效，点击高亮的角色确认。', self);
  if (stage.dataset.phase !== 'player') return null;
  const end = onAction(stage, 'btEnd');
  if (!end) return null;
  const ready = '.sts-hand .bt-card[data-hand-state="ready"]';
  const card = visible(stage, ready + '[data-side="enemy"]') || visible(stage, ready);
  if (card) return step('battle-card', '选择可用手牌', '先看敌人意图和剩余能量。把指向牌拖到目标，自用或无目标牌拖到战场空地。', card);
  return step('battle-end', '结束回合', '当前手牌栏没有可打出的牌。处理好道具和技能后，可结束回合让敌人行动。', end);
}

function extractionStep(scope) {
  const done = visible(scope, '#exDone [data-act="goBase"]');
  if (done) return step('extract-done', '查看撤离结果', '整理已经完成。查看入库结果后返回基地。', done);
  const stash = visible(scope, '#exMain');
  if (!stash) return null;
  const cancel = onAction(stash, 'exCancelFinish');
  if (cancel) return step('extract-review', '核对未入库卡牌', '完成时，列表中的卡牌会永久丢失。想保留时点「返回整理」。', cancel);
  const all = onAction(stash, 'exAll');
  if (all) return step('extract-stash', '将带出的卡牌入库', '仓库有足够空位。可以全部入库，也可以逐张挑选。', all);
  const card = onAction(stash, 'exStash');
  if (card) return step('extract-stash', '将带出的卡牌入库', '点击想保留的卡牌上的入库按钮，占用仓库空位。', card);
  const finish = onAction(stash, 'exFinish');
  if (!finish) return null;
  return step('extract-finish', '完成整理', Number(stash.dataset.unclaimedCards) > 0
    ? '仍有未入库的卡牌。检查剩余卡牌，再决定是否放弃并完成。'
    : '所有卡牌已经整理完毕，点击完成整理查看结算。', finish);
}

const nodeActions = [
  ['clsEntryReveal', 'entry-reveal', '查看职业补给', '打开补给列表，将本次出征的职业卡领齐。'],
  ['entrySupplyTake', 'entry-claim', '领取入城补给', '点击领取将补给卡放进随身背包，收齐后就能离开入口。'],
  ['clsEntryContinue', 'entry-continue', '回到地图', '补给已收齐，点击继续进入地图。'],
  ['chestOpen', 'loot-open', '搜刮物资', '点开待领取的搜刮点，查看其中的物资和领取规则。'],
  ['chestPick', 'loot-pick', '挑选战利品', '这些候选只能选一张，确认卡面效果后领取。'],
  ['resTake', 'loot-pick', '挑选物资', '选一张需要的资源卡，其他候选会被放弃。'],
  ['chestTake1', 'loot-claim', '领取战利品', '点击卡牌的领取按钮，将它放进随身背包。'],
  ['chestCoins', 'loot-coins', '领取金币', '收下的金币可在本局购买补给。'],
  ['chestOverviewCoins', 'loot-coins', '领取金币', '收下的金币可在本局购买补给。'],
  ['chestMakeRoom', 'loot-room', '整理背包', '剩余空间不足，整理背包后可以继续领取。'],
  ['chestContinue', 'loot-continue', '回到地图', '点击「继续探索」返回地图，再从右下角路线栏选下一站。'],
  ['chestReturn', 'loot-return', '回到地图', '可以先返回地图。只要不离开这个地点，就能点脚下的节点回来领取。'],
  ['pickupGo', 'loot-continue', '处理地点收获', '检查收获和背包容量，再按界面提示继续。'],
  ['goDoor', 'map-door', '通过层间门', '看清按钮上的楼层再确认。换层后，在地图右下角选择下一站。'],
  ['fireHeal', 'map-heal', '在火堆恢复生命', '生命未满时可回复，休整后继续探索。'],
  ['fireRestore', 'map-restore', '复原卡牌', '火堆可把部分消耗牌复原到背包，供后续战斗使用。'],
  ['restoreOne', 'map-restore-pick', '选择要复原的卡牌', '优先复原后续战斗能用的卡牌。'],
  ['fireDone', 'map-rest-done', '继续探索', '处理好休整后返回地图，选择下一站。'],
  ['blankSafeDone', 'map-continue', '继续旅程', '离开当前地点，回地图选择下一站。'],
  ['closeShop', 'map-shop', '在补给站补充行装', '用本局金币购买需要的卡，留意背包容量。补给完成后返回地图。'],
  ['closeBag', 'loot-bag', '整理随身背包', '查看可用牌和空位。可把符合条件的本局收获移入伙伴安全格。'],
  ['altarListen', 'map-altar-listen', '听完祭坛低语', '继续阅读角色回忆，完成仪式。'],
  ['altarRemember', 'map-altar-memory', '完成角色回忆', '结束回忆并按祭坛当前提示继续。'],
  ['altarTake', 'map-altar-reward', '领取祭坛卡牌', '领取转换后的卡牌。背包满了可先整理。'],
  ['altarExit', 'map-altar-done', '前往首脑巢穴', '仪式已完成，返回地图并沿路进入首脑巢穴。'],
  ['altarOn3', 'map-altar-sacrifice', '献祭卡牌激活祭坛', '从普通背包选择 3 张卡牌，确认献祭后选择回赠。'],
  ['bossGateFight', 'battle-boss-gate', '迎战首脑', '确认迎战后，先从普通背包的可用卡中编组牌库。'],
];

const layerGoal = [
  '想去第二层，沿推荐路线找到层间门。生命不足时可以先到火堆休整。',
  '按需要到补给站补牌，再穿门去第三层。想提前撤离时，在普通背包里留 3 张卡牌供献祭。',
  '想带着收获回基地，就沿路找紧急撤离点。想挑战首脑，就从层间门继续深入。',
  '留着道具供祭坛使用。激活祭坛后挑战首脑，胜利再前往终局撤离点。',
];

export function resolveRunGuideStep({ game, document: doc }) {
  if (!game || !doc || visible(doc, '#cardZoom')) return null;
  const overlay = visible(doc, '#overlay');
  if (overlay) {
    const panel = visible(overlay, '#ovBody');
    if (!panel) return null;
    const extraction = extractionStep(panel);
    if (extraction) return extraction;
    if (!game.runActive) return departureStep(panel);
    if (game.battleActive) return battleStep(panel);
    const retryLoot = onAction(panel, 'chestRetrySave') || onAction(panel, 'chestFinish');
    if (retryLoot) return step('loot-retry', '重试保存战利品', '先重试保存，再按奖励页的提示继续。', retryLoot);
    const makeRoom = visible(panel, '[data-act="chestOpenBag"].is-primary');
    if (makeRoom) return step('loot-room', '整理背包', '剩余空间不足，整理背包后可以继续领取。', makeRoom);
    if (game.layerIdx === 3) {
      const exit = onAction(panel, 'payExit');
      if (exit) {
        const confirm = visible(panel, '.event-choice-confirm');
        return step('exit-final', '从终局撤离', '首脑已击败。点「立即撤离」并确认，再把带出的卡牌入库。', confirm || exit);
      }
    }
    if (game.layerIdx === 2) {
      const confirm = visible(panel, '.emergency-sacrifice [data-act="sacConfirm"]');
      if (confirm) return step('exit-confirm', '确认献祭并撤离', '确认后这三张卡将被献祭，其余可带出的卡牌进入撤离整理。', confirm);
      const candidate = visible(panel, '.emergency-sacrifice [data-act="sacPick"][aria-pressed="false"]');
      if (candidate) return step('exit-pick', '选择 3 张卡牌', '从普通背包选择 3 张卡牌，再点可取消。', candidate);
      const beacon = onAction(panel, 'payExit');
      const stay = onAction(panel, 'stayHere');
      if (stay?.getAttribute('aria-pressed') === 'true') {
        return step('exit-stay', '继续深入', '确认后返回地图，沿路前往第四层的门。', visible(panel, '.event-choice-confirm') || stay);
      }
      if (beacon?.getAttribute('aria-pressed') === 'true') {
        const choice = visible(panel, '.event-choice-confirm');
        if (choice) return step('exit-activate', '确认启动信标', '点击确认选择，打开献祭选牌界面。', choice);
      }
      if (beacon) return step('exit-beacon', '启动撤离信标', '启动信标后，从普通背包献祭 3 张卡牌即可撤离。', beacon);
      const bag = onAction(panel, 'emergencyBag');
      if (bag) return step('exit-prepare', '准备 3 张卡牌', '把安全格或容器里的可用卡移回普通背包。卡不够时可以返回地图再搜刮。', bag);
    }
    if (onAction(panel, 'chestStay')) return null;
    for (const [action, id, title, hint] of nodeActions) {
      const target = onAction(panel, action);
      if (target) {
        const confirm = target.getAttribute('aria-pressed') === 'true' && visible(panel, '.event-choice-confirm');
        return step(id, title, hint, confirm || target);
      }
    }
    const confirm = visible(panel, '.event-choice-confirm');
    const altarReward = visible(panel, '.altar-reward-sheet [data-act]:not(:disabled)');
    if (altarReward) return step('map-altar-choice', '选择祭坛回赠', '回赠只能选一次，按生命和背包缺口选择。', confirm || altarReward);
    const altar = onAction(panel, 'altarOfferAll') || onAction(panel, 'altarAwaken');
    if (altar) return step('map-altar', '完成祭坛仪式', '查看献祭代价或觉醒选项，选好后按界面提示继续。', confirm || altar);
    if (panel.querySelector('[data-act="altarOfferAll"]:disabled')) {
      return step('map-altar-blocked', '查看祭坛条件', '看清仪式条件。缺道具时可返回地图，先去搜刮或补给。', onAction(panel, 'altarMemoryLeave'));
    }
    const event = confirm || onAction(panel, 'evtChoice') || onAction(panel, 'evtNext');
    if (event) return step('map-event', '处理当前地点', '先读选项的代价和结果，再选中并确认。处理结束后返回地图。', event);
    return null;
  }
  if (!game.runActive || game.battleActive || game.state !== 'idle' || doc.body.classList.contains('lobby')) return null;
  const map = visible(doc, 'canvas#game');
  if (!map) return null;
  const enter = visible(doc, '.lg-node-go[data-action="enter"], [data-route-enter]');
  const next = visible(doc, '[data-map-next][data-map-recommended]') || visible(doc, '[data-map-next]');
  if (entrySupplyGate(game)) {
    if (enter) return step('entry-enter', '领取入城补给', '点击地点面板的领取按钮，打开补给卡列表。', enter, 'right');
    return step('entry-open', '选择入城补给',
      next ? '选择「入城补给」，打开地点预览。' : '点击地图上脚下的「入城补给」，打开地点预览。', next || map, 'right');
  }
  if (enter) return step('map-enter', '确认地点', '先核对地点名称，再点面板里的按钮确认。想换路时，直接选另一处地点。', enter);
  const blocked = visible(doc, '.lg-node-preview, .expedition-map-preview');
  if (blocked && next) {
    return step('map-blocked', '换一处可达地点', '这里暂不可前往。右下角列出了可以去的地点，高亮的一项是推荐路线。', next, 'right');
  }
  const goal = game.layerIdx === 3 && game.bossKilled
    ? '首脑已击败。沿连线前往终局撤离点。' : layerGoal[game.layerIdx];
  const routeHint = guideText(next
    ? '从右下角选择地点，再在预览中确认。高亮的一项是推荐路线。'
    : '选择与脚下有连线的地点，再在预览中确认。可拖动地图查看周边。');
  const hint = goal ? [routeHint, guideText(goal)].join(gameLanguage() === 'en' ? ' ' : '') : routeHint;
  return step('map-route', '选择相邻地点', hint, next || map, 'right');
}


