/* ============================================================
 * 经典生命研究所（原「龙巢」，2026-09-24 老板定名）—— 第二地图 / 第二玩法（2026-09-16 Item 定版初稿实装）
 *
 *   解锁：钥匙开门——10 把钥匙储备（KEY_NEEDED），消耗后永久通行（2026-09-24 定版）。
 *   备战：仓库选 10 张招式/装备进牌盒（同名不可重复）+ 附赠初始攻击×5 + 职业卡×2；
 *         牌盒上限 30（混沌之眼在盒 → 35），不叠放、不进消耗区、不可主动弃掉，
 *         满员时 1 换 1 更换；符文背包上限 10（基地可升到 25），符文槽 3。
 *   地图：直线 12 格（出发 → 敌×6 → 商店×2 → 符文法阵 → 祭坛 → 撤离）。
 *   战斗：与一图 BOSS 同制式（牌库=牌盒，开局 5 张、每回合 2 费抽 1 张），
 *         每场战斗后回满血。心：1-7 点伤害 -1 心、8+ 点 -2 心、破甲时心视作血量、
 *         真实伤害 N 点直接 -N 心。
 *   撤离：研究所结算将符文运回基地，战斗牌盒随行动结束。
 * ============================================================ */
import { Random } from '../core/random.js';
import { esc } from '../core/shared.js';
import { MAP, game, clearSave, saveGame, syncPlayTime, exitToTitle, getActiveSlot } from './game.session.js';
import { UI } from '../ui/ui.js';
import SDT, { sdtDefine } from '../core/sdt-facade.js';
import { RunStorage } from '../hub/game.storage.js';
import { commitBaseAndRun, readSettlementReceipt, recoverSlot } from '../hub/recovery.commands.js';
import { createNestSettlementCommands } from '../hub/nest-settlement.commands.js';
import { captureBattleContext, startBattle } from '../battle/battle-loader.js';
import { unpackHeroRoadVariant } from '../hub/stored-card-identity.js';
import { rollRune, rollAttribute } from '../battle/runes.js';
import { playLabEnding } from './lab.ending.js';
import { createRoomCheckpoint } from '../ui/room-actions.js';
import { setBagReturnHook } from '../hub/bag-return-hook.js';

const B = () => SDT.Base;
const nestSettlementCommands = createNestSettlementCommands({
  getActiveSlot,
  getBase: () => SDT.Base,
  getRunStorage: () => RunStorage,
  getRecovery: () => ({ recoverSlot, readSettlementReceipt, commitBaseAndRun }),
});
let nestExtractInFlight = null;
let pendingNestExtract = null;
let nestPageRequest = 0;
const nestBattleBindings = new WeakMap();
const settledNestBattles = new WeakMap();

// Resource changes run once; every retry saves that same result before continuing.
/** @param {() => unknown} [complete] @returns {Promise<boolean>} */
function saveNestProgress(complete = renderNestMap) {
  game.state = 'modal';
  nestPageRequest++;
  const current = captureBattleContext(game, getActiveSlot);
  UI.showOverlay('[[icon:download]] 正在保存研究所进度',
    '<div role="dialog" aria-modal="true" aria-label="研究所进度保存" tabindex="-1"><p class="ov-note">正在保存本次收获与推进进度……</p></div>', true);
  /** @type {(value:boolean) => void} */
  let resolveCompletion = () => {};
  /** @type {Promise<boolean>} */
  const completion = new Promise(resolve => { resolveCompletion = resolve; });
  const checkpoint = createRoomCheckpoint({
    UI, save:saveGame, isCurrent:() => game.nestActive && current(),
    renderRetry:({ saved, run, isCurrent }) => {
      UI.showOverlay(saved ? '[[icon:download]] 研究所进度已保存' : '[[icon:download]] 研究所进度等待保存',
        `<div role="dialog" aria-modal="true" aria-label="研究所进度保存" tabindex="-1"><p class="ov-note">${saved ? '本次进度已保存，点击继续。' : '本次操作与收获已保留，点击重试保存后继续。'}</p>
        <div class="ov-btns"><button class="ov-btn ok" data-act="nestProgressRetry">${saved ? '继续' : '重试保存并继续'}</button></div></div>`, true);
      UI.act('nestProgressRetry', () => { if (isCurrent()) return run().then(finishAttempt); });
    },
    complete:async () => {
      const result = await complete();
      if (result === false) return false;
      resolveCompletion(true);
      return true;
    },
  });
  function finishAttempt(result) {
    if (result === false && !checkpoint.isCurrent()) resolveCompletion(false);
    return result;
  }
  checkpoint.run().then(finishAttempt);
  // Battle settlement also waits through a save retry before notifying observers.
  return completion;
}

function nestPageBinding() {
  const request = ++nestPageRequest;
  const current = captureBattleContext(game, getActiveSlot);
  const surface = UI.el?.ovBody?.firstElementChild;
  return () => request === nestPageRequest && current() && game.state === 'modal' &&
    !UI.el?.overlay?.hidden && (!surface || UI.el?.ovBody?.firstElementChild === surface);
}

function rememberNestPage(render, isCurrent = () => true) {
  const current = captureBattleContext(game, getActiveSlot);
  setBagReturnHook(commit => current() && isCurrent() ? commit(render) : false);
}

// Confirmation owns only presentation; callers recheck their exact cost before committing.
function confirmNestCost(title, body, confirmLabel, commit, cancel) {
  let submitted = false;
  const render = () => {
    UI.showOverlay(title, `${body}<div class="ov-btns">
      <button class="ov-btn" data-act="nestCostCancel" data-cancel="true">返回</button>
      <button class="ov-btn danger" data-act="nestCostConfirm">${esc(confirmLabel)}</button></div>`, true);
    const active = nestPageBinding();
    rememberNestPage(render, () => !submitted);
    UI.act('nestCostCancel', () => { if (active() && !submitted) { submitted = true; return cancel(); } });
    UI.act('nestCostConfirm', () => { if (active() && !submitted) { submitted = true; return commit(); } });
    return true;
  };
  return render();
}
function nestCardCostHTML(cards) {
  const counts = new Map();
  cards.forEach(card => counts.set(card.name, (counts.get(card.name) || 0) + 1));
  return `<ul>${[...counts].map(([name, count]) => `<li>${esc(name)} ×${count}</li>`).join('')}</ul>`;
}

/* —— 直线 12 格（Item 17 同款定版思路：格子序列即地图）—— */
const NEST_MAP = [
  { type: 'start', name: '研究所入口' },
  { type: 'battle', name: '第一轮 · 黑暗元素', battle: 'darkElem' },
  { type: 'battle', name: '第二轮 · 沙暴元素', battle: 'sandElem' },
  { type: 'shop', name: '神秘商店' },
  { type: 'battle', name: '第四轮 · 巨龙', battle: 'dragon' },
  { type: 'battle', name: '第五轮 · 恶龙', battle: 'evilDragon' },
  { type: 'runeCircle', name: '符文法阵' },
  { type: 'battle', name: '第七轮 · 黑暗使者', battle: 'envoy' },
  { type: 'shop', name: '神秘商店' },
  { type: 'altar', name: '研究所祭坛' },
  { type: 'boss', name: '最终轮 · 所主' },
  { type: 'extract', name: '撤离点' },
];

