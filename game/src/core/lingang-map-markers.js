import { drawLingangNodeSymbol, LINGANG_NODE_FOG_FILTER } from './lingang-node-symbols.js';
import { clamp01, ease } from './motion-primitives.js';

const inks = ['#002fa7', '#947000', '#8b0000', '#641da0'];
export function lingangMapInk(layerIndex) { return inks[layerIndex] || inks[0]; }
export const LINGANG_NODE_CLICK_SPEED = 1.4 * 1.2;
export const LINGANG_REACHABLE_BADGE = Object.freeze({ x:26, y:-22, hitRadius:22 });
export const showMapReachableSignal = (steps, unexplored) => steps === 1 || steps > 1 && unexplored;

const nodeClicks = new WeakMap();
const nodeHovers = new WeakMap();
const currentRing = 'M-21 -40 C2 -49 28 -42 37 -23 C46 -6 44 14 29 30 C14 44 -12 46 -28 34 C-45 22 -47 2 -40 -17 C-35 -32 -18 -41 3 -47';
let currentRingPath;

export function noteLingangNodeClick(game, node) {
  nodeClicks.set(game, { key: `${node.li},${node.idx}`, time: game.time || 0 });
}

export function sampleLingangNodeMotion(game, now, enabled) {
  const key = game.hover ? `${game.hover.li},${game.hover.idx}` : null;
  let hover = nodeHovers.get(game);
  if (!hover || hover.key !== key) {
    hover = { key, time: now };
    nodeHovers.set(game, hover);
  }
  const click = nodeClicks.get(game);
  return {
    hoverKey: key,
    lift: enabled ? ease.cubicOut(clamp01((now - hover.time) / .18)) : 0,
    clickKey: enabled ? click?.key : null,
    press: click ? clamp01((now - click.time) * LINGANG_NODE_CLICK_SPEED / .34) : 1,
  };
}

