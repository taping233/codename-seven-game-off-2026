import { uiText } from './game-language.js';
import { illustratedChoiceHTML } from './illustrated-node.js';
import { roomFooterHTML } from './room-footer.js';
import '../../css/emergency-exit.css';

// Presentation for the existing third-layer event; payment stays with the run.
export function emergencyExitScene({ available = 0, coins = 0, locked = false } = {}) {
  const count = Math.max(0, Math.floor(Number(available) || 0));
  const canPay = !locked && count >= 3;
  const coinCount = Math.max(0, Math.floor(Number(coins) || 0));
  return {
    tone:'event', asset:'scene-extract-bg', icon:'[[icon:exit]]',
    title:locked ? uiText('停用的撤离点', 'Inactive Extraction Point') : uiText('紧急撤离点', 'Emergency Extraction Point'),
    sub:`<div class="emergency-exit-story">
      <p class="emergency-exit-kicker">${uiText('第三层 · 撤离信标', 'Floor 3 · Extraction Beacon')}</p>
      <p class="emergency-exit-prose">${locked
        ? uiText('信标沉寂在风雪里。只有第三层的撤离终端仍在工作。', 'The beacon lies silent in the snow. Only the terminal on Floor 3 still works.')
        : uiText('风雪吞没了来路，信标仍亮着最后一束光。向终端献祭 3 张卡牌，就能带着卡包和其他物资返回基地。卡包在基地后勤仓库开启。', 'Snow has swallowed the way back. The beacon still shines. Sacrifice 3 cards at the terminal to return to base with your card packs and supplies. Open packs at the Logistics Warehouse.')}</p>
      <div class="emergency-exit-payment" data-payment-ready="${canPay}">
        <div><span class="emergency-exit-label">${uiText('启动代价', 'Activation Cost')}</span><strong>3 <small>${uiText('张卡牌', 'cards')}</small></strong></div>
        <div class="emergency-exit-availability"><span class="emergency-exit-label">${uiText('背包可献祭', 'Eligible Backpack Cards')}</span><b>${count} <small>${uiText('张', 'cards')}</small></b>
          <span class="emergency-exit-state">${locked ? uiText('信标已停用', 'Beacon Inactive') : canPay ? uiText('可以启动', 'Ready to Activate') : uiText(`还需 ${3 - count} 张`, `Need ${3 - count} more`)}</span></div>
      </div>
      <p class="emergency-exit-scope">${uiText('安全格及容器内卡牌需先移回普通背包。', 'Move cards from safe slots or containers to your main backpack first.')}</p>
      ${coinCount ? `<p class="emergency-exit-coins">[[icon:coin]] ${uiText(`撤离时，剩余 ${coinCount} 金币将清零。`, `You will lose your remaining ${coinCount} Gold on extraction.`)}</p>` : ''}
    </div>`,
    body:`<div class="emergency-exit-options-head"><span>${uiText('选择后确认', 'Select and Confirm')}</span></div>${locked ? '' : illustratedChoiceHTML({
      action:'payExit', label:uiText('启动撤离信标', 'Activate Extraction Beacon'),
      detail:canPay ? uiText('献祭 3 张卡牌后撤离。', 'Sacrifice 3 cards to extract.') : uiText('先凑齐 3 张可献祭的卡牌。', 'First gather 3 eligible cards.'),
      art:'leave', className:'evt-opt emergency-exit-option', disabled:!canPay,
      attrs:'data-cancel="false" data-choice-art="leave"',
    })}${illustratedChoiceHTML({ action:'stayHere', label:uiText('继续深入', 'Continue Deeper'),
      detail:uiText('返回地图，按路线推荐前往通向第四层的门。', 'Return to the map and follow the recommended route to the Floor 4 gate.'), art:'explore',
      className:'evt-opt emergency-exit-option', attrs:'data-cancel="true" data-choice-art="explore"' })}`,
    foot:roomFooterHTML({ tag:'div', className:'emergency-exit-footer',
      back:`<button class="ov-btn ghost" data-act="emergencyReturn">${uiText('返回地图', 'Back to Map')}</button>`,
      actions:`<button class="ov-btn" data-act="emergencyBag">${uiText('整理背包', 'Organize Backpack')}</button>` }),
  };
}

export function emergencySacrificeHeader(selected, required) {
  return `<header class="emergency-sacrifice-head"><h3>${uiText('献祭卡牌', 'Sacrifice Cards')}</h3>
    <div class="emergency-sacrifice-count" aria-live="polite"><span>${uiText('已选', 'Selected')}</span><b data-sac-count>${selected}</b><span>/ ${required}</span></div></header>`;
}
