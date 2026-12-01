/* game.session.modes.js —— 玩法模式规则（自 game.session.js 拆出，2026-09-25）。
 * 基地「出发」页选择的模式定义与数值缩放：敌人/金币/经验倍率、开局币、回燃修正。
 * 依赖内核（game/MAP），被背包经济、开局流程与读档归一化消费。 */
const SDT = window.SDT;
import { game, MAP } from './game.session.kernel.js';
import { ENEMY_MODE_MULTIPLIERS, scaleEnemyForMode } from '../core/enemy-mode-scaling.js';

const BASE_FIRE_HEAL = MAP.rules.fireHeal;
export const MODES = {
  standard: { id: 'standard', icon: '[[icon:map]]', name: '标准搜打撤',
    desc: '完整四层节点图：探索、搜刮与战斗，第四层经祭坛决战首脑后终局撤离。',
    enemyMul: ENEMY_MODE_MULTIPLIERS.standard, coinMul: 1, xpMul: 1, startCoins: 0, healMul: 1, ckpt: '规则无修正' },
  elite: { id: 'elite', icon: '[[icon:fire]]', name: '精英突袭',
    desc: '敌人与首脑属性 ×1.35，人物经验 +50%，高稀有度卡牌掉落率 +20%。',
    enemyMul: ENEMY_MODE_MULTIPLIERS.elite, coinMul: 1, xpMul: 1.5, startCoins: 0, healMul: 1, ckpt: '敌人 ×1.35 · 经验 +50% · 高稀有掉落 +20%' },
};
export const modeCfg = () => MODES[game.mode] || MODES.standard;
// 按当前模式缩放敌人属性（战斗格 / 事件战 / BOSS 通用）
export const scaledEnemy = (e) => scaleEnemyForMode(e, game.mode);
export const applyModeRules = () => {
  const m = modeCfg();
  MAP.rules.fireHeal = BASE_FIRE_HEAL * (m.healMul || 1);
  SDT.Meta.setXpMul(m.xpMul || 1);
};
