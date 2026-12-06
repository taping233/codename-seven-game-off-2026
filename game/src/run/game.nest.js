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
import { translateGameText, uiText } from '../ui/game-language.js';
import { displayCardName } from '../cards/card-language.js';

const INSTITUTE_NAMES = {
  研究所入口: 'Institute Entrance',
  '第一轮 · 黑暗元素': 'Round 1 · Dark Elemental',
  '第二轮 · 沙暴元素': 'Round 2 · Sandstorm Elemental',
  神秘商店: 'Mystery Shop',
  '第四轮 · 巨龙': 'Round 4 · Dragon',
  '第五轮 · 恶龙': 'Round 5 · Dread Dragon',
  符文法阵: 'Rune Circle',
  '第七轮 · 黑暗使者': 'Round 7 · Dark Envoy',
  研究所祭坛: 'Institute Altar',
  '最终轮 · 所主': 'Final Round · Overseer',
  撤离点: 'Extraction Point',
  黑暗元素: 'Dark Elemental',
  沙暴元素: 'Sandstorm Elemental',
  巨龙: 'Dragon',
  恶龙: 'Dread Dragon',
  黑暗使者: 'Dark Envoy',
  远古龙尊: 'Ancient Dragon Lord',
  '完全形态·元素领主': 'Elemental Lord (Final Form)',
  风暴之手: 'Hand of the Storm',
  小符文箱: 'Small Rune Chest',
  中符文箱: 'Medium Rune Chest',
  大符文箱: 'Large Rune Chest',
  生命符文: 'Life Rune',
  攻击符文: 'Attack Rune',
  法力符文: 'Mana Rune',
  时光符文: 'Time Rune',
  极速符文: 'Swiftness Rune',
  流血符文: 'Bleed Rune',
  中毒符文: 'Poison Rune',
  冰冻符文: 'Freeze Rune',
  箭矢符文: 'Arrow Rune',
  火球符文: 'Fireball Rune',
  变身符文: 'Shapeshift Rune',
  彩虹符文: 'Rainbow Rune',
  圣洁符文: 'Purity Rune',
  虚空符文: 'Void Rune',
  防御符文: 'Defense Rune',
  不屈符文: 'Defiance Rune',
  灰烬符文: 'Ash Rune',
  无限符文: 'Infinity Rune',
  时空符文: 'Spacetime Rune',
  水: 'Water', 火: 'Fire', 草: 'Grass', 光: 'Light', 暗: 'Dark',
};
const instituteName = name => uiText(name, Object.hasOwn(INSTITUTE_NAMES, name) ? INSTITUTE_NAMES[name] : translateGameText(name));
const runeAttributes = attrs => attrs.map(instituteName).join(uiText('', ' / '));
const runeSummary = rune => uiText(
  `${esc(rune.name)}（${rune.attrs.join('')}·${rune.rarity}）`,
  `${esc(instituteName(rune.name))} (${esc(runeAttributes(rune.attrs))} · ${esc(translateGameText(rune.rarity))})`,
);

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
  UI.showOverlay(uiText('[[icon:download]] 正在保存研究所进度', "[[icon:download]] Saving Institute Progress"),
    `<div role="dialog" aria-modal="true" aria-label="${uiText('研究所进度保存', "Save Institute Progress")}" tabindex="-1"><p class="ov-note">${uiText('正在保存本次收获与推进进度……', "Saving your rewards and progress…")}</p></div>`, true);
  /** @type {(value:boolean) => void} */
  let resolveCompletion = () => {};
  /** @type {Promise<boolean>} */
  const completion = new Promise(resolve => { resolveCompletion = resolve; });
  const checkpoint = createRoomCheckpoint({
    UI, save:saveGame, isCurrent:() => game.nestActive && current(),
    renderRetry:({ saved, run, isCurrent }) => {
      UI.showOverlay(saved ? uiText('[[icon:download]] 研究所进度已保存', "[[icon:download]] Institute Progress Saved") : uiText('[[icon:download]] 研究所进度等待保存', "[[icon:download]] Institute Save Pending"),
        `<div role="dialog" aria-modal="true" aria-label="${uiText('研究所进度保存', "Save Institute Progress")}" tabindex="-1"><p class="ov-note">${saved ? uiText('本次进度已保存，点击继续。', "Progress saved. Select Continue.") : uiText('本次操作与收获已保留，点击重试保存后继续。', "Your action and rewards were retained. Retry saving before continuing.")}</p>
        <div class="ov-btns"><button class="ov-btn ok" data-act="nestProgressRetry">${saved ? uiText('继续', "Continue") : uiText('重试保存并继续', "Retry Save and Continue")}</button></div></div>`, true);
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
      <button class="ov-btn" data-act="nestCostCancel" data-cancel="true">${uiText('返回', "Back")}</button>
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
  cards.forEach(card => counts.set(card.name, { count: (counts.get(card.name)?.count || 0) + 1, card }));
  return `<ul>${[...counts.values()].map(({card, count}) => `<li>${esc(displayCardName(card))} ×${count}</li>`).join('')}</ul>`;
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
    UI.log(uiText('[[icon:cross]] 研究所解锁未保存，请稍后重试', "[[icon:cross]] Could not save the Institute unlock. Try again later."), 'warn');
    return;
  }
  if (result.alreadyUnlocked) return;
  UI.log(uiText('[[icon:door]] 大门开启——基地解锁了新的远征目标', "[[icon:door]] The gate is open. A new expedition destination is unlocked at base."), 'loot');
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
      UI.log(uiText(`[[icon:lock]] 经典生命研究所大门紧闭：需 <b>${need}</b> 把钥匙开门（现有 ${keys}）——钥匙可从收藏进度与成就获得，仓库钥匙卡「使用」可折入储备`, `[[icon:lock]] The Classical Life Institute is locked. You need <b>${need}</b> keys and have ${keys}. Earn keys from collection progress and achievements, or use Key cards in the warehouse to add to your reserves.`), 'warn');
      return;
    }
    game.state = 'modal';
    UI.showOverlay(uiText('[[icon:key]] 经典生命研究所 · 大门', "[[icon:key]] Classical Life Institute · Gate"), `
      <section class="lab-flow lab-gate" data-lab-flow="gate"><header class="lab-flow-head"><div><span>${uiText('01 / 检入通道', "01 / Entry Check")}</span><h2>${uiText('经典生命研究所', "Classical Life Institute")}</h2></div><p>${uiText('大门尚未解锁', "The gate is locked")}</p></header>
      <div class="lab-gate-channel"><div class="lab-instrument-plate" aria-hidden="true"></div><section class="lab-gate-register"><span class="lab-section-kicker">${uiText('开启永久通道', "Permanent Access")}</span><h3>${uiText('钥匙核验', "Key Check")}</h3><p class="ov-note">${uiText(`锈蚀的大门后是感染的实验室。用 <b>${need}</b> 把钥匙打开它？`, `An infected laboratory lies beyond the rusted gate. Spend <b>${need}</b> keys to open it?`)}</p><dl><div><dt>${uiText('钥匙储备', "Keys in Reserve")}</dt><dd>${keys} ${uiText('把', 'keys')}</dd></div><div><dt>${uiText('开门消耗', "Keys Required")}</dt><dd>${need} ${uiText('把', 'keys')}</dd></div><div><dt>${uiText('剩余钥匙', "Keys Remaining")}</dt><dd>${Math.max(0, keys - need)} ${uiText('把', 'keys')}</dd></div></dl><p class="ov-stats">${uiText('开门后可永久通行。保存成功后进入备战。', "Opening the gate grants permanent access. Prepare for the expedition after the unlock is saved.")}</p></section></div>
      <footer class="ov-btns lab-flow-actions">
        <button class="ov-btn ok" data-act="labOpen">${uiText(`开门 · 消耗 ${need} 把钥匙`, `Open Gate · Spend ${need} Keys`)}</button>
        <button class="ov-btn" data-act="labBack" data-cancel="default">${uiText('暂不进入', "Do Not Enter")}</button>
      </footer></section>`, true);
    const active = nestPageBinding();
    UI.act('labOpen', async () => {
      if (!active()) return;
      const result = await Bn.unlockNestGate();
      if (!active()) return;
      if (!result.ok) {
        if (/** @type {Extract<typeof result, {ok:false}>} */ (result).code === 'INSUFFICIENT_KEYS') {
          const { need, available } = /** @type {Extract<typeof result, {code:'INSUFFICIENT_KEYS'}>} */ (result);
          UI.log(uiText(`[[icon:lock]] 钥匙不足：开门需要 <b>${need}</b> 把钥匙（现有 ${available}）`, `[[icon:lock]] Not enough keys. You need <b>${need}</b> and have ${available}.`), 'warn');
        } else if (/** @type {Extract<typeof result, {ok:false}>} */ (result).code === 'INVALID_STATE') UI.log(uiText('[[icon:cross]] 基地钥匙数据异常，未扣除钥匙；请返回基地检查存档', "[[icon:cross]] Base key data is invalid. No keys were spent. Return to base and check the save."), 'warn');
        else UI.log(uiText('[[icon:cross]] 研究所开门未能保存，钥匙未扣除，请稍后重试', "[[icon:cross]] Could not save the gate unlock. No keys were spent. Try again later."), 'warn');
        return;
      }
      if (result.alreadyUnlocked) {
        enterNestPrep();
        return;
      }
      UI.log(uiText('[[icon:key]] 钥匙转动，锈门轰然开启——<b>经典生命研究所</b>向你敞开', '[[icon:key]] The rusted gate swings open. The <b>Classical Life Institute</b> is open to you.'), 'loot');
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
        ${on ? '[[icon:check]]' : '[[icon:cards]]'} ${esc(displayCardName(s2.card))} ×${s2.count}${on ? uiText('（已选）', ' (selected)') : ''}</button>`;
    }).join('');
    const loaded = [...picks.values()];
    const equipped = game.nestEquipped || [];
    const runes = (Bn.data.runes || []).slice(0, 9);
    UI.showOverlay(uiText('[[icon:skull]] 研究所 · 备战', "[[icon:skull]] Institute · Preparation"), `
      <section class="nest-prep lab-flow" data-lab-flow="prep">
        <header class="lab-flow-head"><div><span>${uiText('02 / 牌盒装载', "02 / Load Card Box")}</span><h2>${uiText('研究所 · 备战', "Institute · Preparation")}</h2></div><p>${uiText(`所主：<b>${esc(game.nestBossName || '？？？')}</b> · 出发时已确定`, `Overseer: <b>${esc(instituteName(game.nestBossName) || '???')}</b> · Set at departure`)}</p></header>
        <p class="ov-note">${uiText(`从仓库选入 <b>10</b> 张不同名的招式或装备。出发时另获 5 张初始攻击和 2 张职业卡。<br>
        牌盒最多容纳 30 张卡牌，每张单独占位。卡牌使用后不进入消耗区。最多装备 3 块符文。`, `Choose <b>10</b> different Techniques or Equipment cards from the warehouse. You also receive 5 Basic Attacks and 2 Class cards when you depart.<br> The card box holds up to 30 cards, one per slot. Used cards do not go into the Spent Pile. Equip up to 3 runes.`)}</p>
        <ol class="lab-pack-slots" aria-label="${uiText('已选卡牌', "Selected Cards")}">${Array.from({length:10},(_,i) => `<li${i < picks.size ? ' class="is-loaded"' : ''}><span>${String(i + 1).padStart(2,'0')}</span><b>${esc(loaded[i] ? displayCardName(loaded[i]) : uiText('待装载', 'Empty'))}</b></li>`).join('')}</ol>
        <div class="nest-prep-options">
          <section class="lab-card-workbench"><header><h3>${uiText('仓库候选', "Warehouse Cards")}</h3><span>${uiText(`已选 ${picks.size} / 10 · 可用 ${available.length} 种`, `Selected ${picks.size} / 10 · ${available.length} available`)}</span></header>
          <div class="ov-btns nest-prep-cards" role="group" aria-label="${uiText('候选牌盒卡牌', "Card Box Candidates")}">
            ${list || `<p class="ov-empty">${uiText('仓库里没有可携带的招式或装备', "No eligible Techniques or Equipment in the warehouse")}</p>`}
          </div></section>
          <section class="nest-prep-runes" aria-label="${uiText('装备符文', "Equip Runes")}">
            <header><h3>${uiText('符文嵌槽', "Rune Slots")}</h3><span>${uiText('最多 3 块', "Up to 3")}</span></header><ol class="lab-rune-slots" aria-label="${uiText('当前三个符文槽', "Current Rune Slots")}">${Array.from({length:3},(_,i) => `<li${equipped[i] ? ' class="is-loaded"' : ''}><span>${uiText(`槽 ${i + 1}`, `Slot ${i + 1}`)}</span><b>${esc(equipped[i] ? instituteName(equipped[i].name) : uiText('空槽', 'Empty Slot'))}</b></li>`).join('')}</ol>
            <p class="ov-stats">${uiText(`符文槽（${equipped.length}/3）：${equipped.map(r => esc(r.name)).join('、') || uiText('（空）', "Empty")}`, `Rune slots (${equipped.length}/3): ${equipped.map(r => esc(instituteName(r.name))).join(', ') || 'Empty'}`)}</p>
            ${runes.length ? `<div class="ov-btns nest-prep-rune-controls">${runes.map((rune, i) => {
              const on = equipped.includes(rune);
              return `<button class="mini-btn${on ? ' ok' : ''}" data-act="nestRune${i}" aria-pressed="${on}">${esc(instituteName(rune.name))}${uiText(`（${rune.attrs.join('')}）`, ` (${esc(runeAttributes(rune.attrs))})`)}</button>`;
            }).join('')}</div>` : ''}
          </section>
        </div>
        <footer class="ov-btns nest-prep-actions lab-flow-actions">
          <button class="ov-btn ok" data-act="nestGo" ${picks.size !== 10 ? 'disabled' : ''}>${uiText(`开始远征（${picks.size} / 10）`, `Start Expedition (${picks.size} / 10)`)}</button>
          <button class="ov-btn" data-act="nestBack" data-cancel="default">${uiText('返回主菜单', "Back to Main Menu")}</button>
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
      ${here ? '[[icon:flag]] ' : done ? '[[icon:check]] ' : next ? '[[icon:arrow]] ' : ''}${i + 1}. ${esc(instituteName(cell.name))}</button>`;
  }).join('');
  UI.showOverlay(uiText(`[[icon:skull]] 研究所 · 所主：<b>${esc(game.nestBossName)}</b>`, `[[icon:skull]] Institute · Overseer: <b>${esc(instituteName(game.nestBossName))}</b>`), `
    <p class="ov-stats">${uiText(`推进到第 <b>${game.nestPos + 1}</b>/12 格 · 符文背包 ${game.nestRunes.length} 块 · 槽位：${(game.nestEquipped || []).map(r => esc(r.name)).join('、') || uiText('（空）', "Empty")}`, `Tile <b>${game.nestPos + 1}</b>/12 · Runes in backpack: ${game.nestRunes.length} · Equipped: ${(game.nestEquipped || []).map(r => esc(instituteName(r.name))).join(', ') || 'Empty'}`)}</p>
    <div class="ov-btns">${rows}</div>
    ${(game.pendingRunePick || []).length ? `<div class="ov-btns"><span class="dim">${uiText('中符文箱已打开。从 3 块符文中选择 1 块。', "Medium Rune Chest opened. Choose 1 of 3 runes.")}</span>
      ${(game.pendingRunePick || []).map((r2, i) => `<button class="mini-btn ok" data-act="nestPickRune${i}">${runeSummary(r2)}</button>`).join('')}</div>` : ''}
    ${(game.nestTargetedBox || 0) > 0 ? `<div class="ov-btns"><span class="dim">${uiText(`定向大符文箱 ×${game.nestTargetedBox}——选择属性生成 3 块随机符文；当前可收 ${Math.min(3, Math.max(0, 10 + (SDT.Base.data.nestBagUp || 0) - game.nestRunes.length))}/3 块，超出容量的符文将丢失：`, `Targeted Large Rune Chests ×${game.nestTargetedBox}. Choose an attribute to roll 3 random runes. You have room for ${Math.min(3, Math.max(0, 10 + (SDT.Base.data.nestBagUp || 0) - game.nestRunes.length))}/3. Excess runes will be lost:`)}</span>
      ${['水','火','草','光','暗'].map(at => `<button class="mini-btn ok" data-act="nestBox${at}">${instituteName(at)}</button>`).join('')}</div>` : ''}
    <p class="ov-note">${uiText('战斗使用牌盒作为牌库。开局抽 5 张牌，每回合抽 1 张牌并获得 2 点基础能量。战斗结束后，生命恢复至上限。', "Your card box is your deck. Draw 5 cards at the start, then draw 1 card and gain 2 base energy each turn. HP fully restores after each battle.")}</p>`, true);
  const active = nestPageBinding();
  rememberNestPage(renderNestMap);
  NEST_MAP.forEach((cell, i) => UI.act('nestCell' + i, () => { if (active() && !game.battleActive && i === game.nestPos + 1) return enterNestCell(cell); }));
  const runePicks = game.pendingRunePick;
  (game.pendingRunePick || []).forEach((r2, i) => UI.act('nestPickRune' + i, () => {
    if (!active() || game.pendingRunePick !== runePicks) return;
    const cap = 10 + (SDT.Base.data.nestBagUp || 0);
    if (game.nestRunes.length >= cap) { UI.log(uiText(`[[icon:gem]] 符文背包已满（${cap} 块）`, `[[icon:gem]] Rune backpack full (${cap} slots).`), 'warn'); return; }
    game.nestRunes.push(r2);
    game.pendingRunePick = null;
    UI.log(uiText(`[[icon:gem]] 带走了【${esc(r2.name)}】（${r2.attrs.join('')}·${r2.rarity}）`, `[[icon:gem]] Collected ${runeSummary(r2)}.`), 'loot');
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
    UI.log(uiText(`[[icon:gem]] 定向大符文箱：获得 ${received} 块【${at}】属性符文${received < 3 ? `，符文背包已满，丢失 ${3 - received} 块` : ''}`, `[[icon:gem]] Targeted Large Rune Chest: gained ${received} ${esc(instituteName(at))} runes${received < 3 ? `, lost ${3 - received} because the rune backpack was full` : ''}.`), 'loot');
    return saveNestProgress();
  };
  if (receive === 3) return commit();
  confirmNestCost(uiText('定向符文箱 · 容量不足', "Targeted Rune Chest · Insufficient Space"), `<p class="ov-stats">${uiText(`符文背包 ${game.nestRunes.length}/${cap} 块`, `Rune backpack: ${game.nestRunes.length}/${cap}`)}</p>
    <p>${uiText(`消耗 1 个定向箱，生成 3 块【${esc(at)}】属性符文：可收下 <b>${receive}</b> 块，将丢失 <b>${3 - receive}</b> 块。`, `Spend 1 Targeted Chest to roll 3 ${esc(instituteName(at))} runes. You can keep <b>${receive}</b> and will lose <b>${3 - receive}</b>.`)}</p>
    <p class="ov-note">${uiText('返回会保留箱子，本次尚未生成符文。', "Going back keeps the chest unopened. No runes have been generated.")}</p>`, uiText(`开箱：收下 ${receive} 块，丢失 ${3 - receive} 块`, `Open Chest: Keep ${receive}, Lose ${3 - receive}`), commit, renderNestMap);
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
    UI.log(uiText('[[icon:cross]] 战斗未能开始，原进度已保留，请重新点击下一格', "[[icon:cross]] Could not start battle. Your progress was kept. Select the next tile again."), 'warn');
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
    UI.log(uiText('[[icon:heart]] 研究所的疗息雾气让队伍恢复力气——整队再战', "[[icon:heart]] The Institute’s restorative mist refreshes the party. Regroup and try again."), 'sys');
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
  UI.log(uiText('[[icon:gem]] 击败所主，获得 2 个大符文箱、1 个定向大符文箱，另获 5 金币。', "[[icon:gem]] Overseer defeated. You gained 2 Large Rune Chests, 1 Targeted Large Rune Chest, and 5 coins."), 'loot');
  const defeatedBoss = game.nestBoss || NEST_BOSSES.find(boss => boss.name === game.nestBossName);
  if (defeatedBoss) {
    const slot = SDT.Base.slot, seed = game.seed;
    Promise.resolve(SDT.Base.recordNestBoss(defeatedBoss.name)).then(async result => {
      if (SDT.Base.slot !== slot || game.seed !== seed) return;
      if (result.persisted === false && SDT.Base.slot) UI.log(uiText('[[icon:cross]] 所主击败记录尚未保存，请重试保存', "[[icon:cross]] The Overseer defeat was not saved. Retry saving."), 'warn');
      await SDT.Meta.checkUnlocks();
    });
  }
}

/* —— 奖励：搜刮点与符文箱 —— */
function grantNestRewards(reward) {
  if (!reward) return;
  (reward.chests || []).forEach(() => {
    const pool = SDT.Cards.all().filter(c => SDT.Cards.isRandomObtainable(c));
    if (pool.length) { const c = pool[ri(pool.length)]; game.cardBox.push({ ...c }); UI.log(uiText(`[[icon:cards]] 从搜刮点获得「${esc(c.name)}」，已放入牌盒。`, `[[icon:cards]] Found “${esc(displayCardName(c))}” and added it to the card box.`), 'loot'); }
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
    UI.log(uiText(`[[icon:gem]] ${spec.name} · 获得 ${coins} 金币。返回地图选择 1 块符文。`, `[[icon:gem]] ${esc(instituteName(spec.name))} · Gained ${coins} coins. Return to the map to choose 1 rune.`), 'loot');
    return;
  }
  for (let k = 0; k < n; k++) {
    if (game.nestRunes.length >= cap) { got.push(uiText('（符文背包已满，未能收下）', "(Rune backpack full. Rune not collected.)")); continue; }
    const r = rollRune(() => Random.random('nest'));
    game.nestRunes.push(r);
    got.push(runeSummary(r));
  }
  UI.log(uiText(`[[icon:gem]] ${spec.name} · 获得 ${coins} 金币 · ${got.join('、') || uiText('空', "None")}`, `[[icon:gem]] ${esc(instituteName(spec.name))} · Gained ${coins} coins · ${got.join(', ') || 'None'}`), 'loot');
}

/* —— 符文法阵：献祭 3 张牌选 1 符文；或献祭整个牌盒紧急撤离 —— */
function openRuneCircle(done) {
  const runes = Array.from({ length: 5 }, () => rollRune(() => Random.random('nest')));
  const eligible = () => game.cardBox.filter(c => !SDT.Base.isSha(c));
  const render = (notice = '') => {
    UI.showOverlay(uiText('[[icon:sparkles]] 符文法阵', "[[icon:sparkles]] Rune Circle"), `
      <section class="lab-flow lab-rune-exchange" data-lab-flow="runes"><header class="lab-flow-head"><div><span>${uiText('03 / 符文交换', "03 / Rune Exchange")}</span><h2>${uiText('符文法阵', "Rune Circle")}</h2></div><p>${uiText(`符文背包 ${game.nestRunes.length} / ${10 + (SDT.Base.data.nestBagUp || 0)}`, `Rune backpack: ${game.nestRunes.length} / ${10 + (SDT.Base.data.nestBagUp || 0)}`)}</p></header>
      <div class="lab-exchange-layout"><section class="lab-sacrifice-register"><span class="lab-section-kicker">${uiText('代价 / 按牌盒顺序', "Cost / Card Box Order")}</span><h3>${uiText('献祭卡牌', "Sacrifice Cards")}</h3>${nestCardCostHTML(eligible().slice(0,3))}<p class="ov-note">${uiText(`有 ${eligible().length} 张卡牌可献祭。初始攻击不参与。`, `Eligible cards: ${eligible().length}. Basic Attacks are excluded.`)}</p></section><section class="lab-rune-offers"><header><h3>${uiText('选择一块符文', "Choose a Rune")}</h3><span>${uiText('5 选 1', "Choose 1 of 5")}</span></header><p class="ov-note">${uiText('按牌盒顺序献祭前 3 张可献祭卡牌，从 5 块符文中选 1 块。也可献祭所有可献祭卡牌后紧急撤离。确认前会列出卡牌清单。', "Sacrifice the first 3 eligible cards in card box order to choose 1 of 5 runes. You can also sacrifice all eligible cards to extract early. Review the card list before confirming.")}</p>
      ${notice ? `<p role="status">${esc(notice)}</p>` : ''}
      <div class="ov-btns">${runes.map((r, i) => `<button class="ov-btn" data-act="rc${i}">${runeSummary(r)}</button>`).join('')}</div>
      </section></div><footer class="ov-btns lab-flow-actions"><button class="ov-btn ghost" data-act="rcBox">${uiText('献祭并撤离', "Sacrifice and Extract")}</button>
      <button class="ov-btn" data-act="rcBack" data-cancel="default">${uiText('返回地图', "Back to Map")}</button></footer></section>`, true);
    const active = nestPageBinding();
    rememberNestPage(() => render(notice));
    runes.forEach((r, i) => UI.act('rc' + i, () => {
      if (!active()) return;
      const cap = 10 + (SDT.Base.data.nestBagUp || 0), sac = eligible().slice(0, 3);
      if (game.nestRunes.length >= cap) { UI.log(uiText(`[[icon:gem]] 符文背包已满（${cap} 块）`, `[[icon:gem]] Rune backpack full (${cap} slots).`), 'warn'); return; }
      if (sac.length < 3) { UI.log(uiText('[[icon:cross]] 牌盒中可献祭的卡牌不足 3 张（初始攻击不能献祭）', "[[icon:cross]] There are fewer than 3 eligible cards in the card box. Basic Attacks cannot be sacrificed."), 'warn'); return; }
      confirmNestCost(uiText('确认献祭 3 张卡牌', "Confirm Sacrifice of 3 Cards"), `<p>${uiText(`献祭下列卡牌可获得「${esc(r.name)}」（${r.attrs.join('')} · ${r.rarity}）。献祭的卡牌将永久丢失。`, `Sacrifice the following cards for ${runeSummary(r)}. Sacrificed cards are permanently lost.`)}</p>${nestCardCostHTML(sac)}`, uiText('献祭 3 张并领取符文', "Sacrifice 3 Cards and Claim Rune"), () => {
        const now = eligible().slice(0, 3);
        if (now.length !== sac.length || now.some((c, n) => c !== sac[n]) || game.nestRunes.length >= 10 + (SDT.Base.data.nestBagUp || 0)) {
          render(uiText('牌盒或符文容量已变化，请重新确认。', "The card box or rune capacity has changed. Review the selection and confirm again.")); return;
        }
        game.cardBox = game.cardBox.filter(c => !sac.includes(c));
        game.nestRunes.push(r);
        UI.log(uiText(`[[icon:sparkles]] 献祭 3 张卡牌，符文法阵赐下【${esc(r.name)}】（${r.attrs.join('')}）`, `[[icon:sparkles]] Sacrificed 3 cards and received ${runeSummary(r)} from the Rune Circle.`), 'loot');
        return done();
      }, () => render());
    }));
    UI.act('rcBox', () => {
      if (!active()) return;
      const sac = eligible();
      confirmNestCost(uiText('确认献祭牌盒并撤离', "Confirm Card Sacrifice and Extract"), `<p>${uiText(`确认后永久丢失以下 <b>${sac.length}</b> 张卡牌并撤离。初始攻击不参与献祭。`, `Confirming permanently removes the following <b>${sac.length}</b> cards and starts extraction. Basic Attacks are excluded.`)}</p>${nestCardCostHTML(sac)}`, uiText(`献祭 ${sac.length} 张并撤离`, `Sacrifice ${sac.length} Cards and Extract`), () => {
        const now = eligible();
        if (now.length !== sac.length || now.some((c, n) => c !== sac[n])) { render(uiText('牌盒已变化，请重新确认。', "The card box has changed. Review the list and confirm again.")); return; }
        game.cardBox = game.cardBox.filter(c => SDT.Base.isSha(c));
        UI.log(uiText('[[icon:exit]] 已献祭牌盒中所有可献祭卡牌，开始紧急撤离。', "[[icon:exit]] All eligible cards in the card box were sacrificed. Starting emergency extraction."), 'sys');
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
    UI.showOverlay(uiText('[[icon:altar]] 研究所祭坛', "[[icon:altar]] Institute Altar"), `
      <p class="ov-note">${uiText(`抉择：获得 1 张<b>英雄卡</b>与 1 张<b>职业卡</b>；或获得 <b>3</b> 次改变任一符文属性的机会（剩 ${remaining()} 次）。`, `Choose 1 <b>Hero card</b> and 1 <b>Class card</b>, or receive <b>3</b> chances to change a rune’s attribute (${remaining()} remaining).`)}</p>
      <div class="ov-btns">
        <button class="ov-btn ok" data-act="naHero" ${rerollChoice() ? 'disabled' : ''}>${uiText('获得英雄卡与职业卡', "Gain Hero and Class Cards")}</button>
        <button class="ov-btn" data-act="naReroll" ${remaining() <= 0 || !game.nestRunes.length ? 'disabled' : ''}>${uiText('改变一块符文的属性（-1 次）', "Change a Rune’s Attribute (−1 Use)")}</button>
        <button class="ov-btn" data-act="naBack" data-cancel="default">${uiText('返回地图', "Back to Map")}</button>
      </div>`, true);
    const active = nestPageBinding();
    rememberNestPage(render);
    UI.act('naHero', () => {
      if (!active() || rerollChoice()) return;
      const hero = SDT.Cards.all().find(c => c.hero);
      const cls = SDT.Cards.all().filter(c => c.rarity === '职业' && !c.hero);
      if (!hero || !cls.length) { UI.log(uiText('祭坛奖励卡池暂不可用，尚未选择或消耗本节点。', "Altar reward cards are unavailable. The node and your choice remain open."), 'warn'); return; }
      game.cardBox.push({ ...hero }, { ...cls[ri(cls.length)] });
      UI.log(uiText('[[icon:helmet]] 祭坛赐下英雄卡与职业卡（入牌盒）', "[[icon:helmet]] The altar granted a Hero card and a Class card. Both went into the card box."), 'loot');
      return done();
    });
    UI.act('naReroll', () => {
      if (!active() || remaining() <= 0) return;
      const r = game.nestRunes[ri(game.nestRunes.length)];
      if (!r) return;
      const old = runeAttributes(r.attrs);
      r.attrs = [rollAttribute(() => Random.random('nest'))];
      if (Random.random('nest') < 0.007) r.attrs.push(rollAttribute(() => Random.random('nest'), r.attrs));
      game.nestAltarChoice = { position, remaining:remaining() - 1 };
      UI.log(uiText(`[[icon:sparkles]] 【${esc(r.name)}】属性 ${old} → ${r.attrs.join('')}`, `[[icon:sparkles]] ${esc(instituteName(r.name))} attributes: ${esc(old)} → ${esc(runeAttributes(r.attrs))}`), 'loot');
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
    UI.showOverlay(uiText('[[icon:coin]] 研究所 · 神秘商店', "[[icon:coin]] Institute · Mystery Shop"), `
      <p class="ov-stats">${uiText('金币', 'Coins')} <b>${game.coins}</b></p>
      <h3 class="set-h">${uiText('随机卡牌（3 币）', "Random Cards (3 Coins)")}</h3>
      <div class="ov-btns">${cardSlots.map((s2, i) => !s2.sold && s2.card ? `<button class="ov-btn" data-act="nsC${i}">${esc(displayCardName(s2.card))}${uiText(`（${s2.card.rarity}）3 币`, ` (${esc(translateGameText(s2.card.rarity))}) 3 coins`)}</button>` : `<span class="dim">${uiText('已售', "Sold")}</span>`).join(' ')}</div>
      <h3 class="set-h">${uiText('职业卡', "Class Cards")}</h3>
      <div class="ov-btns">${classSlots.map((s2, i) => !s2.sold && s2.card ? `<button class="ov-btn" data-act="nsK${i}">${esc(displayCardName(s2.card))} ${s2.price} ${uiText('币', 'coins')}</button>` : `<span class="dim">${uiText('已售', "Sold")}</span>`).join(' ')}</div>
      <h3 class="set-h">${uiText('符文（古朴 4 / 稀有 5 / 史诗 6 · 双属性翻倍）', "Runes (Vintage 4 / Rare 5 / Epic 6 · Dual Attributes Double the Price)")}</h3>
      <div class="ov-btns">${runeSlots.map((s2, i) => !s2.sold && s2.rune ? `<button class="ov-btn ${s2.rune.rarity === '史诗' ? 'ok' : ''}" data-act="nsR${i}">${esc(instituteName(s2.rune.name))}${uiText(`（${s2.rune.attrs.join('')}）${s2.price} 币`, ` (${esc(runeAttributes(s2.rune.attrs))}) ${s2.price} coins`)}</button>` : `<span class="dim">${uiText('已售', "Sold")}</span>`).join(' ')}</div>
      <div class="ov-btns"><button class="ov-btn ok" data-act="nsBack" data-cancel="default">${uiText('返回地图', "Back to Map")}</button></div>`, true);
    const active = nestPageBinding();
    rememberNestPage(render);
    const buy = (slot, act) => {
      if (!active() || !slot || slot.sold) return;
      if (act !== 'rune' && !slot.card) return;
      const cap = 10 + (SDT.Base.data.nestBagUp || 0);
      if (act === 'rune' && game.nestRunes.length >= cap) { UI.log(uiText(`[[icon:gem]] 符文背包已满（${cap} 块）`, `[[icon:gem]] Rune backpack full (${cap} slots).`), 'warn'); return; }
      if (game.coins < slot.price) { UI.log(uiText('[[icon:coin]] 金币不足', "[[icon:coin]] Insufficient coins."), 'warn'); return; }
      game.coins -= slot.price;
      slot.sold = true;
      if (act === 'rune') { game.nestRunes.push(slot.rune); UI.log(uiText(`[[icon:gem]] 购入符文【${esc(slot.rune.name)}】`, `[[icon:gem]] Purchased ${esc(instituteName(slot.rune.name))}.`), 'coin'); }
      else { game.cardBox.push({ ...slot.card }); UI.log(uiText(`[[icon:coin]] 购入【${esc(slot.card.name)}】入牌盒`, `[[icon:coin]] Purchased ${esc(displayCardName(slot.card))} and added it to the card box.`), 'coin'); }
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
  UI.showOverlay(uiText('[[icon:cross]] 研究所撤离尚未保存', "[[icon:cross]] Institute Extraction Not Saved"), `
    <div role="dialog" aria-modal="true" aria-label="${uiText('研究所撤离保存', "Save Institute Extraction")}" tabindex="-1"><p class="ov-note">${uiText('符文与结算记录保留在本次研究所进度中，可继续重试保存。', "Your runes and settlement record were kept with this Institute run. You can retry saving.")}</p>
    <p class="ov-stats">${esc(uiText(message || '保存暂不可用', 'Saving is unavailable. Retry the same extraction.'))}</p>
    <div class="ov-btns"><button class="ov-btn ok" data-act="nestExtractRetry">${uiText('重试保存并撤离', "Retry Save and Extract")}</button></div></div>`, true);
  UI.act('nestExtractRetry', () => doNestExtract());
  UI.refresh(game);
}

function captureNestExtraction() {
  const slotId = getActiveSlot();
  let runId = null;
  if (slotId != null) {
    const identity = RunStorage.readIdentity(slotId);
    if (!identity.ok) return { ok: false, message: uiText(identity.message || '无法读取研究所进度身份', 'Could not identify the current Institute save.') };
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
      UI.log(uiText(`[[icon:cross]] 研究所撤离未保存：${esc(captured.message)}；原进度已保留`, `[[icon:cross]] Institute extraction was not saved. ${esc(captured.message)} Your progress was retained.`), 'warn');
      renderNestMap();
      return false;
    }
    pendingNestExtract = captured.value;
  }
  const pending = pendingNestExtract;
  const work = (async () => {
    game.state = 'modal';
    UI.showOverlay(uiText('[[icon:exit]] 正在整理研究所撤离', "[[icon:exit]] Saving Institute Extraction"), `<div role="dialog" aria-modal="true" aria-label="${uiText('研究所撤离保存', "Save Institute Extraction")}" tabindex="-1"><p class="ov-note">${uiText('正在保存带回符文与研究所结算……', "Saving the recovered runes and Institute results…")}</p></div>`, true);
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
        showNestExtractRetry(pending, /** @type {Extract<typeof result, {ok:false}>} */ (result).message || /** @type {Extract<typeof result, {ok:false}>} */ (result).code || uiText('存档暂不可用', "Save unavailable"));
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
    UI.log(uiText('[[icon:exit]] <b>研究所撤离成功！</b>符文已运回基地', "[[icon:exit]] <b>Institute extraction successful!</b> Your runes are back at base."), 'ok');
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
  UI.showOverlay(uiText('[[icon:exit]] 经典生命研究所 · 行动结算', "[[icon:exit]] Classical Life Institute · Results"), `
    <section class="lab-flow lab-settlement" data-lab-flow="settlement"><header class="lab-flow-head"><div><span>${uiText('04 / 行动交割', "04 / Return")}</span><h2>${uiText('研究所 · 行动结算', "Institute · Results")}</h2></div><p>${uiText('撤离结算已保存', "Extraction results saved")}</p></header><div class="lab-settlement-layout"><section class="lab-score-ledger"><header><h3>${uiText('行动记分单', "Score Sheet")}</h3><span>${uiText('表现 / 记录 / 计分', "Performance / Record / Points")}</span></header><dl class="lab-score-rows"><div><dt>${uiText('击杀', "Kills")}</dt><dd>${s.kills} × ${LAB_SCORE.killMinor}</dd><dd>+${s.killPts} ${uiText('分', 'pts')}</dd></div><div><dt>${uiText('所主击破', "Overseer Defeated")}</dt><dd>${uiText('战斗记录', "Battle Record")}</dd><dd>+${s.bossPts} ${uiText('分', 'pts')}</dd></div><div><dt>${uiText('剩余生命', "Remaining HP")}</dt><dd>${uiText('按撤离时生命比例', "HP percentage at extraction")}</dd><dd>+${s.hpPts} ${uiText('分', 'pts')}</dd></div><div><dt>${uiText('牌盒剩余卡牌', "Cards in Card Box")}</dt><dd>${s.cards} ${uiText('张', 'cards')}</dd><dd>+${s.cardPts} ${uiText('分', 'pts')}</dd></div><div><dt>${uiText('带回符文', "Recovered Runes")}</dt><dd>${s.runes} ${uiText('块', 'runes')}</dd><dd>+${s.runePts} ${uiText('分', 'pts')}</dd></div><div><dt>${uiText('剩余金币', "Remaining Coins")}</dt><dd>${uiText('计入本次得分', "Counts toward this score")}</dd><dd>+${s.coinPts} ${uiText('分', 'pts')}</dd></div></dl><div class="lab-score-total"><span>${uiText('本次行动', "Run Score")}</span><b>${s.total}<small> ${uiText('分', 'pts')}</small></b></div></section><aside class="lab-score-archive"><div class="lab-instrument-plate" aria-hidden="true"></div><dl><div><dt>${uiText('累计积分', "Total Points")}</dt><dd>${st.labTotalScore} ${uiText('分', 'pts')}</dd></div><div><dt>${uiText('单局最佳', "Best Run")}</dt><dd>${st.labBestScore} ${uiText('分', 'pts')}</dd></div></dl><p class="ov-note">${uiText('符文已带回基地。', "Runes were returned to base.")}</p></aside></div><footer class="ov-btns lab-flow-actions"><button class="ov-btn ok" data-act="labScoreBack" data-cancel="default">${uiText('返回主菜单', "Back to Main Menu")}</button></footer></section>`, true);
  UI.act('labScoreBack', () => exitToTitle());
}

export const Nest = sdtDefine('Nest', { openNestPrep, bindBattleStart, startNestBattle, doNestExtract, renderNestMap });
