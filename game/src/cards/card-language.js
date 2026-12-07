import translations from '../../data/locale/en/cards.json';
import { displayCardDescription } from './card-description-text.js';
import { gameLanguage, translateGameText } from '../ui/game-language.js';

/** @type {Record<string, {name: string, source: string, description: string, variants?: Record<string, string>}>} */
const englishCards = translations;

export function displayCardName(card) {
  const name = card?.name || '未命名卡牌';
  if (gameLanguage() !== 'en') return name;
  const id = String(card?.id);
  return Object.hasOwn(englishCards, id) ? englishCards[id].name : translateGameText(name);
}

/** Keep the Chinese description for rule interpretation and translate at render time. */
export function localizedCardDescription(value, id, card, battleValues, context) {
  const resolved = displayCardDescription(value, id, card, battleValues, context);
  if (gameLanguage() !== 'en') return resolved;
  const entry = Object.hasOwn(englishCards, String(id)) ? englishCards[String(id)] : undefined;
  const english = value === entry?.source ? entry?.description
    : entry?.variants && Object.hasOwn(entry.variants, value) ? entry.variants[value] : undefined;
  if (english && resolved === displayCardDescription(value, id, card, null, null)) {
    return english;
  }
  if (english) {
    const growingSpell = resolved.match(/^造成 (\d+) 点法术伤害。回合开始时，本牌伤害增加 (\d+) 点。$/);
    if (growingSpell) return `Deal ${growingSpell[1]} spell damage. This card gains ${growingSpell[2]} damage at the start of each turn.`;
    const phase = resolved.match(/^本回合：(.*?)相位，(回能已触发|首次打出.*?招式后回复 (\d+) 点能量)；下回合：(.*?)相位。/);
    if (phase) {
      const type = translateGameText(phase[1]);
      const refund = phase[3] ? `Gain ${phase[3]} Energy after playing your first ${type}.` : 'Energy already refunded.';
      return `Current phase: ${type}. ${refund} Next phase: ${translateGameText(phase[4])}.\n${english}`;
    }
    const amounts = [...resolved.matchAll(/(\d+(?:[-~～–—]\d+)?)\s*(?:点(攻击|法术)伤害|(′)(?!′))/g)];
    const attackFormula = /\(Attack [+−] \d+\)(?= attack damage)/g;
    if (amounts.length && amounts.length === english.match(attackFormula)?.length
        && amounts.every(([, , kind]) => kind === '攻击')) {
      let index = 0;
      return english.replace(attackFormula, () => amounts[index++][1]);
    }
    const damage = amounts.map(([, amount, kind]) => `${amount.replace(/[~～]/g, '–')} ${kind === '攻击' ? 'attack' : 'spell'} damage`);
    if (damage.length) return `${english}\nCurrent damage: ${damage.join(', ')}.`;
  }
  /** @type {[RegExp, string][]} */
  const patterns = [
    [/^造成\s*(\d+(?:\s*[-~～–—]\s*\d+)?)\s*点法术伤害[。.]?$/, 'Deal $1 spell damage.'],
    [/^造成\s*(\d+)\s*点固定伤害[。.]?$/, 'Deal $1 fixed damage.'],
    [/^造成\s*(\d+)\s*点攻击伤害[。.]?$/, 'Deal $1 attack damage.'],
    [/^造成等同于你的攻击力的攻击伤害[。.]?$/, 'Deal attack damage equal to your Attack.'],
    [/^造成\s*(\d+)\s*点伤害[。.]?$/, 'Deal $1 damage.'],
    [/^回复\s*(\d+)\s*点生命[。.]?$/, 'Restore $1 HP.'],
    [/^抽\s*(\d+)\s*张牌[。.]?$/, 'Draw $1 cards.'],
  ];
  for (const [pattern, copy] of patterns) {
    if (pattern.test(resolved)) return resolved.replace(pattern, copy);
  }
  return translateGameText(resolved);
}