const NEST_BATTLES = {
  darkElem: { id: 'nest-dark-elem', name: '黑暗元素', hp: 30, atk: 9, rotateImmune: true,
    reward: { coins: 3, chests: ['medium'], runes: ['small'] } },
  sandElem: { id: 'nest-sand-elem', name: '沙暴元素', hearts: 8, atk: 8, heartsMode: true,
    reward: { coins: 3, chests: ['large'], runes: ['small'] } },
  dragon: { id: 'nest-dragon', name: '巨龙', hp: 40, atk: 7, noFirstAttack: true,
    reward: { coins: 4, chests: ['large'], runes: ['medium'] } },
  evilDragon: { id: 'nest-evil-dragon', name: '恶龙', hp: 60, atk: 18, evenAttack: true,
    reward: { coins: 5, chests: ['large'], runes: ['small', 'small'] } },
  envoy: { id: 'nest-envoy', name: '黑暗使者', hearts: 12, atk: 10, heartsMode: true, handConsume: true,
    reward: { coins: 5, chests: ['large'], runes: ['large'] } },
};

const NEST_BOSSES = [
  { id: 'nest-ancient-dragon', name: '远古龙尊', hp: 99, atk: 9, noFirstAttack: true, phases: true, boss: true },
  { id: 'nest-elem-lord', name: '完全形态·元素领主', hearts: 32, atk: 8, heartsMode: true, revive: { hearts: 8, atk: 8 }, affix: 'aegis', boss: true,
    adds: [
      { id: 'nest-storm-hand', name: '风暴之手', hearts: 16, atk: 4, heartsMode: true, protects: true, affix: 'aegis' },
      { id: 'nest-storm-hand', name: '风暴之手', hearts: 16, atk: 4, heartsMode: true, protects: true, affix: 'aegis' },
    ] },
];

const RUNE_CHEST = {
  small: { name: '小符文箱', coins: [2, 3], runes: 1 },
  medium: { name: '中符文箱', coins: [3, 4], pick: 1, runes: 3 },
  large: { name: '大符文箱', coins: [4, 5], runes: 3 },
};

let uidSeq = 0;
const nuid = () => 'nst' + Date.now().toString(36) + (uidSeq++);
const ri = (n) => Math.floor(Random.random('nest') * n);

/* —— 兼容旧解锁入口（原「一图击败首脑撤离后解锁」）。09-24 定版后保留零钥匙调用语义。 —— */
export async function unlockNest() {
  const slot = B().slot, seed = game.seed;
  const result = await B().unlockNestLegacy();
  if (B().slot !== slot || game.seed !== seed) return false;
  if (!result.ok) {
    UI.log('[[icon:cross]] 研究所解锁未保存，请稍后重试', 'warn');
    return;
  }
  if (result.alreadyUnlocked) return;
  UI.log('[[icon:door]] 大门开启——基地解锁了新的远征目标', 'loot');
  // legend 琶音错峰 ~350ms（迭代评审 09-20 音频岗）：撤离时刻 victory 采样正在响，
  // 叠放会糊；battle 采样路径无 delay 参数，只能外置 setTimeout
  setTimeout(() => { if (SDT.Sound) SDT.Sound.sfx('legend'); }, 350);
}

/* —— 备战：牌盒 10 张 + 符文槽 3 —— */
/* 09-24 定版：研究所纯钥匙门槛——首次用 10 把钥匙储备开门（消耗），此后永久通行，
 * 不再看一图首脑进度。钥匙不足提示与 base.pocketKeyCost 同口径（仓库钥匙卡「使用」折入储备）。 */
export function openNestPrep() {
  const Bn = B();
  if (!Bn.data.nestUnlocked) {
    const need = Bn.KEY_NEEDED || 10;
    const keys = Bn.data.keys || 0;
    if (keys < need) {
      UI.log(`[[icon:lock]] 经典生命研究所大门紧闭：需 <b>${need}</b> 把钥匙开门（现有 ${keys}）——钥匙可从收藏进度与成就获得，仓库钥匙卡「使用」可折入储备`, 'warn');
      return;
    }
    game.state = 'modal';
    UI.showOverlay('[[icon:key]] 经典生命研究所 · 大门', `
      <section class="lab-flow lab-gate" data-lab-flow="gate"><header class="lab-flow-head"><div><span>01 / 检入通道</span><h2>经典生命研究所</h2></div><p>大门尚未解锁</p></header>
      <div class="lab-gate-channel"><div class="lab-instrument-plate" aria-hidden="true"></div><section class="lab-gate-register"><span class="lab-section-kicker">开启永久通道</span><h3>钥匙核验</h3><p class="ov-note">锈蚀的大门后是感染的实验室。用 <b>${need}</b> 把钥匙打开它？</p><dl><div><dt>钥匙储备</dt><dd>${keys} 把</dd></div><div><dt>开门消耗</dt><dd>${need} 把</dd></div><div><dt>剩余钥匙</dt><dd>${Math.max(0, keys - need)} 把</dd></div></dl><p class="ov-stats">开门后可永久通行。保存成功后进入备战。</p></section></div>
      <footer class="ov-btns lab-flow-actions">
        <button class="ov-btn ok" data-act="labOpen">开门 · 消耗 ${need} 把钥匙</button>
        <button class="ov-btn" data-act="labBack" data-cancel="default">暂不进入</button>
      </footer></section>`, true);
    const active = nestPageBinding();
    UI.act('labOpen', async () => {
      if (!active()) return;
      const result = await Bn.unlockNestGate();
      if (!active()) return;
      if (!result.ok) {
        if (/** @type {Extract<typeof result, {ok:false}>} */ (result).code === 'INSUFFICIENT_KEYS') {
          UI.log(`[[icon:lock]] 钥匙不足：开门需要 <b>${/** @type {Extract<typeof result, {code:'INSUFFICIENT_KEYS'}>} */ (result).need}</b> 把钥匙（现有 ${/** @type {Extract<typeof result, {code:'INSUFFICIENT_KEYS'}>} */ (result).available}）`, 'warn');
        } else if (/** @type {Extract<typeof result, {ok:false}>} */ (result).code === 'INVALID_STATE') UI.log('[[icon:cross]] 基地钥匙数据异常，未扣除钥匙；请返回基地检查存档', 'warn');
        else UI.log('[[icon:cross]] 研究所开门未能保存，钥匙未扣除，请稍后重试', 'warn');
        return;
      }
      if (result.alreadyUnlocked) {
        enterNestPrep();
        return;
      }
      UI.log('[[icon:key]] 钥匙转动，锈门轰然开启——<b>经典生命研究所</b>向你敞开', 'loot');
      setTimeout(() => { if (SDT.Sound) SDT.Sound.sfx('legend'); }, 350);
      enterNestPrep();
    });
    UI.act('labBack', () => { if (!active()) return; game.state = 'idle'; exitToTitle(); });
    return;
  }
  enterNestPrep();
}

