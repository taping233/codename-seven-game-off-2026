import { nodeHitRadius } from './camera.js';
import { mapNodeStatus } from './map-node-state.js';
import { findMapTravelPath } from '../run/map-travel-path.js';
import { getLingangMapLayout } from './lingang-map-data.js';
import { markLingangMapPerf } from './lingang-map-perf.js';
import { LINGANG_REACHABLE_BADGE, noteLingangNodeClick, showMapReachableSignal } from './lingang-map-markers.js';

/** Map selection owns reachability/hit-testing and preview commands, not listeners. */
export function createGameMapSelection({ readState, readServices, UI, MAP,
  TYPE_NAME, renderScheduler, getExpeditionPreview, setExpeditionPreview, moveTo,
  reenterCell, entrySupplyGate }) {

  // 结点命中：以屏幕像素为稳定目标尺寸，可达优先包括完整的多段路线。
  const MIN_NODE_HIT_PX = 28;
  function knownNode(game, { li, idx }) {
    return li === game.layerIdx && (idx === game.trackPos ||
      !Object.keys(game.seen || {}).length || !!game.seen[`${li},${idx}`]);
  }

  function reachableNodes() {
    const { game } = readState();
    if (entrySupplyGate(game)) return [];
    const current = game.layerData[game.layerIdx]?.logical[game.trackPos];
    const next = current?.next || [];
    // Keyboard cycling reads the current edge contents, including in-place edits.
    const byKey = new Map();
    for (const node of game.nodes) {
      const key = `${node.li},${node.idx}`;
      if (!byKey.has(key)) byKey.set(key,node);
    }
    const result = [], seen = new Set();
    for (const [li, idx] of next) {
      const key = `${li},${idx}`, node = byKey.get(key);
      if (node && li === game.layerIdx && !seen.has(key) &&
          (!getLingangMapLayout(game) || knownNode(game, node))) { result.push(node); seen.add(key); }
    }
    return result;
  }

  function isReachable(n) {
    return !!findMapTravelPath(readState().game, n)?.length;
  }

  function pickHit(wx, wy, preferReachable = false) {
    const { game, cam } = readState();
    const fogOn = game.seen && Object.keys(game.seen).length > 0;
    const lingang = !!getLingangMapLayout(game);
    const radius = lingang ? MIN_NODE_HIT_PX / cam.zoom : nodeHitRadius(cam.zoom, MIN_NODE_HIT_PX);
    const renderer = readServices().renderer;
    const candidates = [];
    for (const n of game.nodes) {
      if (n.li !== game.layerIdx) continue;
      // 迷雾外的节点不可选中：不可点击、无 tooltip（2026-09-09 老板：只见走过的和相邻的）
      if (fogOn && !game.seen[n.li + ',' + n.idx] && (!lingang || n.idx !== game.trackPos)) continue;
      const d = Math.hypot(n.x - wx, n.y - wy);
      const label = renderer?.nodeLabelBounds?.(game, n);
      const labelHit = label && wx >= label.left && wx <= label.right && wy >= label.top && wy <= label.bottom;
      const key = `${n.li},${n.idx}`;
      const badge = LINGANG_REACHABLE_BADGE;
      const badgeDistance = lingang && n.idx !== game.trackPos
        ? Math.hypot((wx - n.x) * cam.zoom - badge.x, (wy - n.y) * cam.zoom - badge.y) : Infinity;
      const steps = badgeDistance <= badge.hitRadius ? findMapTravelPath(game, n)?.length || 0 : undefined;
      const reachable = steps === undefined ? undefined : steps > 0;
      const badgeHit = showMapReachableSignal(steps || 0, !game.explored?.[key] && !game.visited?.[key]);
      if (d <= radius || labelHit || badgeHit) {
        candidates.push({ node:n, distance:badgeHit ? badgeDistance / cam.zoom : d, labelHit:!!labelHit, badgeHit, reachable });
      }
    }
    if (lingang) candidates.sort((a,b) => Number(b.labelHit) - Number(a.labelHit) ||
      Number(b.badgeHit) - Number(a.badgeHit) || a.distance - b.distance);
    else candidates.sort((a,b) => a.distance - b.distance);
    if (lingang && (candidates[0]?.labelHit || candidates[0]?.badgeHit)) return candidates[0];
    // Check nearest hits first and stop at the first usable route. Reachability
    // includes multi-step travel; do not prefer every adjacent hit over it.
    if (preferReachable) for (const hit of candidates) {
      if (hit.node.idx === game.trackPos) return hit;
      hit.reachable ??= isReachable(hit.node);
      if (hit.reachable) return hit;
    }
    return candidates[0] || null;
  }

  function clearTarget({ refresh = true } = {}) {
    const { game, canvas } = readState();
    if (game.state === 'moving') return;
    game.moveTarget = null;
    setExpeditionPreview(game, null);
    if (getLingangMapLayout(game)) {
      game.hover = null;
      canvas.style.cursor = 'grab';
    } else if (game.hover && !isReachable(game.hover)) {
      game.hover = null;
    }
    UI.hideTooltip();
    if (refresh) {
      UI.refresh(readState().game);
      renderScheduler.invalidate();
    }
  }

  /** @param {any} n @param {boolean} [reachable] */
  function showTarget(n, reachable) {
    if (!n) return;
    const { game } = readState();
    setExpeditionPreview(game, n);
    game.moveTarget = (reachable ?? isReachable(n)) ? { li: n.li, idx: n.idx } : null;
    if (getLingangMapLayout(game)) {
      markLingangMapPerf(game, 'map-input', { action:'select', node:n.idx });
      noteLingangNodeClick(game, n);
    }
    else game.hover = n;
    UI.refresh(game);
    UI.hideTooltip();
    renderScheduler.invalidate();
  }

  function chooseNextTarget(step = 1) {
    if (readState().game.state !== 'idle') return false;
    const options = reachableNodes();
    if (!options.length) { UI.log('当前节点没有可前往的相邻节点', 'warn'); return false; }
    if (options.length === 1) { showTarget(options[0]); return true; }
    const key = readState().game.moveTarget && `${readState().game.moveTarget.li},${readState().game.moveTarget.idx}`;
    const at = options.findIndex(n => `${n.li},${n.idx}` === key);
    showTarget(options[at < 0 ? (step > 0 ? 0 : options.length - 1) : (at + step + options.length) % options.length]);
    return true;
  }

  function confirmTarget(expected = null) {
    const { game } = readState();
    if (game.state !== 'idle') return false;
    // Rewards or fog may have changed since preview. Confirm the displayed
    // destination against live reachability instead of its old moveTarget flag.
    const target = getExpeditionPreview(game) || (game.moveTarget?.moving ? null : game.moveTarget);
    if (expected && (!target || target.li !== expected.li || target.idx !== expected.idx)) return false;
    const lingang = !!getLingangMapLayout(game);
    if (!target) {
      if (lingang) {
        const node = game.hover || (entrySupplyGate(game)
          ? game.nodes.find(n => n.li === game.layerIdx && n.idx === game.trackPos) : null);
        if (node && knownNode(game, node)) { showTarget(node); return true; }
      }
      return chooseNextTarget(1);
    }
    if (lingang && !knownNode(game, target)) { clearTarget(); return false; }
    const current = target.li === game.layerIdx && target.idx === game.trackPos;
    if (!current && !isReachable(target)) {
      game.moveTarget = null;
      if (lingang) { UI.refresh(game); renderScheduler.invalidate(); }
      return false;
    }
    clearTarget({ refresh:false });
    const started = current ? reenterCell() : moveTo(target.li, target.idx);
    if (lingang) renderScheduler.invalidate();
    return started;
  }

  function showInvalidNode(e, n) {
    if (getLingangMapLayout(readState().game)) { showTarget(n, false); return; }
    setExpeditionPreview(readState().game, n);
    readState().game.moveTarget = null;
    UI.refresh(readState().game);
    renderScheduler.invalidate();
    const r = readState().canvas.getBoundingClientRect();
    if (entrySupplyGate(readState().game)) {
      UI.showTooltip(e.clientX - r.left, e.clientY - r.top, '入城节点 · 须领完补给', ['点击脚下的入城节点，领取全部随行补给后再出发']);
      UI.log('[[icon:door]] 领完入城补给后才能前往其他地点', 'warn');
      return;
    }
    UI.showTooltip(e.clientX - r.left, e.clientY - r.top, `${hoverInfo(n)[0]} · 暂不可达`, ['路线可穿过已知空白、已领完补给的入口，以及内容已结束或已结算的节点']);
    UI.log('该节点没有可连续通行的已知路线', 'warn');
  }

  function updateHover(e) {
    const { game, canvas, cam } = readState();
    const r = canvas.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
      if (game.hover) renderScheduler.invalidate();
      game.hover = null;
      UI.hideTooltip();
      return;
    }
    const w = cam.screenToWorld(e.clientX - r.left, e.clientY - r.top);
    const hit = pickHit(w.x, w.y, true);
    const n = hit?.node || null;
    const legal = !!n && game.state === 'idle' && (
      n.li === game.layerIdx && n.idx === game.trackPos || (hit.reachable ?? isReachable(n)));
    const cursor = legal ? 'pointer' : n ? (game.devMode ? 'cell' : 'not-allowed') : 'grab';
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    if (n !== game.hover) {
      readServices().sound.sfx('hover');   // 悬停结点变化时轻提示一声
      renderScheduler.invalidate();
    }
    game.hover = n;
    if (getLingangMapLayout(game)) { UI.hideTooltip(); return; }
    if (!n) { UI.hideTooltip(); return; }
    UI.showTooltip(e.clientX - r.left, e.clientY - r.top, ...hoverInfo(n));
  }

  /** @returns {[string, string[]]} */
  function hoverInfo(node) {
    const lines = [];
    let title;
    if (node.li >= 0) {
      const loc = { layer: readState().game.layerData[node.li], idx: node.idx };
      title = `${loc.layer.name} · #${loc.idx}`;
      const def = node.def;
      const door = (loc.layer.doors || []).find(d => d.at === loc.idx);
      const altarE = (loc.layer.altarEntrances || []).find(a => a['at'] === loc.idx);
      const eIdx = (loc.layer.entrances || []).indexOf(loc.idx);
      if (eIdx >= 0) lines.push(`[[icon:door]] 出生入口：${loc.layer.entranceNames[eIdx]}`);
      if (door) lines.push(`[[icon:door]] 环间门${door.reverse ? '（返回）' : ''}${door.exit ? ' / 撤离出口' : ''} ⇄ ${readState().game.layerData[door.toLayer]?.name || '下一层'}`);
      if (altarE) lines.push('[[icon:crystal]] 污染核心入口');
      const content = mapNodeStatus(readState().game, node);
      if (def && def.type !== 'entrance') lines.push(`地点：${TYPE_NAME[def.type] || def.type}${def.type === 'coin' && def.n ? `（+${def.n}币）` : ''}`);
      else if (eIdx < 0 && !door && !altarE) lines.push('普通格');
      if (content.label) lines.push(`${content.label} · ${content.detail}`);
    } else {
      title = node.def.name || '中央区';
      if (node.def.type === 'boss') lines.push('经由污染核心挑战（M1 实装战斗）');
      if (node.def.type === 'altar') lines.push('BOSS 巢穴入口');
    }
    const note = readServices().notes.get(MAP.boardId, node.li, node.idx);
    if (note) lines.push(`[[icon:notes]] ${note}`);
    lines.push('点击查看地点');
    return [title, lines];
  }

  return { reachableNodes, isReachable, pickHit, clearTarget, showTarget,
    chooseNextTarget, confirmTarget, showInvalidNode, updateHover, hoverInfo };
}
