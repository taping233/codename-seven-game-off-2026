import { getQualityPreset } from './performance-settings.js';
import { drawMapBrushRoad, mapBrushRoadBounds, mapBrushBoundsInView } from './map-brush-art.js';
import { drawMapRouteTerrain } from './map-route-terrain.js';
import { drawMapFrontierDepth } from './map-frontier-depth.js';

import { font, hash2 } from './renderer.primitives.js';
import { mapRevealElapsed, revealProgress } from './map-reveals.js';
import { clamp01, ease } from './motion-primitives.js';
import { renderScheduler } from './render-scheduler.js';
import { isTurbo } from './turbo.js';
import { mapNodeInfo } from './node-info.js';
import { isConsumedMapNode, mapNodeStatus } from './map-node-state.js';
import { createMapCityAtmosphere } from './map-city-atmosphere.js';
import { mapLayerAtmosphere, drawMapLayerHaze } from './map-layer-atmosphere.js';
import { drawMapNodeBadge, drawMapTraveller, mapViewportScale, prepareMapNodeArt } from './map-node-art.js';
import { noteGlowPulse, glowPulse } from './map-node-glow.js';
import { entrySupplyGate } from '../run/node-reward-state.js';
import { mapImageReady } from './map-image-ready.js';
import { createLingangMapArt } from './lingang-map-art.js';
import { getLingangMapLayout } from './lingang-map-data.js';
import { createLingangAnnotationLayout, showLingangNodeClusters } from './lingang-map-annotations.js';
import { markLingangMapPerf } from './lingang-map-perf.js';
import { createMapRouteLookup } from '../run/map-travel-path.js';
import { isLingangMapFrameHeld } from './lingang-frame-hold.js';
import { drawLingangMapNode, drawLingangMapTraveller, drawLingangReachableSignal, drawLingangRevealRing, showMapReachableSignal,
  sampleLingangNodeMotion } from './lingang-map-markers.js';
import { lingangRoutePresentation, lingangTravelCurve, lingangRouteMaskLayers } from './lingang-map-route-motion.js';
import { lingangEntryAt, lingangEntryDistance } from './lingang-map-entrance.js';
import { createLingangRoadBrush, drawLingangRoadSurface, drawLingangRoadRoute,
  lingangRoadPalette } from './lingang-road-art.js';