function enterNestPrep() {
  const Bn = B();
  game.state = 'modal';
  const picks = new Map();
  const eligible = () => Bn.data.stash.filter(s2 =>
    (s2.card.type === '武术' || s2.card.type === '法术' || s2.card.type === '装备') && !s2.card.cls && s2.count > 0
      && !unpackHeroRoadVariant({ ...s2.card, variantKey:s2.variantKey || s2.card.variantKey }).heroRoadBattles);
  const syncPicks = available => {
    const names = new Set();
    for (const [entry, card] of picks) {
      if (!available.includes(entry) || entry.card !== card || names.has(card.name)) picks.delete(entry);
      else names.add(card.name);
    }
  };
  const render = (focusAction = '') => {
    const available = eligible();
    syncPicks(available);
    const scrollSelectors = ['.nest-prep-cards', '.nest-prep-rune-controls'];
    const scrollOffsets = scrollSelectors.map(selector => UI.el?.ovBody?.querySelector(selector)?.scrollTop || 0);
    const list = available.map((s2, i) => {
      const on = picks.has(s2);
      return `<button class="ov-btn ${on ? 'ok' : 'ghost'}" data-act="nestPick${i}" aria-pressed="${on}">
        ${on ? '[[icon:check]]' : '[[icon:cards]]'} ${esc(s2.card.name)} ×${s2.count}${on ? '（已选）' : ''}</button>`;
    }).join('');
    const equipped = game.nestEquipped || [];
    const runes = (Bn.data.runes || []).slice(0, 9);
    UI.showOverlay('[[icon:skull]] 研究所 · 备战', `
      <section class="nest-prep lab-flow" data-lab-flow="prep">
        <header class="lab-flow-head"><div><span>02 / 牌盒装载</span><h2>研究所 · 备战</h2></div><p>所主：<b>${esc(game.nestBossName || '？？？')}</b> · 出发时已确定</p></header>
        <p class="ov-note">从仓库选入 <b>10</b> 张不同名的招式或装备。出发时另获 5 张初始攻击和 2 张职业卡。<br>
        牌盒最多容纳 30 张卡牌，每张单独占位。卡牌使用后不进入消耗区。最多装备 3 块符文。</p>
        <ol class="lab-pack-slots" aria-label="已选卡牌">${Array.from({length:10},(_,i) => `<li${i < picks.size ? ' class="is-loaded"' : ''}><span>${String(i + 1).padStart(2,'0')}</span><b>${esc([...picks.values()][i]?.name || '待装载')}</b></li>`).join('')}</ol>
        <div class="nest-prep-options">
          <section class="lab-card-workbench"><header><h3>仓库候选</h3><span>已选 ${picks.size} / 10 · 可用 ${available.length} 种</span></header>
          <div class="ov-btns nest-prep-cards" role="group" aria-label="候选牌盒卡牌">
            ${list || '<p class="ov-empty">仓库里没有可携带的招式或装备</p>'}
          </div></section>
          <section class="nest-prep-runes" aria-label="装备符文">
            <header><h3>符文嵌槽</h3><span>最多 3 块</span></header><ol class="lab-rune-slots" aria-label="当前三个符文槽">${Array.from({length:3},(_,i) => `<li${equipped[i] ? ' class="is-loaded"' : ''}><span>槽 ${i + 1}</span><b>${esc(equipped[i]?.name || '空槽')}</b></li>`).join('')}</ol>
            <p class="ov-stats">符文槽（${equipped.length}/3）：${equipped.map(r => esc(r.name)).join('、') || '（空）'}</p>
            ${runes.length ? `<div class="ov-btns nest-prep-rune-controls">${runes.map((rune, i) => {
              const on = equipped.includes(rune);
              return `<button class="mini-btn${on ? ' ok' : ''}" data-act="nestRune${i}" aria-pressed="${on}">${esc(rune.name)}（${rune.attrs.join('')}）</button>`;
            }).join('')}</div>` : ''}
          </section>
        </div>
        <footer class="ov-btns nest-prep-actions lab-flow-actions">
          <button class="ov-btn ok" data-act="nestGo" ${picks.size !== 10 ? 'disabled' : ''}>开始远征（${picks.size} / 10）</button>
          <button class="ov-btn" data-act="nestBack" data-cancel="default">返回主菜单</button>
        </footer>
      </section>`, true, { initialFocus: focusAction ? `[data-act="${focusAction}"]` : undefined });
    scrollSelectors.forEach((selector, i) => {
      const scrollport = UI.el?.ovBody?.querySelector(selector);
      if (scrollport) scrollport.scrollTop = scrollOffsets[i];
    });
    const active = nestPageBinding();
    available.forEach((s2, i) => { const card = s2.card; UI.act('nestPick' + i, () => {
      if (!active()) return;
      if (!eligible().includes(s2) || s2.card !== card) { render(); return; }
      if (picks.has(s2)) picks.delete(s2);
      else if (picks.size < 10 && ![...picks.values()].some(chosen => chosen.name === card.name)) picks.set(s2, card);
      render('nestPick' + i);
    }); });
    runes.forEach((r2, i) => UI.act('nestRune' + i, () => {
      if (!active()) return;
      game.nestEquipped = game.nestEquipped || [];
      const at = game.nestEquipped.indexOf(r2);
      if (at >= 0) game.nestEquipped.splice(at, 1);
      else if (game.nestEquipped.length < 3) game.nestEquipped.push(r2);
      render('nestRune' + i);
    }));
    UI.act('nestBack', () => { if (!active()) return; game.state = 'idle'; exitToTitle(); });   // 09-20：去手工 hideOverlay——exitToTitle 自带 immediate 同步关层
    UI.act('nestGo', () => {
      if (!active()) return;
      syncPicks(eligible());
      if (picks.size !== 10) { render(); return; }
      return startNestRun([...picks.values()]);
    });
  };
  game.nestEquipped = [];
  render();
}

function pickNestBoss() {
  game.nestBoss = NEST_BOSSES[ri(NEST_BOSSES.length)];
  game.nestBossName = game.nestBoss.name;
}

function startNestRun(boxCards) {
  game.nestActive = true;
  // 龙巢是独立对局：生命与随身币重新起算——game 是会话单例，不重置会继承上一局
  // 的残值（死亡退出后 hp 可能 ≤0，首场战斗即濒死；残留币让商店购买力飘忽，2026-09-19 审计 P1-5）
  // 加成口径与 newRun 一致：熟练度每级 +1 生命上限（Lv.1 起）+ 携带宠物生命加成
  game.maxHp = MAP.rules.playerMaxHp;
  if (game.myClass) {
    const lv = SDT.Meta.classLv(game.myClass);
    if (lv > 1) game.maxHp += lv - 1;
  }
  const pet = SDT.Base.carriedPet ? SDT.Base.carriedPet() : null;
  if (pet && pet.effect && pet.effect.maxHp) game.maxHp += pet.effect.maxHp;
  game.hp = game.maxHp;
  game.coins = 0;
  game.nestPos = 0;
  game.nestEquipped = game.nestEquipped || [];
  game.nestRunes = [];
  // 跨局残留清零（迭代评审 09-20 C-P2）：上一局没选完的符文三选一 / 没用掉的定向符文箱
  // 曾被带入下一局白拿——与 game.session 读档恢复对称
  game.pendingRunePick = null;
  game.nestTargetedBox = 0;
  game.nestAltarChoice = null;
  game.nestShopStocks = {};
  game.nestKills = 0;        // 结算分数：本局击杀累计，随断点保存。
  game.nestBossDown = false;
  pickNestBoss();
  game.cardBox = boxCards.map(c => ({ ...c }));
  // 附赠：初始攻击 ×5 + 职业卡 ×2（随机）
  const shas = SDT.Cards.all().find(c => c.id === SDT.Cards.SHA.id);
  for (let i = 0; i < 5; i++) game.cardBox.push({ ...shas });
  const classPool = SDT.Cards.all().filter(c => c.rarity === '职业' && !c.hero);
  for (let i = 0; i < 2 && classPool.length; i++) game.cardBox.push({ ...classPool[ri(classPool.length)] });
  return saveNestProgress();
}