export function drawLingangRevealRing(ctx, layerIndex, elapsed) {
  if (elapsed == null || elapsed < 0 || elapsed >= .42) return;
  const progress = elapsed / .42;
  ctx.save();
  ctx.globalAlpha *= .8 * (1 - progress) ** 2;
  ctx.strokeStyle = layerIndex >= 2 ? '#f9e9bb' : lingangMapInk(layerIndex);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 16 + 18 * (1 - (1 - progress) ** 2), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawLingangMapNode(ctx, layerIndex, type, {
  selected, hovered, reachable, current, visited = true, unexplored = !visited, completed, status, street,
  lift = 0, press = 1, ring = 1, direct = false,
}) {
  ctx.save();
  const focused = hovered || selected;
  if (current) {
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2);
    ctx.fillStyle = '#392c20'; ctx.fill();
    ctx.strokeStyle = '#211910'; ctx.lineWidth = 2; ctx.stroke();
    if (ring > 0) {
      currentRingPath ??= new Path2D(currentRing);
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (ring < 1) ctx.setLineDash([ring * 280, 280]);
      ctx.strokeStyle = '#211910'; ctx.lineWidth = 8; ctx.stroke(currentRingPath);
      ctx.strokeStyle = '#ffe297'; ctx.lineWidth = 4; ctx.stroke(currentRingPath);
      ctx.restore();
    }
  } else if (reachable) {
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2);
    ctx.strokeStyle = '#382719'; ctx.lineWidth = direct ? 8 : 5; ctx.stroke();
    ctx.strokeStyle = selected ? '#fff5c3' : '#ffd96b'; ctx.lineWidth = direct ? 4.5 : 2.5; ctx.stroke();
  } else if (selected) {
    ctx.strokeStyle = 'rgba(255, 219, 135, .88)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2); ctx.stroke();
  }
  if (press < 1) {
    ctx.save();
    ctx.globalAlpha *= .75 * (1 - press);
    ctx.strokeStyle = '#f3dfad';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, 23 + 15 * ease.cubicOut(press), 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  ctx.translate(0, -3 * lift);
  const clickScale = press < .24 ? .91 + .09 * press / .24 : 1 + .12 * Math.sin(Math.PI * (press - .24) / .76);
  const scale = (current ? 1.18 : .94) * clickScale * (1 + .08 * lift);
  ctx.scale(scale, scale);
  const stampAlpha = ctx.globalAlpha;
  const faded = !current && !visited;
  const fogged = faded && !focused;
  const actionable = reachable && !faded;
  // Reachable rings sit outside the fogged emblem so unknown destinations stay concealed.
  ctx.globalAlpha *= current || actionable ? 1 : selected ? .96 : hovered ? .72 : visited ? .48 : .42;
  if (faded && focused) ctx.filter = 'grayscale(.85)';
  drawLingangNodeSymbol(ctx, type, layerIndex, current || selected || actionable || hovered, fogged);
  ctx.globalAlpha = stampAlpha * (current ? 1 : focused || actionable ? .88 : visited ? .66 : .46);
  if (fogged) ctx.filter = LINGANG_NODE_FOG_FILTER;
  if (reachable && !current && !direct && focused && !unexplored) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(19, -24); ctx.lineTo(26, -18); ctx.lineTo(19, -12);
    ctx.strokeStyle = '#fff8e8'; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = '#1766cd'; ctx.lineWidth = 3; ctx.stroke();
  }
  if (status.id === 'pending') {
    ctx.fillStyle = '#f5bf4a'; ctx.strokeStyle = '#483518'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(19, 15, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (completed || ['completed','shop-closed'].includes(status.id)) {
    ctx.beginPath(); ctx.moveTo(14, 16); ctx.lineTo(18, 20); ctx.lineTo(25, 12);
    ctx.strokeStyle = '#fff8e8'; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = '#44685b'; ctx.lineWidth = 2.5; ctx.stroke();
  }
  if (type === 'emergencyExit' || street) {
    ctx.beginPath();
    if (type === 'emergencyExit') {
      ctx.moveTo(-13, -25); ctx.lineTo(0, -33); ctx.lineTo(13, -25);
    } else {
      ctx.moveTo(-12, 25); ctx.lineTo(12, 25); ctx.moveTo(0, 25); ctx.lineTo(0, 31);
    }
    ctx.strokeStyle = '#fff8df'; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = type === 'emergencyExit' ? '#006b58' : '#594c40'; ctx.lineWidth = 2.5; ctx.stroke();
  }
  ctx.restore();
}

export function drawLingangReachableSignal(ctx, pulse, direct = false) {
  const radius = direct ? 18 : 13;
  const diamond = radius => {
    ctx.beginPath(); ctx.moveTo(0, -radius); ctx.lineTo(radius, 0);
    ctx.lineTo(0, radius); ctx.lineTo(-radius, 0); ctx.closePath();
  };
  ctx.translate(LINGANG_REACHABLE_BADGE.x, LINGANG_REACHABLE_BADGE.y);
  if (pulse !== null) {
    ctx.save();
    ctx.globalAlpha *= .44 + .46 * pulse;
    diamond(radius + 4 + 5 * pulse);
    ctx.strokeStyle = '#23160e'; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = '#ffdf86'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.restore();
    ctx.scale(1 + .18 * pulse, 1 + .18 * pulse);
  }
  diamond(radius);
  ctx.fillStyle = direct ? '#ffdc68' : '#fff0a6'; ctx.strokeStyle = '#30231b'; ctx.lineWidth = direct ? 3.5 : 2.5;
  ctx.fill(); ctx.stroke();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-radius * .19, -radius * .39); ctx.lineTo(radius * .25, 0); ctx.lineTo(-radius * .19, radius * .39);
  ctx.stroke();
}

export function drawLingangMapTraveller(ctx, game) {
  if (!game.pos) return;
  const size = 9 / game.cam.zoom;
  ctx.save();
  ctx.translate(game.pos.x, game.pos.y - size * 2.2);
  ctx.fillStyle = '#d9a731';
  ctx.strokeStyle = '#fff9df';
  ctx.lineWidth = 1.4 / game.cam.zoom;
  ctx.beginPath();
  ctx.moveTo(0, -size); ctx.lineTo(size, 0); ctx.lineTo(0, size); ctx.lineTo(-size, 0); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
}
