import { uiText } from './game-language.js';
import { escAttr } from '../core/shared.js';
import { attackValue, playerAttackLoss } from '../core/player-attack-values.js';
import '../../css/battle-hud-clarity.css';

export function playerCombatStatValues(player, status = {}) {
  const atkBuff = status.atkUp || 0, spellBuff = status.spellUp || 0;
  const atk = attackValue({ atk: player.atk, status });
  const atkLoss = playerAttackLoss(status);
  const spell = (player.spellPower || 0) + spellBuff;
  return { atk, spell, atkBuff, spellBuff, atkLoss };
}

export function playerCombatStatsHTML(player, pdef, status) {
  const { atk, spell, atkBuff, spellBuff, atkLoss } = playerCombatStatValues(player, status);
  const stat = (label, icon, value, detail) => `<span class="sts-stat" tabindex="0" data-ui-tip data-ui-tip-title="${label}" data-ui-tip-text="${escAttr(detail)}">[[icon:${icon}]] ${label} ${value}</span>`;
  const attackDetail = uiText(`基础攻击 ${player.atk || 0}${atkBuff ? `，攻击强化 +${atkBuff}` : ''}${atkLoss ? `，攻击降低 -${atkLoss}` : ''}`,
    `Base attack ${player.atk || 0}${atkBuff ? `, attack +${atkBuff}` : ''}${atkLoss ? `, attack −${atkLoss}` : ''}`);
  const spellDetail = uiText(`基础法伤 ${player.spellPower || 0}${spellBuff ? `，法术强化 +${spellBuff}` : ''}`,
    `Base spell power ${player.spellPower || 0}${spellBuff ? `, spell power +${spellBuff}` : ''}`);
  return stat(uiText('攻', 'ATK'), 'swords', atk, attackDetail)
    + (spell > 0 ? stat(uiText('法伤', 'Spell Power'), 'spell-power', spell, spellDetail) : '')
    + (pdef.shield ? `<span class="sts-stat">[[icon:shield]] ${uiText('盾', 'Shield')} ${pdef.shield}</span>` : '')
    + (pdef.guard ? `<span class="sts-stat">${uiText('格挡中', 'Blocking')}</span>` : '');
}

export function turnForecastHTML(forecast) {
  const hpRemaining = uiText(`余 <b>${forecast.hpAfter}</b> 生命`, `<b>${forecast.hpAfter}</b> HP remaining`);
  return `<p class="bt-turn-forecast${forecast.lethal ? ' lethal' : ''}" aria-live="polite"><span class="bt-forecast-damage">${uiText('估算承伤', 'Estimated Damage')} <b>${forecast.damage}</b></span><span class="bt-forecast-hp">${hpRemaining}</span>${forecast.lethal ? `<span class="bt-forecast-warning">${uiText('可能致死', 'May Be Fatal')}</span>` : ''}</p>`;
}