/* —— 直线地图推进 —— */
export function renderNestMap() {
  game.state = 'modal';
  const rows = NEST_MAP.map((cell, i) => {
    const here = i === game.nestPos;
    const done = i < game.nestPos;
    const next = i === game.nestPos + 1;   // 2026-09-18 留言「无法点击格子移动」：直线图改为点击下一格推进
    return `<button class="ov-btn ${here ? 'ok' : done ? 'ghost' : ''}" data-act="nestCell${i}" ${next ? '' : 'disabled'}>
      ${here ? '[[icon:flag]] ' : done ? '[[icon:check]] ' : next ? '[[icon:arrow]] ' : ''}${i + 1}. ${esc(cell.name)}</button>`;
  }).join('');
  UI.showOverlay('[[icon:skull]] 研究所 · 所主：<b>' + esc(game.nestBossName) + '</b>', `
    <p class="ov-stats">推进到第 <b>${game.nestPos + 1}</b>/12 格 · 符文背包 ${game.nestRunes.length} 块 · 槽位：${(game.nestEquipped || []).map(r => esc(r.name)).join('、') || '（空）'}</p>
    <div class="ov-btns">${rows}</div>
    ${(game.pendingRunePick || []).length ? `<div class="ov-btns"><span class="dim">中符文箱已打开。从 3 块符文中选择 1 块。</span>
      ${(game.pendingRunePick || []).map((r2, i) => `<button class="mini-btn ok" data-act="nestPickRune${i}">${esc(r2.name)}（${r2.attrs.join('')}·${r2.rarity}）</button>`).join('')}</div>` : ''}
    ${(game.nestTargetedBox || 0) > 0 ? `<div class="ov-btns"><span class="dim">定向大符文箱 ×${game.nestTargetedBox}——选择属性生成 3 块随机符文；当前可收 ${Math.min(3, Math.max(0, 10 + (SDT.Base.data.nestBagUp || 0) - game.nestRunes.length))}/3 块，超出容量的符文将丢失：</span>
      ${['水','火','草','光','暗'].map(at => `<button class="mini-btn ok" data-act="nestBox${at}">${at}</button>`).join('')}</div>` : ''}
    <p class="ov-note">战斗使用牌盒作为牌库。开局抽 5 张牌，每回合抽 1 张牌并获得 2 点基础能量。战斗结束后，生命恢复至上限。</p>`, true);
  const active = nestPageBinding();
  rememberNestPage(renderNestMap);
  NEST_MAP.forEach((cell, i) => UI.act('nestCell' + i, () => { if (active() && !game.battleActive && i === game.nestPos + 1) return enterNestCell(cell); }));
  const runePicks = game.pendingRunePick;
  (game.pendingRunePick || []).forEach((r2, i) => UI.act('nestPickRune' + i, () => {
    if (!active() || game.pendingRunePick !== runePicks) return;
    const cap = 10 + (SDT.Base.data.nestBagUp || 0);
    if (game.nestRunes.length >= cap) { UI.log('[[icon:gem]] 符文背包已满（' + cap + ' 块）', 'warn'); return; }
    game.nestRunes.push(r2);
    game.pendingRunePick = null;
    UI.log(`[[icon:gem]] 带走了【${esc(r2.name)}】（${r2.attrs.join('')}·${r2.rarity}）`, 'loot');
    return saveNestProgress();
  }));
  ['水','火','草','光','暗'].forEach(at => UI.act('nestBox' + at, () => {
    if (!active() || !(game.nestTargetedBox > 0)) return;
    return openTargetedRuneBox(at);
  }));
}

function openTargetedRuneBox(at) {
  const cap = 10 + (SDT.Base.data.nestBagUp || 0);
  const receive = Math.min(3, Math.max(0, cap - game.nestRunes.length));
  const commit = () => {
    if (!(game.nestTargetedBox > 0)) { renderNestMap(); return; }
    const currentCap = 10 + (SDT.Base.data.nestBagUp || 0);
    const currentRoom = Math.min(3, Math.max(0, currentCap - game.nestRunes.length));
    if (currentRoom !== receive) { openTargetedRuneBox(at); return; }
    let received = 0;
    for (let k = 0; k < 3; k++) {
      const dual = Random.random('nest') < 0.007;
      const r = rollRune(() => Random.random('nest'), { forceAttrs: dual ? [at, rollAttribute(() => Random.random('nest'), [at])] : [at] });
      if (game.nestRunes.length < currentCap) { game.nestRunes.push(r); received++; }
    }
    game.nestTargetedBox--;
    UI.log(`[[icon:gem]] 定向大符文箱：获得 ${received} 块【${at}】属性符文${received < 3 ? `，符文背包已满，丢失 ${3 - received} 块` : ''}`, 'loot');
    return saveNestProgress();
  };
  if (receive === 3) return commit();
  confirmNestCost('定向符文箱 · 容量不足', `<p class="ov-stats">符文背包 ${game.nestRunes.length}/${cap} 块</p>
    <p>消耗 1 个定向箱，生成 3 块【${esc(at)}】属性符文：可收下 <b>${receive}</b> 块，将丢失 <b>${3 - receive}</b> 块。</p>
    <p class="ov-note">返回会保留箱子，本次尚未生成符文。</p>`, `开箱：收下 ${receive} 块，丢失 ${3 - receive} 块`, commit, renderNestMap);
}

function enterNestCell(cell) {
  if (cell.type === 'start') { renderNestMap(); return; }
  if (cell.type === 'battle') return startNestBattle(NEST_BATTLES[cell.battle], cell);
  if (cell.type === 'shop') return openNestShop(() => advance());
  if (cell.type === 'runeCircle') return openRuneCircle(() => advance());
  if (cell.type === 'altar') return openNestAltar(() => advance());
  if (cell.type === 'boss') return startNestBattle(game.nestBoss, cell);
  if (cell.type === 'extract') return doNestExtract();
  return advance();
}
function advance(complete = renderNestMap) {
  if (game.nestPos < NEST_MAP.length - 1) game.nestPos++;
  return saveNestProgress(complete);
}

/* —— 龙巢战斗：牌盒即牌库（BOSS 制式：开局 5 张、每回合 2 费抽 1 张）—— */
/** @type {(...args: Parameters<typeof startBattle>) => ReturnType<typeof startBattle> | boolean} */
let battleStartFn = startBattle;
export function bindBattleStart(fn) { battleStartFn = fn; }

const cell = () => NEST_MAP[game.nestPos] || NEST_MAP[0];   // 当前格（此前调用未定义的 cell() 会让每场龙巢战斗静默崩溃——2026-09-18 第1局实测）

