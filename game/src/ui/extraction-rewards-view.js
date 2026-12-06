import { translateGameText, uiText } from './game-language.js';
import { displayCardName } from '../cards/card-language.js';
import { cardPackCount } from '../cards/card-packs.js';
import { uiDisclosure } from './ui-disclosure.js';
import { runMementoHTML } from './run-memento-view.js';
import { esc, escAttr } from '../core/shared.js';
import '../../css/extraction-rewards.css';

const countOf = stacks => stacks.reduce((n, stack) => n + stack.count, 0);
const rarities = ['古朴', '稀有', '史诗', '传说', '棱彩'];
const smartDescription = () => uiText('按估值从高到低入库，同估值按背包原次序。', 'Deposit higher-value cards first. Ties follow backpack order.');
const rarityOfCard = (card, rarityOf) => rarityOf?.(card) || card.rarity || '古朴';
export const extractionRarityRank = (card, rarityOf) => rarities.indexOf(rarityOfCard(card, rarityOf));

// Presentation only. Original indices survive the rarity sort; commands still own capacity and value order.
function cardGrid(stacks, { cardHTML, rarityOf, action, room = 0, pending = false, awaitingDeposit = false }) {
  return stacks.map((stack, index) => ({ ...stack, index, rarity: rarityOfCard(stack.card, rarityOf) }))
    .sort((a, b) => rarities.indexOf(b.rarity) - rarities.indexOf(a.rarity) || a.index - b.index)
    .map(({ card, count, index, rarity }) => {
      const take = Math.min(count, Math.max(0, room));
      const canDeposit = take > 0 && !awaitingDeposit;
      const cardName = displayCardName(card);
      const displayRarity = translateGameText(rarity);
      const amount = take < count ? `${take}/${count}` : String(take);
      const availability = awaitingDeposit ? uiText('请先重试上次入库', 'Retry the previous deposit first')
        : take ? uiText(`可入库 ${take}/${count} 张`, `Can deposit ${take}/${count} cards`) : uiText('仓库已满', 'Warehouse Full');
      const actionLabel = awaitingDeposit ? uiText('等待上次入库', 'Previous Deposit Pending')
        : take ? uiText(`入库 ${amount} 张`, `Deposit ${amount}`) : uiText('仓库已满', 'Warehouse Full');
      return `<article class="exr-item" data-exr-key="${escAttr(JSON.stringify(card))}" data-rarity="${escAttr(rarity)}">
        <div class="exr-item-meta"><span class="exr-rarity-mark" aria-label="${escAttr(displayRarity)}"></span><b>×${esc(count)}</b></div>
        <button type="button" class="exr-card-preview" data-act="${action}" data-i="${index}" aria-label="${escAttr(uiText(`查看${cardName}详情，${displayRarity}，${count}张`, `Inspect ${cardName}, ${displayRarity}, quantity ${count}`))}">
          <span class="exr-card-face" inert aria-hidden="true">${cardHTML(card, 'sm')}</span>
        </button>
        ${pending ? `<button type="button" class="exr-deposit ext-card${canDeposit ? '' : ' off'}" data-act="exStash" data-i="${index}" ${canDeposit ? '' : 'disabled'} aria-disabled="${!canDeposit}" aria-label="${escAttr(cardName)} · ${escAttr(availability)}" title="${escAttr(availability)}"><span>${actionLabel}</span></button>` : ''}
      </article>`;
    }).join('');
}

function resourcesHTML(wood, rations) {
  return `<div class="exr-resources"><div><span>[[icon:wood]] ${uiText('木材', 'Timber')}</span><b>×${esc(wood)}</b></div><div><span>[[icon:bread]] ${uiText('口粮', 'Rations')}</span><b>×${esc(rations)}</b></div></div>`;
}