import { createTravelMotion } from '../run/map-travel-motion.js';
import { getExpeditionPreview, findMapTravelPath, getMapTravelPresentation, mapTravelCurve, mapTravelPoint } from '../run/expedition.view.js';
import { translateGameText, uiText } from '../ui/game-language.js';
const SDT = window.SDT;

  const NODE_R = 22;         // 普通战术结点半径（世界像素）
  const BOSS_R = 24;         // BOSS 结点半径
  const ALTAR_R = 24;        // 祭坛结点半径
  const LINK_GAP = 24;       // 连线两端距结点边缘的留白
  const GROUND_ROAD_MARGIN = 72;


  let rendererDisposed = false;
  const lingangMap = createLingangMapArt(() => renderScheduler.invalidate(), () => renderScheduler.invalidateEnvironment());
  const mapAtmosphere = new Image();
  mapAtmosphere.decoding='async';
  mapAtmosphere.onload=()=>{if(rendererDisposed)return;backdropCanvas=null;SDT.RenderScheduler?.invalidate();};
  mapAtmosphere.src=new URL('../../assets/scenes/map-nodes/map-atmosphere-is7-1012.webp',import.meta.url).href;
  /** @overload @param {number} [layer] @returns {{img:HTMLImageElement}} */
  /** @returns {{img:HTMLImageElement}} */
  function backdropFor(){return {img:mapAtmosphere};}
  let backdropCanvas = null;               // 壁纸合成层（尺寸/层或就绪状态变化时重建）
  const drawMapCityAtmosphere = createMapCityAtmosphere(() => {
    if (rendererDisposed) return;
    backdropCanvas = null;
    renderScheduler.invalidate();
  });
  const backdropKey = { w: 0, h: 0, dpr: 0, ready: false, li: -1 };
  // 换层溶解状态：snap=旧层烘焙画布引用（重建不销毁旧对象，直接留用），t0=起播时刻
  const backdropFade = { snap: null, t0: 0 };
  const BACKDROP_FADE_MS = 480;
  let backdropFadeDriving = false, backdropFadeFrame = 0;
  function driveBackdropFade() {
    if (rendererDisposed || backdropFadeDriving || typeof requestAnimationFrame !== 'function') return;
    backdropFadeDriving = true;
    const tick = (now) => {
      backdropFadeFrame = 0;
      if (rendererDisposed) return;
      if (backdropFade.snap && now - backdropFade.t0 < BACKDROP_FADE_MS + 60) {
        renderScheduler.invalidateAnimation();
        backdropFadeFrame = requestAnimationFrame(tick);
      } else {
        backdropFadeDriving = false;
        renderScheduler.invalidate();
      }
    };
    backdropFadeFrame = requestAnimationFrame(tick);
  }
  // 拖拽窗口防抖（迭代评审 09-20 D-P2）：拖拽时视口尺寸逐帧变化，原逻辑每帧全屏重烘焙
  // 底图（5 渐变+3 填充，10ms 级长帧连发）。尺寸连续变化期间直接复用旧底，由绘制端
  // drawImage 按目标尺寸拉伸铺满；停止 ~150ms 后置空强制重烘焙一次。
  // 壁纸 onload 置空 backdropCanvas 的强制重建路径不受影响
  let backdropResizeTimer = null, backdropResizeKey = null;
  function clearBackdropResize() {
    clearTimeout(backdropResizeTimer);
    backdropResizeTimer = null;
    backdropResizeKey = null;
  }
  function ensureBackdrop(cam, li) {
    const { img } = backdropFor(li);
    const ready = img.complete && img.naturalWidth > 0;
    const dpr = Math.min(window.devicePixelRatio || 1, getQualityPreset().backdropScale);
    const sizeChanged = backdropCanvas && (backdropKey.w !== cam.viewW || backdropKey.h !== cam.viewH);
    if (sizeChanged && backdropKey.li === li && backdropKey.ready === ready && backdropKey.dpr === dpr) {
      const resizeKey = `${cam.viewW}x${cam.viewH}`;
      // Only new target dimensions restart debounce; ongoing draws must not postpone it.
      if (backdropResizeKey !== resizeKey) {
        clearBackdropResize();
        backdropResizeKey = resizeKey;
        backdropResizeTimer = setTimeout(() => {
          clearBackdropResize(); backdropCanvas = null; SDT.RenderScheduler?.invalidate();
        }, 150);
      }
      return backdropCanvas;
    }
    clearBackdropResize();
    if (backdropCanvas && backdropKey.w === cam.viewW && backdropKey.h === cam.viewH &&
        backdropKey.ready === ready && backdropKey.li === li && backdropKey.dpr === dpr) return backdropCanvas;
    // 换层交叉溶解（2026-09-27 二轮动效）：层变化重建前把旧壁纸快照留下，draw 里叠画淡出——
    // 原为逐层硬切（全游戏最大的场景切换零过渡）。减动效直接切。
    if (backdropCanvas && backdropKey.ready && backdropKey.li !== li &&
        !(typeof document !== 'undefined' && document.body?.classList.contains('reduce-motion'))) {
      backdropFade.snap = backdropCanvas;
      backdropFade.t0 = performance.now();
      driveBackdropFade();
    }
    backdropKey.w = cam.viewW; backdropKey.h = cam.viewH; backdropKey.ready = ready; backdropKey.li = li; backdropKey.dpr = dpr;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(cam.viewW * dpr));
    c.height = Math.max(1, Math.round(cam.viewH * dpr));
    // alpha:false：不透明烘焙层走更省显存带宽的合成路径，也规避透明纹理混合异常
    const b = c.getContext('2d', { alpha: false });
    b.scale(c.width / cam.viewW, c.height / cam.viewH);
    // Structural backdrop and independent winter light layers; retain cache/transition lifecycle.
    b.fillStyle = '#06080a';
    b.fillRect(0, 0, cam.viewW, cam.viewH);
    if(ready){
      const scale=Math.max(cam.viewW/img.naturalWidth,cam.viewH/img.naturalHeight);
      const dw=img.naturalWidth*scale,dh=img.naturalHeight*scale;
      b.filter=mapLayerAtmosphere(li).filter;
      b.drawImage(img,(cam.viewW-dw)/2,(cam.viewH-dh)/2,dw,dh);b.filter='none';
    }
    drawMapCityAtmosphere(b, cam.viewW, cam.viewH, li);
    drawMapLayerHaze(b, cam.viewW, cam.viewH, li);
    // Quiet winter scenery supports the routes; no separate beams or node-coloured particles.
    b.globalAlpha=1;
    backdropCanvas = c;
    return c;
  }

  // 暗角渐变按视口尺寸缓存（原每帧 createRadialGradient，对象只随尺寸变化）
  let vignetteKey = '';
  let vignetteGrad = null;
  const travelHighlights = new WeakMap();
  const renderedLabelBounds = new Map();
  const routesForDraw = createMapRouteLookup();
  const annotationLayout = createLingangAnnotationLayout();
  const previewHighlights = new WeakMap();
  const entranceRoadClocks = new WeakMap();
  let groundRoadFrame = null;
  let labelBoundsGame = null, labelBoundsNodes = null, labelBoundsLayer = null;

  // The input layer combines these real painted text bounds with its icon hit radius.
  // Only bounds from the current revealed layer are exposed, never fog silhouettes.
  function nodeLabelBounds(game,node) {
    if(labelBoundsGame!==game||labelBoundsNodes!==game.nodes||labelBoundsLayer!==game.layerIdx||node.li!==game.layerIdx)return null;
    const key=`${node.li},${node.idx}`;
    if(Object.keys(game.seen||{}).length&&game.seen[key]!==1)return null;
    return renderedLabelBounds.get(key)||null;
  }


  const isCurrentNode = (game, n) => n.li === game.layerIdx && n.idx === game.trackPos;
  const nodeRadius = (n) => n.li === -1 ? (n.def.type === 'altar' ? ALTAR_R : BOSS_R) : NODE_R;



  let geo = null;
  // 辉光呼吸窗口触发器：当前/可达集合变化时重开窗口（见 map-node-glow.js 的零绘制口径）
  let lastGlowSig = '';
  const mapKey = n => n.li + ',' + n.idx;
  const mapEdgeKey = (a, b) => [mapKey(a), mapKey(b)].sort().join('|');

  // Moving between already revealed nodes changes highlights, not the road or fog geometry.
  function updateLegalKeys(game, geometry, entryGate) {
    if (geometry.trackPos !== game.trackPos || geometry.entryGate !== entryGate) {
      const current = game.layerData[game.layerIdx]?.logical[game.trackPos];
      // 闸门激活时，可达描边和辉光与移动判定同步关闭。
      geometry.legalKeys = new Set(entryGate ? [] : (current?.next || []).map(([li, idx]) => li + ',' + idx));
      geometry.trackPos = game.trackPos;
      geometry.entryGate = entryGate;
    }
    return geometry;
  }

  function nodeGeo(game) {
    const geometryVersion = game.geometryVersion ?? game.layoutVersion ?? game.map?.geometryVersion ?? 0;
    const entryGate = entrySupplyGate(game);
    const seenMap = game.seen;
    const seenCount = seenMap ? Object.keys(seenMap).length : 0;
    if (geo && geo.src === game.nodes && geo.layerIdx === game.layerIdx &&
        geo.nodePos === game.nodePos && geo.layerData === game.layerData &&
        geo.geometryVersion === geometryVersion && geo.seenMap === seenMap && geo.seenCount === seenCount) {
      return updateLegalKeys(game, geo, entryGate);
    }

    // 旧档的空迷雾记录保持全可见。未揭示的节点及边不进入道路或迷雾投影。
    const seenOnLayer = (li, idx) => !seenCount || (li === game.layerIdx && seenMap[li + ',' + idx] === 1);
    const nodes = [], layerNodes = [], byKey = new Map();
    for (const n of game.nodes) {
      const inLayer = n.li === game.layerIdx && seenOnLayer(n.li, n.idx);
      if (n.li !== -1 && !inLayer) continue;
      const node = { ...n, r: nodeRadius(n) };
      nodes.push(node);
      byKey.set(mapKey(node), node);
      if (inLayer) layerNodes.push(node);
    }
    const roads = new Map();
    for (const from of layerNodes) {
      const fromKey = mapKey(from);
      for (const [li, idx] of game.layerData[from.li]?.logical[from.idx]?.next || []) {
        if (li !== game.layerIdx) continue;
        const toKey = li + ',' + idx, to = byKey.get(toKey);
        if (!to) continue;
        const edgeKey = mapEdgeKey(from, to);
        if (roads.has(edgeKey)) continue;
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        if (length < 1) continue;
        const curve = mapTravelCurve(from, to);
        roads.set(edgeKey, { from, to, fromKey, toKey, edgeKey, curve, length, bounds: mapBrushRoadBounds(curve), paint: null });
      }
    }

    const altarNode = nodes.find(n => n.li === -1 && n.def.type === 'altar');
    const altarLinks = [];
    const altarLi = game.layerData.findIndex(layer => (layer.altarEntrances || []).length);
    if (altarNode && altarLi >= 0) {
      for (const entrance of game.layerData[altarLi].altarEntrances) {
        if (!seenOnLayer(altarLi, entrance.at)) continue;
        altarLinks.push(altarGuide(game.nodePos[altarLi][entrance.at], altarNode, 700 + entrance.at * 11));
      }
    }
    geo = { src: game.nodes, layerIdx: game.layerIdx, nodePos: game.nodePos, layerData: game.layerData,
      geometryVersion, seenMap, seenCount, nodes, layerNodes, byKey, roads, altarLinks };
    return updateLegalKeys(game, geo, entryGate);
  }

  function altarGuide(from, to, seed) {
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const t = LINK_GAP / len;
    const a = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    const b = { x: to.x + (from.x - to.x) * t, y: to.y + (from.y - to.y) * t };
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
    const off = (hash2(seed, 7) - 0.5) * 2 * Math.min(18, length * 0.08);
    const path = new Path2D();
    path.moveTo(a.x, a.y);
    path.quadraticCurveTo((a.x + b.x) / 2 - dy / length * off, (a.y + b.y) / 2 + dx / length * off, b.x, b.y);
    const ang = Math.atan2(to.y - from.y, to.x - from.x);
    const arrow = new Path2D();
    arrow.moveTo(to.x, to.y);
    arrow.lineTo(to.x - 7 * Math.cos(ang - 0.5), to.y - 7 * Math.sin(ang - 0.5));
    arrow.lineTo(to.x - 7 * Math.cos(ang + 0.5), to.y - 7 * Math.sin(ang + 0.5));
    arrow.closePath();
    return { path, arrow };
  }

  function mapHighlight(game, travel, preview, routeTo) {
    const path = travel?.path;
    if (path?.length) {
      let highlight = travelHighlights.get(path);
      if (!highlight) {
        highlight = highlightPath(path);
        travelHighlights.set(path, highlight);
      }
      return highlight;
    }
    const route = preview && routeTo(preview);
    if (!route?.length) return null;
    let highlight = previewHighlights.get(route);
    if (!highlight) {
      highlight = highlightPath([{ li: game.layerIdx, idx: game.trackPos }, ...route]);
      previewHighlights.set(route, highlight);
    }
    return highlight;
  }

  function highlightPath(path) {
    const keys = new Set(path.map(mapKey)), edges = new Map(), segments = [];
    for (let i = 1; i < path.length; i++) {
      const from = path[i - 1], to = path[i], edgeKey = mapEdgeKey(from, to), fromKey = mapKey(from);
      edges.set(edgeKey, fromKey);
      segments.push({ edgeKey, fromKey, li: from.li === to.li ? from.li : null });
    }
    return { keys, edges, segments };
  }

  const compactInsets = [{ x: 24, top: 24, bottom: 24 }, { x: 24, top: 24, bottom: 52 }];
  const regularInsets = [{ x: 56, top: 56, bottom: 78 }, { x: 60, top: 56, bottom: 78 }];
  const statusInsets = [{ x: 56, top: 56, bottom: 100 }, { x: 60, top: 56, bottom: 100 }];

  function projectNode(game, node, preview) {
    const supply = game.entrySupply;
    const status = mapNodeStatus(game, node);
    const entryPending = supply?.layerIdx === node.li && supply.trackPos === node.idx
      && (supply.taken?.length || 0) < (supply.cardIds?.length || 0);
    const marked = isCurrentNode(game, node) || (preview?.li === node.li && preview?.idx === node.idx);
    const canUseCompact = !entryPending && !status.label;
    const blank = node.def?.type === 'blank';
    const completed = canUseCompact && !blank ? isConsumedMapNode(game, node) : undefined;
    const insets = canUseCompact && (blank || completed) ? compactInsets : status.label ? statusInsets : regularInsets;
    return { status, completed, entryPending, inset: insets[Number(marked)] };
  }
  // Lingang markers keep their screen size in both local view and overview.
  function drawIcons(ctx,game,g,projection,highlight,preview,routeTo,entrance,returnRing,present){
    const z=game.cam.zoom,unit=mapViewportScale(game.cam.viewW);
    const lingang = getLingangMapLayout(game);
    // Text metrics belong to this draw only, including its current font state.
    const textWidths=new Map();
    renderedLabelBounds.clear();labelBoundsGame=game;labelBoundsNodes=game.nodes;labelBoundsLayer=game.layerIdx;
    const reduced=SDT.Motion?.reduceMotion?.()||false;
    const revealRing = lingang && !reduced && !isTurbo();
    const markerMotion = lingang ? sampleLingangNodeMotion(game, game.time || 0, !!revealRing) : null;
    const routePulse = revealRing ? .5 - .5 * Math.cos((game.time || 0) * Math.PI * 2 / 1.8) : null;
    const reachSignals = [];
    const annotations = [];
    const travelLabel = uiText('可前往', 'Travel');
    const glowSig=`${game.layerIdx},${game.trackPos}:${[...g.legalKeys].join(';')}`;
    // 呼吸窗口只在活跃对局的站立态武装：被动重绘（resize 重烘焙/测试极简 mock）不触发，
    // 也不占用渲染调度器的定时器口径（renderer-resource-lifecycle 断言空闲零计时器）。
    if(glowSig!==lastGlowSig&&(game.runActive&&game.state==='idle')){lastGlowSig=glowSig;noteGlowPulse(game.time||0);}
    for(const n of g.nodes){
      const screen=game.cam.worldToScreen(n.x,n.y);
      // Cull only after the emblem, selection ring and glow are fully outside the canvas.
      if (lingang && (screen.x < -55 || screen.x > game.cam.viewW + 55 ||
          screen.y < -55 || screen.y > game.cam.viewH + 55)) continue;
      const key=mapKey(n),current=isCurrentNode(game,n);
      const steps=lingang ? routeTo(n)?.length || 0 : 0;
      const legal=lingang ? steps > 0 : g.legalKeys.has(key);
      const selected=preview?.li===n.li&&preview?.idx===n.idx;
      const routed=highlight?.keys.has(key),primary=current||selected||legal||routed;
      if(!lingang&&!primary&&(screen.y<58*unit||screen.y>game.cam.viewH-105*unit))continue;
      const door=game.doorKeys?.has(key)||game.layerData[n.li]?.doors?.some(d=>d.at===n.idx);
      const { status, completed, entryPending } = projection?.get(key) || projectNode(game, n, preview);
      const type=entryPending?'event':door?'door':n.def.type;
      const rv=reduced?1:revealProgress(key,game.time||0);
      const detailScale=primary?Math.min(1,Math.max(.65,z)):Math.min(1,Math.max(.25,z*.65));
      const scale=lingang ? 1/z : unit*detailScale*(rv<1?.75+.25*rv:1)/z;
      const distance = current ? 0 : lingangEntryDistance(entrance?.focus, n.x, n.y);
      const nodeEntry = lingangEntryAt(entrance, 'nodes', distance);
      const nodeStamp = nodeEntry;
      if (nodeStamp === 0) continue;
      const stampOffset = current ? 0 : (1 - nodeStamp) * 8 * scale;
      ctx.save();ctx.translate(n.x - stampOffset, n.y - stampOffset);
      const stampScale = scale * (.78 + .22 * nodeStamp + .08 * Math.sin(Math.PI * nodeStamp));
      ctx.scale(stampScale,stampScale);
      ctx.globalAlpha=nodeStamp*(rv<1?Math.min(1,rv*1.4):1);
      if (revealRing) drawLingangRevealRing(ctx, game.layerIdx, mapRevealElapsed(key, game.time || 0));
      if (lingang && markerMotion) {
        const hovered = markerMotion.hoverKey === key;
        const unexplored = !(game.explored?.[key] || game.visited?.[key]);
        const direct = steps === 1;
        if (showMapReachableSignal(steps, unexplored)) {
          reachSignals.push({ x: n.x - stampOffset, y: n.y - stampOffset, scale: stampScale, opacity: ctx.globalAlpha, direct });
        }
        drawLingangMapNode(ctx, game.layerIdx, type, {
          selected, current, reachable:legal, direct, status, completed:completed ?? isConsumedMapNode(game,n),
          visited: !!game.visited?.[key], hovered, lift: hovered ? markerMotion.lift : 0,
          unexplored,
          press: markerMotion.clickKey === key ? markerMotion.press : 1,
          ring: Math.min(returnRing, clamp01((nodeEntry - .12) / .88)),
          street:game.layerIdx===2 && lingang.regionIds[n.li]?.[n.idx] == null,
        });
        if (present && (current || selected || direct || type !== 'blank')) {
          const name = translateGameText(entryPending ? '入城补给' : mapNodeInfo(game,n,status)[0]);
          annotations.push({ li:n.li, idx:n.idx, key, x:screen.x, y:screen.y, direct,
            name: direct ? unexplored && !selected ? travelLabel : `${travelLabel} · ${name}` : name,
            priority:current ? 5 : selected ? 4 : direct ? 3 : door ? 2 : legal ? 1 : 0,
            opacity:ctx.globalAlpha * ease.smooth(clamp01((nodeEntry - .26) / .74)) });
        }
        ctx.restore();
        continue;
      }
      const name=translateGameText(entryPending?'入城补给':mapNodeInfo(game,n,status)[0]);
      const state=current?'current':selected?'selected':routed?'route':legal?'legal':game.visited?.[key]?'visited':'known';
      const labelBounds=drawMapNodeBadge(ctx,type,name,state,{
        completed:completed ?? isConsumedMapNode(game,n),reachable:legal,
        status,statusScale:1/detailScale,textWidths,
        note:game.noteMap?.has(`${game.map?.boardId}|${key}`),
        showLabel:current||selected||(type!=='blank'&&!routed&&(legal?z>=.65:z>=.85)),
        time:game.time||0,pulse:glowPulse(game.time||0),
      });
      ctx.restore();
      if(labelBounds)renderedLabelBounds.set(key,{left:n.x+labelBounds.left*scale,right:n.x+labelBounds.right*scale,
        top:n.y+labelBounds.top*scale,bottom:n.y+labelBounds.bottom*scale});
    }
    for (const signal of reachSignals) {
      ctx.save();
      ctx.translate(signal.x, signal.y);
      ctx.scale(signal.scale, signal.scale);
      ctx.globalAlpha = signal.opacity;
      drawLingangReachableSignal(ctx, routePulse, signal.direct);
      ctx.restore();
    }
    if (lingang && present) paintLingangAnnotations(ctx, game, annotations);
  }

  function paintLingangAnnotations(ctx, game, candidates) {
    const { cam } = game;
    const width = cam.viewW, height = cam.viewH;
    const origin = cam.screenToWorld(0, 0);
    ctx.save();
    ctx.translate(origin.x, origin.y);
    ctx.scale(1 / cam.zoom, 1 / cam.zoom);
    ctx.font = '600 13px "HarmonyOS Sans SC", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const { labels, clusters } = annotationLayout(ctx, candidates, width, height,
      cam.frameMode === 'overview' || cam.zoom < .48);
    for (const { key, name, rect, priority, opacity, direct } of labels) {
      const { x, y, width:w, height:h } = rect;
      const night = game.layerIdx === 3;
      ctx.globalAlpha = opacity * (priority >= 2 ? 1 : .89);
      ctx.fillStyle = direct ? '#201b17' : night ? '#1b1732' : '#fbf2dc';
      ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
      ctx.fillStyle = direct ? '#ffdf79' : night ? '#ffeac2' : '#563f22';
      ctx.fillText(name, x + w / 2, y + h / 2 + .5, w - 12);
      const first = cam.screenToWorld(x, y), last = cam.screenToWorld(x + w, y + h);
      renderedLabelBounds.set(key, { left:first.x, top:first.y, right:last.x, bottom:last.y });
    }
    ctx.restore();
    if (ctx.canvas?.id === 'game') showLingangNodeClusters(document.getElementById('viewport'), game, clusters);
  }

  const lerpPoint=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
  function splitMapCurve(c,t){
    const a=lerpPoint(c.from,c.c1,t),b=lerpPoint(c.c1,c.c2,t),d=lerpPoint(c.c2,c.to,t);
    const e=lerpPoint(a,b,t),f=lerpPoint(b,d,t),p=lerpPoint(e,f,t);
    return [{from:c.from,c1:a,c2:e,to:p},{from:p,c1:f,c2:d,to:c.to}];
  }
  function mapCurveSection(c,start,end){
    const left=splitMapCurve(c,end)[0];
    return start>0?splitMapCurve(left,start/end)[1]:left;
  }
  function mapCurvePath(c){
    const p=new Path2D();p.moveTo(c.from.x,c.from.y);p.bezierCurveTo(c.c1.x,c.c1.y,c.c2.x,c.c2.y,c.to.x,c.to.y);return p;
  }
  function clippedMapRoad(road, unit, zoom, fromInset, toInset) {
    const { from, to, curve, length } = road;
    const limit = length * .32;
    const reverse = road.reverse ||= mapTravelCurve(to, from);
    const exit = (origin, target, prepared, inset) => {
      const x = Math.min(inset.x * unit / zoom, limit);
      const top = Math.min(inset.top * unit / zoom, limit);
      const bottom = Math.min(inset.bottom * unit / zoom, limit);
      let low = 0, high = .49;
      for (let i = 0; i < 12; i++) {
        const mid = (low + high) / 2, p = mapTravelPoint(origin, target, mid, prepared);
        if (Math.abs(p.x - origin.x) > x || p.y - origin.y < -top || p.y - origin.y > bottom) high = mid;
        else low = mid;
      }
      return high;
    };
    const start = exit(from, to, curve, fromInset), end = 1 - exit(to, from, reverse, toInset);
    return { start, end, section: mapCurveSection(curve, start, end) };
  }

  function drawLinks(ctx, game, g, projection, highlight, travel) {
    const { zoom, viewW, viewH, cx, cy } = game.cam, li = game.layerIdx;
    const unit = mapViewportScale(viewW), scale = unit / zoom, terrainScale = 1.4 * unit / zoom;
    const view = { left: cx - viewW / (2 * zoom), right: cx + viewW / (2 * zoom),
      top: cy - viewH / (2 * zoom), bottom: cy + viewH / (2 * zoom) };
    const currentKey = li + ',' + game.trackPos;
    const moving = travel?.phase === 'moving';
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // Keep terrain below every road and icon, including terrain extending beyond a visible ribbon.
    for (const road of g.roads.values()) {
      road.inView = mapBrushBoundsInView(road.bounds, scale, view);
      if (road.inView || mapBrushBoundsInView(road.bounds, terrainScale, view)) {
        drawMapRouteTerrain(ctx, road, scale, li);
      }
    }
    for (const road of g.roads.values()) {
      if (!road.inView) continue;
      const from = projection.get(road.fromKey), to = projection.get(road.toKey);
      // Preserve one paint object and canvas per edge. Only its endpoints affect its clipping.
      const paint = road.paint ||= { edgeKey: road.edgeKey };
      if (paint.zoom !== zoom || paint.viewW !== viewW || paint.fromInset !== from.inset || paint.toInset !== to.inset
          || paint.fromStatus !== from.status.id || paint.toStatus !== to.status.id) {
        Object.assign(paint, clippedMapRoad(road, unit, zoom, from.inset, to.inset),
          { zoom, viewW, fromInset: from.inset, toInset: to.inset, fromStatus: from.status.id, toStatus: to.status.id, highlightPath: null });
      }
      const chosenFrom = highlight?.edges.get(road.edgeKey);
      const legal = (road.fromKey === currentKey && g.legalKeys.has(road.toKey))
        || (road.toKey === currentKey && g.legalKeys.has(road.fromKey));
      const explored = !!game.explored?.[road.fromKey] && !!game.explored?.[road.toKey];
      const color = chosenFrom ? '#79c9c4' : legal ? '#c7d1ca' : '#b9c8c2';
      drawMapBrushRoad(ctx, paint, scale, { alpha: chosenFrom ? (moving ? .46 : .82) : legal ? .58 : explored ? .30 : .17 });
      if (chosenFrom || legal) {
        const forward = (chosenFrom || currentKey) === road.fromKey;
        const c = paint.section, tip = forward ? c.to : c.from, control = forward ? c.c2 : c.c1;
        ctx.save(); ctx.translate(tip.x, tip.y); ctx.rotate(Math.atan2(tip.y - control.y, tip.x - control.x)); ctx.scale(scale, scale);
        ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-15, -4.4); ctx.lineTo(-11, 0); ctx.lineTo(-15, 4.4); ctx.closePath(); ctx.fill(); ctx.restore();
      }
    }
    if (travel?.path?.length) {
      const count = Math.min(highlight.segments.length, travel.segmentIndex);
      for (let i = 0; i < count; i++) {
        const segment = highlight.segments[i];
        if (segment.li !== li) continue;
        const road = g.roads.get(segment.edgeKey), paint = road?.paint;
        if (!paint) continue;
        const progress = i + 1 < travel.segmentIndex ? 1 : Math.max(0, Math.min(1, travel.progress));
        const forward = segment.fromKey === road.fromKey;
        const start = forward ? paint.start : Math.max(paint.start, 1 - progress);
        const end = forward ? Math.min(paint.end, progress) : paint.end;
        if (end <= start) continue;
        ctx.globalAlpha = .88; ctx.strokeStyle = '#9bdad0'; ctx.lineWidth = 3 * scale;
        // A completed segment has the same clipped stroke on each remaining travel frame.
        const path = start === paint.start && end === paint.end
          ? paint.highlightPath ||= mapCurvePath(paint.section)
          : mapCurvePath(mapCurveSection(road.curve, start, end));
        ctx.stroke(path);
      }
    }
    // Preserve the original altar guidance; it never creates a legal route.
    if(g.altarLinks.length){
      ctx.strokeStyle='rgba(154,124,200,.8)';ctx.fillStyle='rgba(154,124,200,.8)';ctx.globalAlpha=li===2?.75:.16;
      ctx.lineWidth=2*scale;for(const l of g.altarLinks){ctx.stroke(l.path);ctx.fill(l.arrow);}
    }
    ctx.restore();
  }

  function lingangGroundRoads(game, geometry, highlight, travel, preview, entrance) {
    const opacity = entrance?.roads ?? 1;
    if (!opacity || !geometry.roads.size || game.toggles?.roads === false) return null;
    const reduced = SDT.Motion?.reduceMotion?.() || false;
    const route = lingangRoutePresentation(game, highlight, travel, preview, reduced);
    const animated = route?.motion.alpha > 0 ? route : null;
    const current = game.layerIdx + ',' + game.trackPos;
    const firstFork = (!entrance || entrance.nodes === 1) && game.layerIdx === 0 && game.trackPos === 0 && !geometry.entryGate &&
      !reduced && !game.visited?.['0,1'] && !game.visited?.['0,3'];
    if (firstFork && !entranceRoadClocks.has(game.layerData)) entranceRoadClocks.set(game.layerData, game.time || 0);
    const sinceFork = firstFork ? (game.time || 0) - entranceRoadClocks.get(game.layerData) : Infinity;
    const parkedRoute = animated?.motion.alpha === 1 && animated.motion.reveal === 1 &&
      (animated.motion.previewSignal == null || isTurbo()) ? animated.segments : null;
    const stable = (!animated || !!parkedRoute) && opacity === 1 && sinceFork >= .85;
    const { viewW, viewH, zoom, cx, cy } = game.cam;
    const previous = groundRoadFrame;
    // A padded world-aligned texture follows pure pans on the GPU until its margin is used.
    if (stable && previous?.stable && previous.geometry === geometry && previous.current === current && previous.parkedRoute === parkedRoute &&
        previous.zoom === zoom && previous.viewW === viewW && previous.viewH === viewH &&
        Math.max(Math.abs(previous.x - cx), Math.abs(previous.y - cy)) * zoom <= GROUND_ROAD_MARGIN) return previous;

    const canvas = previous?.canvas || document.createElement('canvas');
    const width = Math.ceil(viewW + GROUND_ROAD_MARGIN * 2);
    const height = Math.ceil(viewH + GROUND_ROAD_MARGIN * 2);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ground = canvas.getContext('2d');
    if (!ground) return null;
    ground.setTransform(1, 0, 0, 1, 0, 0);
    ground.clearRect(0, 0, width, height);
    ground.setTransform(zoom, 0, 0, zoom, width / 2 - cx * zoom, height / 2 - cy * zoom);
    drawLingangLinks(ground, game, geometry, { current, animated, entrance, sinceFork });
    groundRoadFrame = { canvas, x:cx, y:cy, width:width / zoom, height:height / zoom,
      viewW, viewH, zoom, geometry, current, stable, parkedRoute };
    return groundRoadFrame;
  }

  function drawLingangLinks(ctx, game, geometry, { current, animated, entrance, sinceFork }) {
    const scale = mapViewportScale(game.cam.viewW) / game.cam.zoom;
    const layout = getLingangMapLayout(game);
    const ids = layout.regionIds[game.layerIdx];
    const edgeControls = layout.edgeControls?.[game.layerIdx];
    const mainRoads = layout.mainRoads?.[game.layerIdx];
    const palette = lingangRoadPalette(game.layerIdx);
    const pointWithId = point => ({ ...point, id: ids?.[point.idx] ?? -point.idx - 1 });
    ctx.save();
    ctx.lineCap = 'round';
    const roads = geometry.lingangRoads ||= [...geometry.roads.values()].map(road => {
      const from = pointWithId(road.from), to = pointWithId(road.to);
      const key = `${Math.min(road.from.idx, road.to.idx)},${Math.max(road.from.idx, road.to.idx)}`;
      road.lingangCurve = lingangTravelCurve(from, to, edgeControls);
      road.lingangBrush = createLingangRoadBrush(road.lingangCurve, road.edgeKey, road.length, edgeControls?.[key]?.surface);
      road.lingangMain = !!mainRoads?.has(key);
      return { road, main:road.lingangMain };
    }).sort((a, b) => Number(a.main) - Number(b.main));
    for (const { road, main } of roads) {
      const direct = road.fromKey === current || road.toKey === current;
      const { from, to } = road;
      const fromDistance = lingangEntryDistance(entrance?.focus, from.x, from.y);
      const toDistance = lingangEntryDistance(entrance?.focus, to.x, to.y);
      const forward = direct ? road.fromKey === current : fromDistance <= toDistance;
      const distance = direct ? 0 : .16 + Math.min(fromDistance, toDistance);
      const progress = lingangEntryAt(entrance, 'roads', distance);
      drawLingangRoadSurface(ctx, road.lingangBrush, { palette, scale, main, nearby:direct, progress, forward });
      if (direct && geometry.legalKeys.has(forward ? road.toKey : road.fromKey)) {
        drawLingangRoadRoute(ctx, road.lingangBrush, {
          palette: { focus:'#f6cc62' }, scale, main, progress, forward, alpha:.82,
        });
      }
      if (direct && sinceFork >= 0 && sinceFork < .85) {
        const at = Math.min(1, sinceFork / .75);
        const fraction = road.fromKey === current ? at : 1 - at;
        const point = mapTravelPoint(road.from, road.to, fraction, road.lingangCurve);
        ctx.globalAlpha = Math.max(0, 1 - sinceFork / .85);
        ctx.fillStyle = palette.focus; ctx.beginPath();
        ctx.arc(point.x, point.y, 3.5 * scale, 0, 2 * Math.PI); ctx.fill();
      }
    }
    if (animated) {
      const { motion, segments } = animated;
      if (geometry.lingangTravel?.segments !== segments) {
        const points = [], legs = [];
        for (const segment of segments) {
          const road = geometry.roads.get(segment.edgeKey);
          if (segment.li !== game.layerIdx || !road) continue;
          const forward = segment.fromKey === road.fromKey;
          if (!points.length) points.push(pointWithId(forward ? road.from : road.to));
          points.push(pointWithId(forward ? road.to : road.from));
          legs.push({ road, forward });
        }
        const route = legs.length ? createTravelMotion(points, 1, { lingang: true, edgeControls }) : null;
        geometry.lingangTravel = { segments, legs, route };
      }
      const { legs, route } = geometry.lingangTravel;
      if (route) {
        for (const layer of lingangRouteMaskLayers(motion)) {
          if (!layer.progress) continue;
          const tip = route.at(layer.progress);
          for (let index = 1; index <= tip.segment; index++) {
            const { road, forward } = legs[index - 1];
            drawLingangRoadRoute(ctx, road.lingangBrush, { palette, scale, main:road.lingangMain, forward,
              progress:index === tip.segment ? tip.progress : 1, alpha:motion.alpha * layer.alpha * (entrance?.roads ?? 1) });
          }
        }
        if (motion.previewSignal != null && !isTurbo()) {
          const progress = motion.previewSignal;
          const opacity = Math.min(1, progress * 12, (1 - progress) * 5);
          ctx.fillStyle = palette.focus;
          for (let bead = 0; bead < 4; bead++) {
            const position = progress - bead * .018;
            if (position < 0) break;
            const { point } = route.at(position);
            ctx.globalAlpha = opacity * (1 - bead * .23) * (entrance?.roads ?? 1);
            ctx.beginPath();
            ctx.arc(point.x, point.y, (4 - bead * .75) * scale, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    ctx.restore();
  }

  // ---------- 火堆结点（辉光环 + 摇曳火焰） ----------
  // ---------- 编号（当前环结点，顶部长小字） ----------
  function drawIndexes(ctx, game, g, entrance) {
    if (!game.devMode || !game.toggles.index) return;
    ctx.font = font(game.cam, 9);
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (const n of g.nodes) {
      if (n.li !== game.layerIdx || n.li < 0 || n.fog) continue;
      const current = isCurrentNode(game, n);
      const distance = current ? 0 : lingangEntryDistance(entrance?.focus, n.x, n.y);
      ctx.globalAlpha = (current ? 0.85 : 0.18) * lingangEntryAt(entrance, 'nodes', distance);
      ctx.fillText(String(n.idx + 1), n.x, n.y - n.r - 4);
    }
    ctx.globalAlpha = 1;
  }

  // The confirmed old portrait and pointer identify the real position at rest and in motion.
  function drawPlayer(ctx,game,g,travel){
    const p=game.pos||g.byKey.get(game.layerIdx+','+game.trackPos);if(!p)return;
    const z=game.cam.zoom,unit=mapViewportScale(game.cam.viewW);
    drawMapTraveller(ctx,p.x+44*unit/z,p.y-38*unit/z,z,
      {x:p.x+28*unit/z,y:p.y+4*unit/z},unit,travel?.phase==='arrived');
  }

  let passageEntry = null;
  function draw(ctx, game, { present = true, environmentTime = game.time || 0 } = {}) {
    if (isLingangMapFrameHeld(game)) return;
    if (rendererDisposed || !game.nodes || !game.nodes.length) return;   // 结点布局未构建前不绘制
    const lingangLayout = getLingangMapLayout(game);
    // Retain the last map frame behind combat. A late invalidation must not
    // open a second WebGL canvas while the battle presentation is mounting.
    if (lingangLayout && game.battleActive) return;
    const cam = game.cam;
    const g = nodeGeo(game);
    const travel = getMapTravelPresentation(game), preview = getExpeditionPreview(game) || game.moveTarget;
    const routeTo = lingangLayout ? routesForDraw(game) : node => findMapTravelPath(game, node);
    const highlight = mapHighlight(game, travel, preview, routeTo);
    const staged = passageEntry?.game === game && passageEntry.layer === game.layerIdx
      && passageEntry.run === game.discoveredPairs;
    const lingang = lingangMap.draw(ctx, game, { present, environmentTime, entryFrame: staged ? passageEntry.frame : null,
      routeTo, paintRoads: entry => lingangGroundRoads(game, g, highlight, travel, preview, entry) });
    const entrance = lingangMap.entrance;
    if (!lingang) {
      if (ctx.canvas?.dataset) delete ctx.canvas.dataset.mapArt;
      ctx.drawImage(ensureBackdrop(cam, game.layerIdx), 0, 0, cam.viewW, cam.viewH);
      drawMapCityAtmosphere.drawEnvironment(ctx,cam.viewW,cam.viewH,game.layerIdx,cam.zoom);
    }
    // 换层溶解：旧层壁纸叠在新层上淡出（snap 画布同视口尺寸，直接铺）
    if (backdropFade.snap) {
      const u = Math.min(1, (performance.now() - backdropFade.t0) / BACKDROP_FADE_MS);
      if (u >= 1) backdropFade.snap = null;
      else {
        ctx.globalAlpha = 1 - ease.smoother(u);
        ctx.drawImage(backdropFade.snap, 0, 0, cam.viewW, cam.viewH);
        ctx.globalAlpha = 1;
      }
    }
    const sx = 0, sy = 0;
    ctx.save();
    ctx.translate(cam.viewW / 2 + sx, cam.viewH / 2 + sy);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.cx, -cam.cy);

    // Projection lives for one draw only: in-place reward edits are visible on
    // the next frame, while labels, clipping and badges share this frame's work.
    const projection = lingang ? null : new Map(g.nodes.map(node => [mapKey(node), projectNode(game, node, preview)]));
    if (!lingang) {
      drawMapFrontierDepth(ctx, game, g);
      drawLinks(ctx, game, g, projection, highlight, travel);
    }
    const nodesOpacity = entrance?.nodes ?? 1;
    if (nodesOpacity > 0) {
      drawIcons(ctx, game, g, projection, highlight, travel?.path?.at(-1) || preview, routeTo, entrance, lingangMap.ring, present);
      if (lingang) {
        ctx.globalAlpha = lingangEntryAt(entrance, 'nodes', 0);
        if (ctx.globalAlpha > 0) drawLingangMapTraveller(ctx, game);
        ctx.globalAlpha = 1;
      } else drawPlayer(ctx, game, g, travel);
      drawIndexes(ctx, game, g, entrance);
    } else {
      renderedLabelBounds.clear();
    }

    ctx.restore();


    // 暗角：渐变对象按视口尺寸缓存（视觉不变，省每帧渐变构建）
    const vk = cam.viewW + 'x' + cam.viewH;
    if (vignetteKey !== vk || !vignetteGrad) {
      vignetteKey = vk;
      vignetteGrad = ctx.createRadialGradient(cam.viewW / 2, cam.viewH / 2, Math.min(cam.viewW, cam.viewH) * 0.30,
        cam.viewW / 2, cam.viewH / 2, Math.max(cam.viewW, cam.viewH) * 0.78);
      vignetteGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vignetteGrad.addColorStop(1, 'rgba(4,20,29,0.18)');
    }
    ctx.fillStyle = vignetteGrad;
    ctx.globalAlpha = entrance?.paper ?? 1;
    ctx.fillRect(0, 0, cam.viewW, cam.viewH);
    ctx.globalAlpha = 1;
    if (present && ctx.canvas?.id === 'game' && (!lingang || nodesOpacity === 0)) {
      showLingangNodeClusters(document.getElementById('viewport'), game, []);
    }
    if (lingang && present && document.getElementById('overlay')?.hidden) {
      markLingangMapPerf(game, 'frame-submitted', { mapOpening:!!entrance });
    }

  }

  function dispose() {
    rendererDisposed = true;
    passageEntry = null;
    lingangMap.dispose();
    showLingangNodeClusters(document.getElementById('viewport'), null, []);
    clearBackdropResize();
    if (backdropFadeFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(backdropFadeFrame);
    backdropFadeFrame = 0; backdropFadeDriving = false;
    backdropCanvas = null; backdropFade.snap = null;
    geo = null; vignetteGrad = null; groundRoadFrame = null;
    renderedLabelBounds.clear();labelBoundsGame=null;labelBoundsNodes=null;labelBoundsLayer=null;
    mapAtmosphere.onload = null;
  }

  function warm() {
    return Promise.all([mapImageReady(mapAtmosphere), drawMapCityAtmosphere.ready(), prepareMapNodeArt()]);
  }

  async function prepare(game, isCurrent = () => true, { resetBackdrop = true, entryFrame = null, resumeEntry = false, replayEntry = false } = {}) {
    if (!isCurrent()) return false;
    const isLingang = !!getLingangMapLayout(game);
    if (isLingang) await lingangMap.warm(game);
    else await warm();
    if (rendererDisposed || !isCurrent()) return false;
    if (isLingang && resumeEntry) lingangMap.primeResumeEntrance(game, replayEntry);
    // 续局初帧不复用上一局的壁纸/尺寸防抖，也不播旧层交叉溶解。
    if (resetBackdrop) {
      clearBackdropResize();
      if (backdropFadeFrame) cancelAnimationFrame(backdropFadeFrame);
      backdropFadeFrame = 0; backdropFadeDriving = false;
      backdropCanvas = null; backdropFade.snap = null;
    }
    const canvas = /** @type {HTMLCanvasElement | null} */ (document.getElementById('game'));
    const ctx = canvas?.getContext('2d');
    if (!ctx || !game.cam || !game.nodes?.length) return false;
    if (entryFrame) passageEntry = { game, layer:game.layerIdx, run:game.discoveredPairs, frame:entryFrame };
    draw(ctx, game, { present:false });
    return true;
  }

  function showLingangEntry(game, frame) {
    passageEntry = frame ? { game, layer:game.layerIdx, run:game.discoveredPairs, frame } : null;
    renderScheduler.invalidate();
  }

  export const Renderer = SDT.Renderer = { draw, dispose, warm, prepare, showLingangEntry, nodeLabelBounds,
    warmLingangDestination: lingangMap.warm,
    lingangOpeningActive:() => !!lingangMap.entrance,
    settleLingangEntrance: lingangMap.settleEntrance,
    replayLingangRing: lingangMap.replayRing,
    startLingangHudEntrance: lingangMap.startHudEntrance,
  };
  if (import.meta.hot) import.meta.hot.dispose(dispose);