function startNestBattle(def, battleCell = cell()) {
  if (!game.nestBoss) {
    game.nestBoss = NEST_BOSSES.find(boss => boss.name === game.nestBossName) || null;
    if (!game.nestBoss) pickNestBoss();
  }
  const isBossCell = battleCell.type === 'boss';
  const current = captureBattleContext(game, getActiveSlot);
  nestPageRequest++;
  const savedOwned = game.ownedCards.slice();
  const savedRules = { e: MAP.rules.battleEnergy, s: MAP.rules.battleStartDraw, t: MAP.rules.battleTurnDraw };
  MAP.rules.battleEnergy = 2; MAP.rules.battleStartDraw = 5; MAP.rules.battleTurnDraw = 1;
  game.ownedCards = game.cardBox.map(c => ({ uid: nuid(), card: { ...c }, safe: false }));
  const bossDef = isBossCell ? game.nestBoss : def;
  const foeDefs = [bossDef, ...(bossDef.adds || [])].map(d => ({
    ...d, hp: d.hearts ? d.hearts : d.hp, maxHp: d.hearts ? d.hearts : d.hp,
  }));
  UI.hideOverlay();
  const options = { isBoss: true, name: bossDef.name, nest: { runes: (game.nestEquipped || []).slice() } };
  nestBattleBindings.set(options.nest, current);
  const context = nestBattleCtx = { savedOwned, savedRules, def, isBossCell, battleCell, nestOptions: options.nest };
  const failedStart = error => {
    if (nestBattleCtx !== context || !current()) return false;
    nestBattleCtx = null;
    game.ownedCards = savedOwned;
    MAP.rules.battleEnergy = savedRules.e;
    MAP.rules.battleStartDraw = savedRules.s;
    MAP.rules.battleTurnDraw = savedRules.t;
    if (error) console.error('[nest] 战斗入口未完成', error);
    UI.log('[[icon:cross]] 战斗未能开始，原进度已保留，请重新点击下一格', 'warn');
    renderNestMap();
    return false;
  };
  if (!battleStartFn) return failedStart();
  try {
    const started = battleStartFn(game, foeDefs, options);
    return /** @type {Promise<unknown>} */ (started)?.then ? /** @type {Promise<unknown>} */ (started).then(result => result === false ? failedStart() : result, failedStart)
      : started === false ? failedStart() : started;
  } catch (error) { return failedStart(error); }
}

function restoredNestBattleCell(opts) {
  const next = NEST_MAP[game.nestPos + 1];
  const name = next?.type === 'boss' ? game.nestBoss?.name || game.nestBossName : NEST_BATTLES[next?.battle]?.name;
  // nestPos 仍为最后完成的位置；正常地图从下一格开战，读档以已有敌人名定位。
  return name && opts.name === name ? next : cell();
}

// 龙巢必要战后结算端口；战斗核心确认完成后再通知表现观察者。
// 胜利：回满血 → 发奖励 → 推进并回龙巢地图；失败/撤退：回满血留在原格可再次挑战。
function nestBattleEnd(opts, played, win) {
  if (!game.nestActive || !opts?.nest) return false;
  if (settledNestBattles.has(opts)) return settledNestBattles.get(opts);
  const current = nestBattleBindings.get(opts.nest);
  if (current && !current()) return false;
  const ctx = nestBattleCtx?.nestOptions === opts.nest ? nestBattleCtx : null;
  nestBattleCtx = null;
  if (ctx) {
    game.ownedCards = ctx.savedOwned;
    MAP.rules.battleEnergy = ctx.savedRules.e;
    MAP.rules.battleStartDraw = ctx.savedRules.s;
    MAP.rules.battleTurnDraw = ctx.savedRules.t;
  } else {
    // 读档续战（2026-09-19 审计 P2-11）：开战时的内存上下文已随刷新丢失——此前这里直接
    // return，打赢读档续上的战斗不发奖、不推进（进度回退）。随身牌按牌盒重建（开战时
    // 本就是牌盒克隆），规则回龙巢制式，结算照常执行。
    game.ownedCards = (game.cardBox || []).map(c => ({ uid: nuid(), card: { ...c }, safe: false }));
    MAP.rules.battleEnergy = 2; MAP.rules.battleStartDraw = 5; MAP.rules.battleTurnDraw = 1;
  }
  game.hp = game.maxHp;   // 每次对战后回满血（胜利与重试同口径）
  const finishBattle = async () => {
    const battleCurrent = captureBattleContext(game, getActiveSlot);
    if (!opts.devSample && await B().refreshFishingRewards?.() === false) return false;
    return battleCurrent() ? renderNestMap() : false;
  };
  if (win === true) {
    // 入口保留真实目标格；读档丢失内存上下文时以存量战斗选项恢复目标。
    const battleCell = ctx?.battleCell || restoredNestBattleCell(opts);
    game.nestKills = (game.nestKills || 0) + (opts.foeNames || []).length;   // battle:end 的 foeNames 即本场被歼名单（含 BOSS 增援）
    if (battleCell.type === 'boss') { game.nestBossDown = true; nestBossRewards(); }
    else if (battleCell.type === 'battle') grantNestRewards((NEST_BATTLES[battleCell.battle] || {}).reward);
    const completion = advance(finishBattle);
    settledNestBattles.set(opts, completion);
    return completion;
  } else {
    UI.log('[[icon:heart]] 研究所的疗息雾气让队伍恢复力气——整队再战', 'sys');
    const completion = saveNestProgress(finishBattle);
    settledNestBattles.set(opts, completion);
    return completion;
  }
}
game.onNestBattleEnd = nestBattleEnd;
let nestBattleCtx = null;

function nestBossRewards() {
  game.coins += 5;
  addRuneChest('large');
  addRuneChest('large');
  // 定向大符文箱：使用时选 1 个属性，获得 3 张该属性的随机符文（0.7% 出含该属性的双属性符文）
  game.nestTargetedBox = (game.nestTargetedBox || 0) + 1;
  UI.log('[[icon:gem]] 击败所主，获得 2 个大符文箱、1 个定向大符文箱，另获 5 金币。', 'loot');
  const defeatedBoss = game.nestBoss || NEST_BOSSES.find(boss => boss.name === game.nestBossName);
  if (defeatedBoss) {
    const slot = SDT.Base.slot, seed = game.seed;
    Promise.resolve(SDT.Base.recordNestBoss(defeatedBoss.name)).then(async result => {
      if (SDT.Base.slot !== slot || game.seed !== seed) return;
      if (result.persisted === false && SDT.Base.slot) UI.log('[[icon:cross]] 所主击败记录尚未保存，请重试保存', 'warn');
      await SDT.Meta.checkUnlocks();
    });
  }
}

/* —— 奖励：搜刮点与符文箱 —— */
function grantNestRewards(reward) {
  if (!reward) return;
  (reward.chests || []).forEach(() => {
    const pool = SDT.Cards.all().filter(c => SDT.Cards.isRandomObtainable(c));
    if (pool.length) { const c = pool[ri(pool.length)]; game.cardBox.push({ ...c }); UI.log(`[[icon:cards]] 从搜刮点获得「${esc(c.name)}」，已放入牌盒。`, 'loot'); }
  });
  (reward.runes || []).forEach(kind => addRuneChest(kind));
  if (reward.coins) game.coins += reward.coins;
}

