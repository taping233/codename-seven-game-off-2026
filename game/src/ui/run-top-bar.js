import { playerCombatStatValues } from './battle-hud-info.js';

const controllers = new WeakMap();
const configurations = new WeakMap();

// The shared visual header is retired. Keep these ports for existing callers
// while page-owned controls and HUDs read the same combat-stat projection.
export function configureRunTopBar(UI, actions) {
  configurations.set(UI, actions);
}

export function openRunMenu(UI) {
  return configurations.get(UI)?.openLeaveMenu?.();
}

export function installRunTopBar(UI) {
  let controller = controllers.get(UI);
  if (!controller) {
    controller = { battle:null };
    controllers.set(UI, controller);
  }
  return controller;
}

export function refreshRunTopBar(UI, game) {
  const controller = controllers.get(UI);
  if (controller && game.battleActive === false) controller.battle = null;
}

export function setRunTopBarBattleStats(UI, snapshot) {
  const controller = controllers.get(UI);
  if (!controller || !snapshot?.player) return;
  const values = playerCombatStatValues(snapshot.player, snapshot.pstat?.status);
  controller.battle = {
    ...snapshot.player,
    atk:values.atk,
    atkBase:snapshot.player.atk || 0,
    atkBonus:values.atkBuff,
    atkLoss:values.atkLoss,
    token:snapshot.battleToken,
  };
}

export function runTopBarPlayerView(UI, game) {
  return game.battleActive !== false && controllers.get(UI)?.battle || game;
}

export function setRunTopBarBattleOptions(UI, stage) {
  void UI;
  void stage;
}

export function syncCommittedRunTopBar(owner) {
  void owner;
}