function pocketHTML({ pocketKept, pocketLost, pocketRuleLost = 0, keptPocket = [], compact = false }) {
  return `<section class="exr-pocket"><div class="exr-pocket-heading"><h3>[[icon:pocket]] ${uiText('待复原', 'Awaiting Recovery')}</h3><p class="exr-pocket-count"><b>${esc(pocketKept)}</b><small>${uiText(' 张', ' cards')}</small></p></div>
    ${uiDisclosure({ className:'exr-pocket-list', label:!compact && keptPocket.length ? uiText('复原说明与卡牌', 'Recovery Details and Cards') : uiText('复原说明', 'Recovery Details'), content:`<p>${uiText('已送至仓库「待复原」。用钥匙复原后才能携带。', 'Moved to Recovery in the warehouse. Use Keys to recover these cards before carrying them.')}</p><p class="exr-pocket-loss">${uiText(`逐张 1/3 概率保留 · 随机丢失 ${Math.max(0, pocketLost - pocketRuleLost)} 张`, `Each card has a 1-in-3 chance of being kept · ${Math.max(0, pocketLost - pocketRuleLost)} cards lost at random`)}${pocketRuleLost ? uiText(` · 不符合带出条件 ${esc(pocketRuleLost)} 张`, ` · ${esc(pocketRuleLost)} cards ineligible for extraction`) : ''}</p>
    ${!compact && keptPocket.length ? `<ul>${keptPocket.map((s, i) => `<li><button type="button" data-act="exPocketInspect" data-i="${i}">${esc(displayCardName(s.card))} <b>×${esc(s.count)}</b></button></li>`).join('')}</ul>` : ''}` })}</section>`;
}

function capacityHTML(used, cap, room) {
  const percent = cap > 0 ? Math.min(100, Math.max(0, used / cap * 100)) : 100;
  return `<div class="exr-capacity"><div><span>[[icon:archive]] ${uiText('仓库容量', 'Warehouse Capacity')}</span><strong>${esc(used)}<small> / ${esc(cap)}${uiText(' 格', ' slots')}</small></strong></div><div class="exr-meter" role="meter" aria-label="${uiText('仓库容量', 'Warehouse Capacity')}" aria-valuemin="0" aria-valuemax="${escAttr(cap)}" aria-valuenow="${escAttr(used)}"><i style="width:${percent}%"></i></div><p>${room ? uiText(`还能入库 <b>${esc(room)}</b> 张`, `Room for <b>${esc(room)}</b> more cards`) : uiText('仓库已满', 'Warehouse Full')}</p><p>${uiText('卡牌每张、符文每块各占1格', 'Each card and rune takes one slot.')}</p></div>`;
}

function growthHTML(receipt) {
  const growth = receipt.growth;
  if (!growth?.before || !growth?.after) return '';
  const { before, after } = growth;
  const need = Math.max(1, Number(growth.nextLevelXp) || 1);
  const xp = Math.min(need, Math.max(0, Number(after.xp) || 0));
  const percent = growth.maxed ? 100 : xp / need * 100;
  const effects = (growth.effects || []).filter(effect => effect.after > effect.before);
  return `<section class="exr-growth" aria-label="${uiText('人物成长', 'Character Progression')}">
    <div class="exr-growth-heading"><b>${esc(translateGameText(growth.characterName) || uiText('人物', 'Character'))}</b><span>${before.lv === after.lv ? `Lv.${esc(after.lv)}` : `Lv.${esc(before.lv)} → Lv.${esc(after.lv)}`}${growth.maxed ? ' · MAX' : ''}</span></div>
    <div class="exr-growth-progress" role="progressbar" aria-label="${uiText('结算后人物经验', 'Character Experience After the Run')}" aria-valuemin="0" aria-valuemax="${growth.maxed ? 100 : need}" aria-valuenow="${growth.maxed ? 100 : xp}"><i style="width:${percent}%"></i></div>
    <p class="exr-growth-note">${growth.maxed ? uiText('已满级', 'Max Level') : `${xp} / ${need} XP`}</p>
    ${effects.length ? `<ul class="exr-growth-effects">${effects.map(effect => `<li><span>${esc(translateGameText(effect.label))}</span><b>+${esc(effect.before)} → +${esc(effect.after)}</b></li>`).join('')}</ul>` : ''}
  </section>`;
}