function addRuneChest(kind) {
  const spec = RUNE_CHEST[kind] || RUNE_CHEST.small;
  const coins = spec.coins[0] + ri(spec.coins[1] - spec.coins[0] + 1);
  game.coins += coins;
  const cap = 10 + (SDT.Base.data.nestBagUp || 0);
  const got = [];
  const n = spec.runes || 1;
  if (spec.pick) {
    // 中符文箱（2026-09-16 老板澄清）：从 3 个随机符文中选择 1 个——
    // 3 块先滚好挂到推进页，玩家点选后才真正入背包
    const picks = Array.from({ length: 3 }, () => rollRune(() => Random.random('nest')));
    game.pendingRunePick = picks;
    UI.log(`[[icon:gem]] ${spec.name} · 获得 ${coins} 金币。返回地图选择 1 块符文。`, 'loot');
    return;
  }
  for (let k = 0; k < n; k++) {
    if (game.nestRunes.length >= cap) { got.push('（符文背包已满，未能收下）'); continue; }
    const r = rollRune(() => Random.random('nest'));
    game.nestRunes.push(r);
    got.push(`${r.name}（${r.attrs.join('')}·${r.rarity}）`);
  }
  UI.log(`[[icon:gem]] ${spec.name} · 获得 ${coins} 金币 · ${got.join('、') || '空'}`, 'loot');
}

/* —— 符文法阵：献祭 3 张牌选 1 符文；或献祭整个牌盒紧急撤离 —— */
function openRuneCircle(done) {
  const runes = Array.from({ length: 5 }, () => rollRune(() => Random.random('nest')));
  const eligible = () => game.cardBox.filter(c => !SDT.Base.isSha(c));
  const render = (notice = '') => {
    UI.showOverlay('[[icon:sparkles]] 符文法阵', `
      <section class="lab-flow lab-rune-exchange" data-lab-flow="runes"><header class="lab-flow-head"><div><span>03 / 符文交换</span><h2>符文法阵</h2></div><p>符文背包 ${game.nestRunes.length} / ${10 + (SDT.Base.data.nestBagUp || 0)}</p></header>
      <div class="lab-exchange-layout"><section class="lab-sacrifice-register"><span class="lab-section-kicker">代价 / 按牌盒顺序</span><h3>献祭卡牌</h3>${nestCardCostHTML(eligible().slice(0,3))}<p class="ov-note">有 ${eligible().length} 张卡牌可献祭。初始攻击不参与。</p></section><section class="lab-rune-offers"><header><h3>选择一块符文</h3><span>5 选 1</span></header><p class="ov-note">按牌盒顺序献祭前 3 张可献祭卡牌，从 5 块符文中选 1 块。也可献祭所有可献祭卡牌后紧急撤离。确认前会列出卡牌清单。</p>
      ${notice ? `<p role="status">${esc(notice)}</p>` : ''}
      <div class="ov-btns">${runes.map((r, i) => `<button class="ov-btn" data-act="rc${i}">${esc(r.name)}（${r.attrs.join('')}·${r.rarity}）</button>`).join('')}</div>
      </section></div><footer class="ov-btns lab-flow-actions"><button class="ov-btn ghost" data-act="rcBox">献祭并撤离</button>
      <button class="ov-btn" data-act="rcBack" data-cancel="default">返回地图</button></footer></section>`, true);
    const active = nestPageBinding();
    rememberNestPage(() => render(notice));
    runes.forEach((r, i) => UI.act('rc' + i, () => {
      if (!active()) return;
      const cap = 10 + (SDT.Base.data.nestBagUp || 0), sac = eligible().slice(0, 3);
      if (game.nestRunes.length >= cap) { UI.log('[[icon:gem]] 符文背包已满（' + cap + ' 块）', 'warn'); return; }
      if (sac.length < 3) { UI.log('[[icon:cross]] 牌盒中可献祭的卡牌不足 3 张（初始攻击不能献祭）', 'warn'); return; }
      confirmNestCost('确认献祭 3 张卡牌', `<p>献祭下列卡牌可获得「${esc(r.name)}」（${r.attrs.join('')} · ${r.rarity}）。献祭的卡牌将永久丢失。</p>${nestCardCostHTML(sac)}`, '献祭 3 张并领取符文', () => {
        const now = eligible().slice(0, 3);
        if (now.length !== sac.length || now.some((c, n) => c !== sac[n]) || game.nestRunes.length >= 10 + (SDT.Base.data.nestBagUp || 0)) {
          render('牌盒或符文容量已变化，请重新确认。'); return;
        }
        game.cardBox = game.cardBox.filter(c => !sac.includes(c));
        game.nestRunes.push(r);
        UI.log(`[[icon:sparkles]] 献祭 3 张卡牌，符文法阵赐下【${esc(r.name)}】（${r.attrs.join('')}）`, 'loot');
        return done();
      }, () => render());
    }));
    UI.act('rcBox', () => {
      if (!active()) return;
      const sac = eligible();
      confirmNestCost('确认献祭牌盒并撤离', `<p>确认后永久丢失以下 <b>${sac.length}</b> 张卡牌并撤离。初始攻击不参与献祭。</p>${nestCardCostHTML(sac)}`, `献祭 ${sac.length} 张并撤离`, () => {
        const now = eligible();
        if (now.length !== sac.length || now.some((c, n) => c !== sac[n])) { render('牌盒已变化，请重新确认。'); return; }
        game.cardBox = game.cardBox.filter(c => SDT.Base.isSha(c));
        UI.log('[[icon:exit]] 已献祭牌盒中所有可献祭卡牌，开始紧急撤离。', 'sys');
        return saveNestProgress(doNestExtract);
      }, () => render());
    });
    UI.act('rcBack', () => { if (active()) return done(); });
  };
  render();
}

/* —— 龙巢祭坛：1 英雄卡 + 1 职业卡；或 3 次改变符文属性 —— */
function openNestAltar(done) {
  const position = 9;
  const rerollChoice = () => game.nestAltarChoice?.position === position;
  const remaining = () => rerollChoice() ? game.nestAltarChoice?.remaining ?? 3 : 3;
  const render = () => {
    UI.showOverlay('[[icon:altar]] 研究所祭坛', `
      <p class="ov-note">抉择：获得 1 张<b>英雄卡</b>与 1 张<b>职业卡</b>；或获得 <b>3</b> 次改变任一符文属性的机会（剩 ${remaining()} 次）。</p>
      <div class="ov-btns">
        <button class="ov-btn ok" data-act="naHero" ${rerollChoice() ? 'disabled' : ''}>获得英雄卡与职业卡</button>
        <button class="ov-btn" data-act="naReroll" ${remaining() <= 0 || !game.nestRunes.length ? 'disabled' : ''}>改变一块符文的属性（-1 次）</button>
        <button class="ov-btn" data-act="naBack" data-cancel="default">返回地图</button>
      </div>`, true);
    const active = nestPageBinding();
    rememberNestPage(render);
    UI.act('naHero', () => {
      if (!active() || rerollChoice()) return;
      const hero = SDT.Cards.all().find(c => c.hero);
      const cls = SDT.Cards.all().filter(c => c.rarity === '职业' && !c.hero);
      if (!hero || !cls.length) { UI.log('祭坛奖励卡池暂不可用，尚未选择或消耗本节点。', 'warn'); return; }
      game.cardBox.push({ ...hero }, { ...cls[ri(cls.length)] });
      UI.log('[[icon:helmet]] 祭坛赐下英雄卡与职业卡（入牌盒）', 'loot');
      return done();
    });
    UI.act('naReroll', () => {
      if (!active() || remaining() <= 0) return;
      const r = game.nestRunes[ri(game.nestRunes.length)];
      if (!r) return;
      const old = r.attrs.join('');
      r.attrs = [rollAttribute(() => Random.random('nest'))];
      if (Random.random('nest') < 0.007) r.attrs.push(rollAttribute(() => Random.random('nest'), r.attrs));
      game.nestAltarChoice = { position, remaining:remaining() - 1 };
      UI.log(`[[icon:sparkles]] 【${esc(r.name)}】属性 ${old} → ${r.attrs.join('')}`, 'loot');
      return saveNestProgress(render);
    });
    UI.act('naBack', () => { if (active()) return done(); });
  };
  render();
}

/* —— 龙巢神秘商店：4 随机卡 + 3 职业卡 + 3 符文栏位 —— */
function openNestShop(done) {
  const shopKey = String(game.nestPos + 1);
  game.nestShopStocks ||= {};
  let stock = game.nestShopStocks[shopKey];
  const created = !stock;
  if (!stock) {
    const lib = SDT.Cards.all().filter(c => c.rarity !== '衍生' && !c.unrandom && SDT.Cards.isRandomObtainable(c));
    const taken = new Set();
    const pickCard = () => { for (let k = 0; k < 50; k++) { const c = lib[ri(lib.length)]; if (c && !taken.has(c.name)) { taken.add(c.name); return c; } } return null; };
    const classPool = SDT.Cards.all().filter(c => c.rarity === '职业' && !c.hero);
    const cardSlots = Array.from({ length: 4 }, () => ({ card: pickCard(), price: 3, sold: false }));
    const classSlots = Array.from({ length: 3 }, () => {
      const card = classPool.length ? classPool[ri(classPool.length)] : null;
      return { card, price: card ? SDT.Cards.sellPrice(card) : 0, sold: false };
    });
    const runePrice = r => (r.rarity === '古朴' ? 4 : r.rarity === '稀有' ? 5 : 6) * (r.attrs.length > 1 ? 2 : 1);
    const runeSlots = Array.from({ length: 3 }, () => { const r = rollRune(() => Random.random('nest')); return { rune: r, price: runePrice(r), sold: false }; });
    stock = game.nestShopStocks[shopKey] = { cardSlots, classSlots, runeSlots };
  }
  const { cardSlots, classSlots, runeSlots } = stock;
  if (!created) for (const slot of classSlots) {
    if (slot.card && !slot.sold) slot.price = SDT.Cards.sellPrice(slot.card);
  }
  const render = () => {
    UI.showOverlay('[[icon:coin]] 研究所 · 神秘商店', `
      <p class="ov-stats">金币 <b>${game.coins}</b></p>
      <h3 class="set-h">随机卡牌（3 币）</h3>
      <div class="ov-btns">${cardSlots.map((s2, i) => !s2.sold && s2.card ? `<button class="ov-btn" data-act="nsC${i}">${esc(s2.card.name)}（${s2.card.rarity}）3 币</button>` : '<span class="dim">已售</span>').join(' ')}</div>
      <h3 class="set-h">职业卡</h3>
      <div class="ov-btns">${classSlots.map((s2, i) => !s2.sold && s2.card ? `<button class="ov-btn" data-act="nsK${i}">${esc(s2.card.name)} ${s2.price} 币</button>` : '<span class="dim">已售</span>').join(' ')}</div>
      <h3 class="set-h">符文（古朴 4 / 稀有 5 / 史诗 6 · 双属性翻倍）</h3>
      <div class="ov-btns">${runeSlots.map((s2, i) => !s2.sold && s2.rune ? `<button class="ov-btn ${s2.rune.rarity === '史诗' ? 'ok' : ''}" data-act="nsR${i}">${esc(s2.rune.name)}（${s2.rune.attrs.join('')}）${s2.price} 币</button>` : '<span class="dim">已售</span>').join(' ')}</div>
      <div class="ov-btns"><button class="ov-btn ok" data-act="nsBack" data-cancel="default">返回地图</button></div>`, true);
    const active = nestPageBinding();
    rememberNestPage(render);
    const buy = (slot, act) => {
      if (!active() || !slot || slot.sold) return;
      if (act !== 'rune' && !slot.card) return;
      const cap = 10 + (SDT.Base.data.nestBagUp || 0);
      if (act === 'rune' && game.nestRunes.length >= cap) { UI.log('[[icon:gem]] 符文背包已满（' + cap + ' 块）', 'warn'); return; }
      if (game.coins < slot.price) { UI.log('[[icon:coin]] 金币不足', 'warn'); return; }
      game.coins -= slot.price;
      slot.sold = true;
      if (act === 'rune') { game.nestRunes.push(slot.rune); UI.log(`[[icon:gem]] 购入符文【${esc(slot.rune.name)}】`, 'coin'); }
      else { game.cardBox.push({ ...slot.card }); UI.log(`[[icon:coin]] 购入【${esc(slot.card.name)}】入牌盒`, 'coin'); }
      return saveNestProgress(render);
    };
    cardSlots.forEach((s2, i) => UI.act('nsC' + i, () => buy(s2, 'card')));
    classSlots.forEach((s2, i) => UI.act('nsK' + i, () => buy(s2, 'class')));
    runeSlots.forEach((s2, i) => UI.act('nsR' + i, () => buy(s2, 'rune')));
    UI.act('nsBack', () => { if (active()) return done(); });
  };
  return created ? saveNestProgress(render) : render();
}

/* —— 撤离：符文入库，剩余牌盒计入行动评分 —— */
/* 09-24 结算分数（三件套加权，明细可复算）：小怪击杀×10 + 所主击破 150 + 队伍血量比例×100
 * + 剩余牌盒卡牌 sellPrice 求和（初始攻击不计）+ 符文商店价表（古朴4/稀有5/史诗6·双属性×2）+ 剩余金币 1:1。 */
const LAB_SCORE = { killMinor: 10, killBoss: 150, hpWeight: 100 };
const runeScore = r => (r.rarity === '古朴' ? 4 : r.rarity === '稀有' ? 5 : 6) * (r.attrs.length > 1 ? 2 : 1);

function computeLabScore(spentRunes) {
  const cards = (game.cardBox || []).filter(c => !SDT.Base.isSha(c));
  const cardPts = cards.reduce((a, c) => a + (SDT.Cards.sellPrice ? SDT.Cards.sellPrice(c) : 1), 0);
  const runes = [...(game.nestRunes || []), ...(spentRunes || [])];
  const runePts = runes.reduce((a, r) => a + runeScore(r), 0);
  const kills = game.nestKills || 0;
  const killPts = kills * LAB_SCORE.killMinor;
  const bossPts = game.nestBossDown ? LAB_SCORE.killBoss : 0;
  const hpPts = Math.round(((game.hp || 0) / (game.maxHp || 1)) * LAB_SCORE.hpWeight);
  const coinPts = game.coins || 0;
  return { kills, killPts, bossPts, hpPts, cardPts, runePts, coinPts,
    cards: cards.length, runes: runes.length,
    total: killPts + bossPts + hpPts + cardPts + runePts + coinPts };
}

function sameNestExtractionView(pending) {
  if (!pending || !game.nestActive || game.seed !== pending.seed || game.nestRunes !== pending.runesRef) return false;
  if (getActiveSlot() !== pending.slotId) return false;
  if (pending.slotId == null) return true;
  const identity = RunStorage.readIdentity(pending.slotId);
  // The committed afterRun:null intentionally removes this identity. A different live run means
  // this async result belongs to an old view and must not clear or cover the new one.
  return identity.ok ? identity.value.runId === pending.runId
    : identity.code === 'INVALID_STATE' || identity.code === 'RECOVERY_REQUIRED';
}