/** @typedef {import('../hub/game.store.types.js').CardSnapshot} ExtractionCard
 * @typedef {{card: ExtractionCard, count: number}} ExtractionStack
 * @typedef {{cardHTML: (card: ExtractionCard, size: string) => string, rarityOf: (card: ExtractionCard) => string}} ExtractionRenderers
 * @typedef {Partial<ReturnType<typeof import('../hub/extraction.commands.js').buildExtractionReceipt>>} ExtractionReceipt
 */
/** @param {Partial<ExtractionRenderers & {remainingCards: ExtractionStack[], savedCards: ExtractionStack[], keptPocket: ExtractionStack[], pocketKept: number, pocketLost: number, pocketRuleLost: number, wood: number, rations: number, stashUsed: number, stashCap: number, room: number, coins: number, shaN: number, starterSha: number, otherN: number, broughtByName: Map<string, number>, sourceIdentityVersion: 1, notice: string, confirmFinish: boolean, pendingDepositCount: number, resourceOnly: boolean}>} [options] */
export function extractionStashHTML({ remainingCards = [], savedCards = [], keptPocket = [], pocketKept = 0, pocketLost = 0, pocketRuleLost = 0,
  wood = 0, rations = 0, stashUsed = 0, stashCap = 0, room = 0, coins = 0, shaN = 0, starterSha = 0, otherN = 0,
  cardHTML, rarityOf, notice = '', confirmFinish = false, pendingDepositCount = 0, resourceOnly = false } = {}) {
  const remaining = countOf(remainingCards), saved = countOf(savedCards);
  const awaitingDeposit = pendingDepositCount > 0;
  const confirming = confirmFinish && remaining > 0 && !awaitingDeposit;
  const canStore = Math.min(remaining, Math.max(0, room));
  const allFit = remaining > 0 && canStore === remaining;
  const bulk = awaitingDeposit
    ? `<p>${uiText('请先重试上次入库，确认结果后可继续整理。', 'Retry the previous deposit before continuing.')}</p><button type="button" class="exr-button exr-primary" data-act="exRetryStash">${uiText(`重试上次入库 ${esc(pendingDepositCount)} 张`, `Retry Deposit of ${esc(pendingDepositCount)} Cards`)}</button>`
    : !remaining ? ''
    : `${allFit ? `<button type="button" class="exr-button exr-primary" data-act="exAll">${uiText('全部入库', 'Deposit All')} <b>${esc(remaining)}${uiText(' 张', ' cards')}</b></button>` : ''}
      <button type="button" class="exr-button ${allFit ? 'exr-secondary' : 'exr-primary'}" data-act="exRarity" ${canStore ? '' : 'disabled'} title="${uiText('优先入库高稀有度卡牌，同稀有度按背包原顺序', 'Deposit higher-rarity cards first. Ties follow backpack order.')}">${uiText('按稀有度入库', 'Deposit by Rarity')}${canStore ? ` ${canStore}${uiText(' 张', ' cards')}` : ''}</button>
      ${!allFit ? `<button type="button" class="exr-button exr-secondary" data-act="exSmart" ${canStore ? '' : 'disabled'} title="${smartDescription()}">${uiText('按估值入库', 'Deposit by Value')}</button>` : ''}`;
  return `<div class="pg exr-page sdt-feedback-theme" id="exMain" data-unclaimed-cards="${escAttr(remaining)}" data-reveal="${!notice}">
    <header class="exr-header"><div><p class="exr-eyebrow">${uiText('远征交割站', 'Expedition Transfer Station')}</p><h2 class="exr-success-title">${uiText('整理战利品', 'Sort Loot')}</h2></div><ol class="exr-transfer-steps" aria-label="${uiText('交割顺序', 'Transfer Steps')}"><li><b>01</b><span>${uiText('待分拣', 'Sort')}</span></li><li><b>02</b><span>${uiText('入库', 'Deposit')}</span></li><li><b>03</b><span>${uiText('签收', 'Complete')}</span></li></ol></header>
    <div class="exr-layout"><section class="exr-loot" aria-label="${uiText('本次战利品', 'Expedition Loot')}">
      <div class="exr-section-title"><div><h3>${uiText('待入库', 'Awaiting Deposit')} <b>${esc(remaining)}</b><small>${uiText(' 张', ' cards')}</small></h3></div><p>${resourceOnly ? uiText('撤离可带回卡包和其他物资。卡包入库后，在基地后勤仓库开启。', 'Extract with card packs and supplies. After depositing packs, open them at the Logistics Warehouse.') : uiText('点击卡牌查看详情，点击入库按钮存入仓库。', 'Select a card to view its details. Use Deposit to send it to the warehouse.')}</p></div>
      <p class="exr-notice" role="status" aria-live="polite">${esc(notice)}</p>
      <div class="exr-card-scroll"><div class="exr-card-grid">${remaining ? cardGrid(remainingCards, { cardHTML, rarityOf, action: 'exInspect', pending: true, room, awaitingDeposit }) : `<div class="exr-empty"><span>[[icon:archive]]</span><h3>${saved ? uiText('卡牌已入库', 'Cards Deposited') : uiText('本次没有待入库卡牌', 'No Cards to Deposit')}</h3></div>`}</div>
        ${saved ? `<details class="exr-saved-shelf"><summary>[[icon:check]] ${uiText(`本次已入库 ${esc(saved)} 张`, `Deposited ${esc(saved)} cards`)} </summary><div class="exr-card-grid">${cardGrid(savedCards, { cardHTML, rarityOf, action: 'exSavedInspect' })}</div></details>` : ''}
      </div>
    </section><section class="exr-store exr-transfer-dock" aria-label="${uiText('入库台', 'Deposit Desk')}">
      <div class="exr-dock-identity"><span>${uiText('02 / 入库台', '02 / Deposit Desk')}</span><h3>${awaitingDeposit ? uiText('上次入库待确认', 'Previous Deposit Pending') : !remaining ? uiText('整理完毕', 'Sorting Complete') : room ? uiText('选择入库顺序', 'Choose Deposit Order') : uiText('仓库已满', 'Warehouse Full')}</h3><p>${awaitingDeposit ? uiText('请先重试上次入库。', 'Retry the previous deposit first.') : !remaining ? uiText('核对收获后，完成整理。', 'Review your loot and finish sorting.') : uiText('可单独入库，也可按顺序批量入库。', 'Deposit cards individually or in batches.')}</p></div>
      ${capacityHTML(stashUsed, stashCap, room)}<div class="exr-batch-actions">${bulk}${!awaitingDeposit && remaining ? `<p class="exr-batch-rule">${allFit ? uiText('稀有度优先：同稀有度按背包原顺序。', 'Higher rarity first. Ties follow backpack order.') : uiText('稀有度优先，或估值从高到低；同档按背包原顺序。', 'Sort by rarity or value, highest first. Ties follow backpack order.')}</p>` : ''}</div>
      <details class="exr-storage-details"><summary>${uiText('其他收获与去向', 'Other Loot and Destinations')}</summary>
        ${wood || rations ? `<section class="exr-resource-block"><h3>${uiText('资源已入库', 'Resources Deposited')}</h3>${resourcesHTML(wood, rations)}</section>` : ''}
        ${pocketKept || pocketLost ? pocketHTML({ pocketKept, pocketLost, pocketRuleLost, keptPocket }) : ''}
        ${coins ? `<p>${uiText(`撤离时，剩余 ${esc(coins)} 币已清零。`, `The ${esc(coins)} remaining coins were cleared on extraction.`)}</p>` : ''}${shaN ? `<p>${uiText(`初始攻击 ×${esc(shaN)} 不可入库；每局自动携带 ${esc(starterSha)} 张。`, `Basic Attack ×${esc(shaN)} cannot be deposited. You start each run with ${esc(starterSha)} copies.`)}</p>` : ''}${otherN ? `<p>${uiText(`其余物资 ×${esc(otherN)} 未能带出。`, `Other supplies ×${esc(otherN)} could not be extracted.`)}</p>` : ''}
      </details></section></div>
    <footer class="exr-footer${confirming ? ' is-confirming' : ''}">${confirming ? `<section class="exr-confirm" aria-label="${uiText('确认放弃未入库卡牌', 'Confirm Forfeiting Undeposited Cards')}"><div class="exr-finish-note is-risk"><b>${uiText('未入库的卡牌将永久丢失', 'Undeposited cards will be permanently lost')}</b><span>${uiText('也包括出发时携带的卡牌。', 'This includes cards you brought into the expedition.')}</span></div><ul class="exr-confirm-list" tabindex="0" aria-label="${uiText('将永久丢失的卡牌', 'Cards to Be Permanently Lost')}">${remainingCards.map(s => `<li><span>${esc(displayCardName(s.card))}</span><b>×${esc(s.count)}</b></li>`).join('')}</ul><div class="exr-confirm-actions"><button type="button" class="exr-button exr-primary" data-act="exCancelFinish" data-cancel="default">${uiText('返回整理', 'Back to Sorting')}</button><button type="button" class="exr-button exr-danger" data-act="exConfirmFinish">${uiText(`确认放弃 ${esc(remaining)} 张并完成`, `Forfeit ${esc(remaining)} Cards and Finish`)}</button></div></section>` : `${awaitingDeposit ? `<div class="exr-finish-note"><b>${uiText('上次入库结果待确认', 'Previous Deposit Pending')}</b><span>${uiText('请先重试上次入库，再完成整理。', 'Retry the previous deposit before finishing.')}</span></div>` : `<div class="exr-finish-note${remaining ? ' is-risk' : ''}"><b>${remaining ? uiText(`${esc(remaining)} 张未入库卡牌将永久丢失`, `${esc(remaining)} undeposited cards will be permanently lost`) : uiText(`本次已入库 ${esc(saved)} 张`, `Deposited ${esc(saved)} cards`)}</b><span>${remaining ? uiText('也包括出发时携带的卡牌。', 'This includes cards you brought into the expedition.') : uiText('已保存至基地仓库', 'Saved to the Base Warehouse')}</span></div>`}
      <button type="button" class="exr-button ${remaining && !awaitingDeposit ? 'exr-danger' : 'exr-primary'}" data-act="exFinish" ${awaitingDeposit ? 'disabled aria-disabled="true"' : ''}>${awaitingDeposit ? uiText('等待上次入库确认', 'Previous Deposit Pending') : remaining ? uiText(`放弃 ${esc(remaining)} 张并完成`, `Forfeit ${esc(remaining)} Cards and Finish`) : uiText('完成整理', 'Finish Sorting')}<span aria-hidden="true">→</span></button>`}
    </footer></div>`;
}