function showNestExtractRetry(pending, message) {
  if (!sameNestExtractionView(pending)) return;
  game.state = 'modal';
  UI.showOverlay('[[icon:cross]] 研究所撤离尚未保存', `
    <div role="dialog" aria-modal="true" aria-label="研究所撤离保存" tabindex="-1"><p class="ov-note">符文与结算记录保留在本次研究所进度中，可继续重试保存。</p>
    <p class="ov-stats">${esc(message || '保存暂不可用')}</p>
    <div class="ov-btns"><button class="ov-btn ok" data-act="nestExtractRetry">重试保存并撤离</button></div></div>`, true);
  UI.act('nestExtractRetry', () => doNestExtract());
  UI.refresh(game);
}

function captureNestExtraction() {
  const slotId = getActiveSlot();
  let runId = null;
  if (slotId != null) {
    const identity = RunStorage.readIdentity(slotId);
    if (!identity.ok) return { ok: false, message: identity.message || '无法读取研究所进度身份' };
    runId = identity.value.runId;
  }
  const elapsedNow = Math.max(0, Number(game.elapsed) || 0);
  const elapsedSynced = Math.max(0, Number(game.elapsedSynced) || 0);
  return {
    ok: true,
    value: {
      slotId, runId, seed: game.seed, runesRef: game.nestRunes,
      runes: (game.nestRunes || []).slice(),
      score: computeLabScore(game.nestEquipped || []),
      elapsedNow,
      elapsedDelta: Math.max(0, elapsedNow - elapsedSynced),
    },
  };
}

function doNestExtract() {
  if (!game.nestActive) return false;
  if (nestExtractInFlight) return nestExtractInFlight;

  if (!pendingNestExtract || !sameNestExtractionView(pendingNestExtract)) {
    const captured = captureNestExtraction();
    if (!captured.ok) {
      UI.log(`[[icon:cross]] 研究所撤离未保存：${esc(captured.message)}；原进度已保留`, 'warn');
      renderNestMap();
      return false;
    }
    pendingNestExtract = captured.value;
  }
  const pending = pendingNestExtract;
  const work = (async () => {
    game.state = 'modal';
    UI.showOverlay('[[icon:exit]] 正在整理研究所撤离', '<div role="dialog" aria-modal="true" aria-label="研究所撤离保存" tabindex="-1"><p class="ov-note">正在保存带回符文与研究所结算……</p></div>', true);
    UI.refresh(game);

    if (pending.slotId == null) {
      // No selected slot has no durable run identity; preserve the legacy ephemeral-memory path.
      await syncPlayTime();
      game.nestActive = false;
      game.nestEquipped = [];
      const base = B();
      pending.runes.forEach(rune => base.data.runes.push(rune));
      game.nestRunes = [];
      const stats = base.data.stats;
      stats.labTotalScore = (stats.labTotalScore || 0) + pending.score.total;
      stats.labBestScore = Math.max(stats.labBestScore || 0, pending.score.total);
      stats.labRuns = (stats.labRuns || 0) + 1;
      // No selected run slot: this compatibility branch is ephemeral and never writes a loaded Base slot.
      clearSave();
    } else {
      if (!sameNestExtractionView(pending)) return false;
      const result = await nestSettlementCommands.settle({
        slotId: pending.slotId,
        runId: pending.runId,
        runes: pending.runes,
        score: pending.score.total,
        elapsedDelta: pending.elapsedDelta,
      });
      if (!sameNestExtractionView(pending)) return false;
      if (!result.ok) {
        showNestExtractRetry(pending, /** @type {Extract<typeof result, {ok:false}>} */ (result).message || /** @type {Extract<typeof result, {ok:false}>} */ (result).code || '存档暂不可用');
        return false;
      }
      if (!sameNestExtractionView(pending)) return false;
      game.elapsedSynced = pending.elapsedNow;
      game.nestActive = false;
      game.nestEquipped = [];
      game.nestRunes = [];
    }

    pendingNestExtract = null;
    const stats = B().data.stats;
    const settled = { slotId: pending.slotId, runId: pending.runId, seed: pending.seed };
    const settledRunes = game.nestRunes;
    await SDT.Meta.checkUnlocks();
    UI.log('[[icon:exit]] <b>研究所撤离成功！</b>符文已运回基地', 'ok');
    playLabEnding(() => {
      if (getActiveSlot() !== settled.slotId || game.seed !== settled.seed || game.nestActive ||
          game.nestRunes !== settledRunes || game.state !== 'modal') return;
      if (settled.slotId != null) {
        const identity = RunStorage.readIdentity(settled.slotId);
        if (identity.ok && identity.value.runId !== settled.runId) return;
        if (!identity.ok && identity.code === 'RECOVERY_REQUIRED') return;
      }
      showLabSettlement(pending.score, stats);
    });
    return true;
  })().catch(error => {
    if (sameNestExtractionView(pending)) showNestExtractRetry(pending, error && error.message);
    return false;
  });
  nestExtractInFlight = work;
  return work.finally(() => {
    if (nestExtractInFlight === work) nestExtractInFlight = null;
  });
}

function showLabSettlement(s, st) {
  game.state = 'modal';
  SDT.Agent?.recorder?.recordRun('clear', { why: `研究所结算 ${s.total} 分`,   // 跑局统计（数据分析系统）
    carriedCards: (game.ownedCards || []).map(o => ({ card: o.card, count: 1 })) });
  UI.showOverlay('[[icon:exit]] 经典生命研究所 · 行动结算', `
    <section class="lab-flow lab-settlement" data-lab-flow="settlement"><header class="lab-flow-head"><div><span>04 / 行动交割</span><h2>研究所 · 行动结算</h2></div><p>撤离结算已保存</p></header><div class="lab-settlement-layout"><section class="lab-score-ledger"><header><h3>行动记分单</h3><span>表现 / 记录 / 计分</span></header><dl class="lab-score-rows"><div><dt>击杀</dt><dd>${s.kills} × ${LAB_SCORE.killMinor}</dd><dd>+${s.killPts} 分</dd></div><div><dt>所主击破</dt><dd>战斗记录</dd><dd>+${s.bossPts} 分</dd></div><div><dt>剩余生命</dt><dd>按撤离时生命比例</dd><dd>+${s.hpPts} 分</dd></div><div><dt>牌盒剩余卡牌</dt><dd>${s.cards} 张</dd><dd>+${s.cardPts} 分</dd></div><div><dt>带回符文</dt><dd>${s.runes} 块</dd><dd>+${s.runePts} 分</dd></div><div><dt>剩余金币</dt><dd>计入本次得分</dd><dd>+${s.coinPts} 分</dd></div></dl><div class="lab-score-total"><span>本次行动</span><b>${s.total}<small> 分</small></b></div></section><aside class="lab-score-archive"><div class="lab-instrument-plate" aria-hidden="true"></div><dl><div><dt>累计积分</dt><dd>${st.labTotalScore} 分</dd></div><div><dt>单局最佳</dt><dd>${st.labBestScore} 分</dd></div></dl><p class="ov-note">符文已带回基地。</p></aside></div><footer class="ov-btns lab-flow-actions"><button class="ov-btn ok" data-act="labScoreBack" data-cancel="default">返回主菜单</button></footer></section>`, true);
  UI.act('labScoreBack', () => exitToTitle());
}

export const Nest = sdtDefine('Nest', { openNestPrep, bindBattleStart, startNestBattle, doNestExtract, renderNestMap });