/** @param {Partial<ExtractionRenderers & {receipt: ExtractionReceipt, stashUsed: number, stashCap: number, collectionCount: number, baseCoins: number, hp: number, maxHp: number}>} [options] */
export function extractionDoneHTML({ receipt = {}, cardHTML, rarityOf } = {}) {
  const r = receipt;
  /** @type {Partial<NonNullable<ExtractionReceipt["netTake"]>>} */ const net = r.netTake || {};
  /** @type {Partial<NonNullable<ExtractionReceipt["losses"]>>} */ const loss = r.losses || {};
  const savedCards = Array.isArray(r.savedCards) ? r.savedCards : [];
  const packs = savedCards.reduce((total, stack) => total + (cardPackCount(stack.card?.id) ? Number(stack.count) || 0 : 0), 0);
  const s = Math.max(0, Math.floor(Number(r.durationSec) || 0));
  const time = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const clear = r.outcome === 'clear';
  const floorRecord = uiText(`第 ${esc(r.layersReached ?? '-')} 层 · ${time}`, `Floor ${esc(r.layersReached ?? '-')} · ${time}`);
  const lost = (loss.lostCount || 0) + (loss.pocketLost || 0);
  return `<div class="pg exr-page exr-done sdt-feedback-theme" id="exDone" data-reveal="true">
    <header class="exr-header"><div><p class="exr-eyebrow">${uiText('03 / 交割签收', '03 / Transfer Receipt')}</p><h2 class="exr-success-title">${clear ? uiText('击败首脑并撤离', 'Boss Defeated and Extracted') : uiText('撤离成功', 'Extraction Successful')}</h2></div><span class="exr-done-meta">${floorRecord}</span></header>
    <div class="exr-done-content"><section class="exr-receipt-sheet" aria-label="${uiText('交割清单', 'Transfer Manifest')}"><header class="exr-receipt-heading"><h3>${uiText('本次交割清单', 'Transfer Manifest')}</h3><span>${uiText('收获 / 数量 / 去向', 'Loot / Quantity / Destination')}</span></header><section class="exr-totals" aria-label="${uiText('本次收获', 'Expedition Loot')}">
      <div><span>${uiText('卡牌入库', 'Cards Deposited')}</span><b>${esc(net.cardsStashed ?? 0)}<small>${uiText(' 张', ' cards')}</small></b><small class="exr-destination">${uiText('基地仓库', 'Base Warehouse')}</small></div>
      <div><span>${uiText('木材', 'Timber')}</span><b>+${esc(net.wood ?? 0)}</b><small class="exr-destination">${uiText('基地储备', 'Base Supplies')}</small></div>
      <div><span>${uiText('口粮', 'Rations')}</span><b>+${esc(net.rations ?? 0)}</b><small class="exr-destination">${uiText('基地储备', 'Base Supplies')}</small></div>
      <div><span>${uiText('人物经验', 'Character XP')}</span><b>+${esc(r.growth?.actualXp ?? r.firstExplore?.xp ?? 0)}</b><small class="exr-destination">${uiText('人物成长', 'Character Progression')}</small></div>
    </section>${growthHTML(r)}
    ${savedCards.length ? `<details class="exr-done-cards"><summary>${uiText('入库卡牌', 'Deposited Cards')}</summary><div class="exr-card-grid">${cardGrid(savedCards, { cardHTML, rarityOf, action:'exDoneInspect' })}</div></details>` : ''}
    ${(net.pocketKept || lost) ? `<details class="exr-receipt-details"><summary>${uiText(`待复原 ${esc(net.pocketKept ?? 0)} 张`, `${esc(net.pocketKept ?? 0)} cards awaiting recovery`)}${lost ? uiText(` · 丢失 ${esc(lost)} 张`, ` · ${esc(lost)} cards lost`) : ''}</summary>
      ${net.pocketKept ? `<p>${uiText('保留的消耗牌已送至基地消耗区，可用钥匙复原。', 'Kept cards from the Spent Pile were sent to the base. Use Keys to recover them.')}</p>` : ''}
      ${lost ? `<p>${uiText(`未入库 ${esc(loss.lostCount || 0)} 张 · 消耗区丢失 ${esc(loss.pocketLost || 0)} 张`, `${esc(loss.lostCount || 0)} cards left undeposited · ${esc(loss.pocketLost || 0)} cards lost from the Spent Pile`)}</p>` : ''}
      ${loss.lostNotable?.length ? `<p>${loss.lostNotable.map(c => `${esc(translateGameText(c.name))} ×${esc(c.count)}`).join(uiText('、', ', '))}</p>` : ''}
    </details>` : ''}</section><section class="exr-route-record" aria-label="${uiText('远征归档', 'Expedition Record')}">${runMementoHTML(r.memento)}<div class="exr-route-caption"><span>${uiText('远征归档', 'Expedition Record')}</span><p>${floorRecord}</p><p>${packs ? uiText(`${packs} 个卡包已入库。返回基地后，在后勤仓库开启。`, `${packs} card packs deposited. Open them at the Logistics Warehouse after returning to base.`) : uiText('收获已按清单记录，返回基地继续整备。', 'Your loot has been recorded. Return to base to prepare for the next run.')}</p></div></section></div>
    <footer class="exr-footer"><span class="exr-saved-state"><span class="exr-save-mark" aria-hidden="true">[[icon:check]]</span> ${uiText('已保存', 'Saved')}</span><button type="button" class="exr-button exr-primary" data-act="goBase" data-cancel="default">${uiText('返回基地', 'Return to Base')} <span aria-hidden="true">→</span></button></footer>
  </div>`;
}
