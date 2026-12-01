import { gameplayInputAllowed } from '../ui/screen-owner.js';
import { getLingangMapLayout } from './lingang-map-data.js';

/** Own one map pointer/keyboard binding; state and loading ownership remain live. */
export function createGameBootInput({ readState, UI, window, document, renderScheduler,
  updateHover, pickHit, isReachable, confirmTarget, showTarget, showInvalidNode,
  getExpeditionPreview, openCellEditor, openDevConsole, cancelPendingDevTools,
  cancelPendingMenuPageOpen, closeCardPageTop, chooseNextTarget, clearTarget, showBackpack }) {
  let bound = false;
  function bindInput() {
    if (bound) return;
    bound = true;
    let dragging = false, downPos = null, lastPos = null, pointerId = null;
    let downWorld = null;   // down 时刻锁定的世界坐标（见 pointerdown）
    let hoverFrame = 0, pendingHover = null;
    const pointers = new Map();
    let pointerOwner = null;
    const pendingTouch = new Map();
    let touchFrame = 0, touchPassedSlop = false;
    const isLingang = () => !!getLingangMapLayout(readState().game);
    const manualInputAllowed = () => {
      const { game } = readState();
      return game.state === 'idle' && game.runActive !== false && !game.battleActive &&
        UI.el.overlay.hidden && !document.hidden && gameplayInputAllowed();
    };
    const ownsLingangPointers = owner => {
      const { game, cam } = readState();
      return owner?.game === game && owner.cam === cam && owner.layer === game.layerIdx &&
        owner.map === game.layerData && owner.run === game.discoveredPairs && !!getLingangMapLayout(game);
    };
    const crossesSlop = (x, y) => Math.hypot(x - downPos.x, y - downPos.y) > 8;

    const cancelPendingHover = () => {
      pendingHover = null;
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      hoverFrame = 0;
    };
    const clearLingangHover = () => {
      cancelPendingHover();
      if (readState().game.hover) {
        readState().game.hover = null;
        renderScheduler.invalidate();
      }
    };
    const dismissMapTarget = () => {
      if (isLingang()) clearLingangHover();
      clearTarget();
      if (isLingang()) readState().canvas.dispatchEvent(new CustomEvent('sdt:map-dismiss', { bubbles: true }));
    };

    const scheduleHover = (e) => {
      if (isLingang() && e.pointerType === 'touch') return;
      pendingHover = { clientX: e.clientX, clientY: e.clientY };
      if (hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        const point = pendingHover;
        pendingHover = null;
        if (point && (!isLingang() || manualInputAllowed() && !dragging)) updateHover(point);
      });
    };

    function movePan(next, touch = false, passedSlop = false) {
      const startsDrag = !dragging && (passedSlop || crossesSlop(next.x, next.y));
      const { game, cam, canvas } = readState();
      if (startsDrag) {
        dragging = true;
        if (isLingang()) clearLingangHover();
        cam.beginPan?.();
      }
      game.camDragging = dragging;
      const origin = startsDrag ? downPos : lastPos;
      lastPos = next;
      if (!dragging) return false;
      const dx = next.x - origin.x, dy = next.y - origin.y;
      if (!touch || dx || dy) cam.panBy(dx, dy);
      if (startsDrag || !touch) renderScheduler.invalidate();
      else if (dx || dy) renderScheduler.invalidateAnimation();
      if (!touch) canvas.style.cursor = 'grabbing';
      if (startsDrag || !touch) UI.hideTooltip();
      return true;
    }

    function movePinch(first, second, nextFirst, nextSecond, touch = false) {
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      const nextDistance = Math.hypot(nextFirst.x - nextSecond.x, nextFirst.y - nextSecond.y);
      if (distance <= 2) return;
      const { cam, canvas } = readState();
      const { left, top } = canvas.getBoundingClientRect();
      cam.zoomAt((nextFirst.x + nextSecond.x) / 2 - left, (nextFirst.y + nextSecond.y) / 2 - top,
        nextDistance / distance, manualInputAllowed,
        { x:(first.x + second.x) / 2 - left, y:(first.y + second.y) / 2 - top });
      if (touch) renderScheduler.invalidateAnimation();
      else renderScheduler.invalidate();
    }

    function clearPendingTouch() {
      if (touchFrame) cancelAnimationFrame(touchFrame);
      touchFrame = 0;
      pendingTouch.clear();
      touchPassedSlop = false;
    }

    function flushTouchMotion() {
      if (!pendingTouch.size) return;
      if (!ownsLingangPointers(pointerOwner) || !manualInputAllowed()) { cancelPointer(); return; }
      if (pointers.size === 2) {
        const [[firstId, first], [secondId, second]] = pointers;
        const nextFirst = pendingTouch.get(firstId) || first;
        const nextSecond = pendingTouch.get(secondId) || second;
        pointers.set(firstId, nextFirst); pointers.set(secondId, nextSecond);
        if (nextFirst.x !== first.x || nextFirst.y !== first.y || nextSecond.x !== second.x || nextSecond.y !== second.y) {
          movePinch(first, second, nextFirst, nextSecond, true);
        }
      } else {
        const next = pendingTouch.get(pointerId);
        if (next) {
          pointers.set(pointerId, next);
          movePan(next, true, touchPassedSlop);
        }
      }
      clearPendingTouch();
    }

    function queueTouchMotion(event, flush = false) {
      const { pointerId: id, clientX: x, clientY: y } = event;
      pendingTouch.set(id, { x, y });
      // A short out-and-back can be merged into one WebKit event. It still cancels the tap.
      if (!dragging && !touchPassedSlop) {
        touchPassedSlop = crossesSlop(x, y) ||
          !!event.getCoalescedEvents?.().some(point => crossesSlop(point.clientX, point.clientY));
      }
      if (flush || touchPassedSlop) flushTouchMotion();
      else if (!touchFrame) touchFrame = requestAnimationFrame(() => {
        touchFrame = 0;
        flushTouchMotion();
      });
    }

    readState().canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (pointerOwner && !ownsLingangPointers(pointerOwner)) cancelPointer();
      if (isLingang() && !manualInputAllowed()) return;
      if (pointerId != null) {
        if (!isLingang() || pointers.size !== 1 || pointers.has(e.pointerId)) return;
        flushTouchMotion();
        pointers.set(e.pointerId, { x:e.clientX, y:e.clientY });
        readState().canvas.setPointerCapture?.(e.pointerId);
        readState().cam.cancelPan?.();
        dragging = true; downWorld = null; readState().game.camDragging = true;
        clearLingangHover();
        UI.hideTooltip(); e.preventDefault(); return;
      }
      readState().cam.cancelPan?.();
      pointerId = e.pointerId;
      readState().canvas.setPointerCapture?.(pointerId);
      downPos = lastPos = { x: e.clientX, y: e.clientY };
      if (isLingang()) {
        const { game, cam } = readState();
        pointers.set(pointerId, lastPos);
        pointerOwner = { game, cam, layer:game.layerIdx, map:game.layerData, run:game.discoveredPairs };
        if (e.pointerType === 'touch') { clearLingangHover(); UI.hideTooltip(); }
      }
      // 点击意图的世界坐标必须在 down 时刻锁定（09-30 深审 INFRA-07）：自动镜头回中/
      // 取景 glide 会在 down→up 之间平移相机，up 时再用「当时相机」反推 down 屏幕点
      // 会得到偏移的世界坐标——快速点击会点偏到别的节点
      const rd = readState().canvas.getBoundingClientRect();
      downWorld = readState().cam.screenToWorld(e.clientX - rd.left, e.clientY - rd.top);
      dragging = false;
      readState().game.camDragging = false;
      e.preventDefault();
    });

    readState().canvas.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) {
        if (!ownsLingangPointers(pointerOwner) || !manualInputAllowed()) { cancelPointer(); return; }
        if (e.pointerType === 'touch') { queueTouchMotion(e); return; }
        flushTouchMotion();
        const previous = pointers.get(e.pointerId), next = { x:e.clientX, y:e.clientY };
        pointers.set(e.pointerId, next);
        const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
        if (other) {
          movePinch(previous, other, next, other);
          return;
        }
      }
      if (downPos && e.pointerId === pointerId && movePan({ x:e.clientX, y:e.clientY })) return;
      scheduleHover(e);
    });

    const releasePointer = () => {
      const ownedPointer = pointerId;
      if (ownedPointer == null) return false;
      const ownedGame = pointerOwner?.game || readState().game;
      const wasDragging = dragging;
      // 先解除归属，主动释放产生的 lostpointercapture 不能再结束后继输入。
      pointerId = null;
      const captured = [...pointers.keys()]; pointers.clear();
      pointerOwner = null;
      clearPendingTouch();
      downPos = lastPos = downWorld = null;
      dragging = false;
      ownedGame.camDragging = false;
      for (const id of captured) {
        if (id === ownedPointer) continue;
        try { readState().canvas.releasePointerCapture?.(id); } catch { /* 浏览器可能已释放 */ }
      }
      if (readState().canvas.hasPointerCapture?.(ownedPointer) !== false) {
        try { readState().canvas.releasePointerCapture?.(ownedPointer); } catch { /* 指针可能已被浏览器取消 */ }
      }
      return wasDragging;
    };
    const cancelPointer = (id = pointerId) => {
      if (pointerId == null || (id !== pointerId && !pointers.has(id))) return;
      const stillOwned = !pointerOwner || ownsLingangPointers(pointerOwner);
      releasePointer();
      if (!stillOwned) return;
      readState().cam.cancelPan?.(true);
      cancelPendingHover();
      if (readState().game.hover) renderScheduler.invalidate();
      readState().game.hover = null;
      readState().canvas.style.cursor = 'grab';
      UI.hideTooltip();
    };
    const endPointer = (e, cancelled = false) => {
      if (pointers.has(e.pointerId)) {
        if (cancelled || !ownsLingangPointers(pointerOwner) || !manualInputAllowed()) { cancelPointer(e.pointerId); return; }
        if (e.pointerType === 'touch') queueTouchMotion(e, true);
      }
      if (pointers.size === 2 && pointers.has(e.pointerId)) {
        if (cancelled || !isLingang() || !manualInputAllowed()) { cancelPointer(e.pointerId); return; }
        pointers.delete(e.pointerId);
        const [id, point] = [...pointers][0];
        pointerId = id; downPos = lastPos = point; downWorld = null; dragging = true;
        readState().cam.beginPan?.();
        try { readState().canvas.releasePointerCapture?.(e.pointerId); } catch { /* 浏览器可能已释放 */ }
        return;
      }
      if (e.pointerId !== pointerId) return;
      if (cancelled) { cancelPointer(e.pointerId); return; }
      if (downPos && !dragging && !cancelled && e.button === 0 && readState().game.state === 'idle') {
        const r = readState().canvas.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right &&
                       e.clientY >= r.top && e.clientY <= r.bottom;
        if (inside) {
          // 点击意图形成于 pointerdown 那一刻（世界坐标已在 down 时锁定）；
          // 落空再用 up 位置兜底（正常点击两者一致）
          let hit = downWorld ? pickHit(downWorld.x, downWorld.y, true) : null;
          if (!hit) {
            const wUp = readState().cam.screenToWorld(e.clientX - r.left, e.clientY - r.top);
            if (!downWorld || wUp.x !== downWorld.x || wUp.y !== downWorld.y) {
              hit = pickHit(wUp.x, wUp.y, true);
            }
          }
          if (hit) {
            const n = hit.node;
            const { game } = readState();
            const current = n.li === game.layerIdx && n.idx === game.trackPos;
            const reachable = !current && (hit.reachable ?? isReachable(n));
            // 2026-09-19 留言 #24：点击脚下所在格 = 反复重开本格内容（离开前不锁格）
            if (current || reachable) {
              const preview = getExpeditionPreview(readState().game);
              if (preview?.li === n.li && preview?.idx === n.idx) {
                if (isLingang()) cancelPendingHover();
                confirmTarget();
              }
              else showTarget(n, reachable);
            }
            else if (readState().game.devMode) openCellEditor(n.li, n.idx);
            else showInvalidNode(e, n);
          } else if (isLingang()) dismissMapTarget();
        }
      }
      const owner = pointerOwner;
      if (releasePointer()) {
        readState().cam.endPan?.(owner ? () => ownsLingangPointers(owner) && manualInputAllowed() :
          () => readState().game.state === 'idle' && !readState().game.battleActive && UI.el.overlay.hidden && !document.hidden);
        scheduleHover(e);
      }
    };
    readState().canvas.addEventListener('pointerup', endPointer);
    readState().canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
    readState().canvas.addEventListener('lostpointercapture', (e) => cancelPointer(e.pointerId));
    window.addEventListener('blur', () => { cancelPointer(); readState().cam.cancelPan?.(true); readState().cam._stopManualZoom?.(); });
    const stopLingangInput = () => {
      if (pointerOwner) cancelPointer();
      else if (isLingang()) readState().cam.cancelPan?.(true);
      if (isLingang()) {
        readState().cam._stopManualZoom?.();
        clearLingangHover();
      }
    };
    document.addEventListener?.('visibilitychange', () => { if (document.hidden) stopLingangInput(); });
    document.addEventListener?.('sdt-overlay-mode', stopLingangInput);
    window.addEventListener('pagehide', stopLingangInput);

    readState().canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    readState().canvas.addEventListener('pointerleave', () => {
      if (pointerId == null) {
        cancelPendingHover();
        if (readState().game.hover) renderScheduler.invalidate();
        readState().game.hover = null;
        readState().canvas.style.cursor = 'grab';
        UI.hideTooltip();
      }
    });

    // 滚轮缩放（以光标为锚点，缩放前后光标指向的世界坐标不变）
    readState().canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.deltaY === 0) return;
      if (isLingang() && !manualInputAllowed()) return;
      const r = readState().canvas.getBoundingClientRect();
      if (isLingang()) {
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
        const factor = Math.exp(-Math.max(-180, Math.min(180, e.deltaY * unit)) * .002);
        readState().cam.zoomAt(e.clientX - r.left, e.clientY - r.top, factor, manualInputAllowed);
      } else readState().cam.zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.12 : 1 / 1.12);
      renderScheduler.invalidate();
    }, { passive: false });

    // 键盘走动作映射层（src/input.js）：玩法读动作，键位是数据（可改键/可接手柄）
    window.addEventListener('keydown', (/** @type {KeyboardEvent & {target: Element & {isContentEditable?:boolean}}} */ e) => {
      if (e.defaultPrevented || (e.key === 'Escape' && e.repeat)) return;
      // #22 开发者控制台：战斗/对局中 Ctrl+L 开关（不走动作映射，避免与改键层耦合）
      if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'l' || e.key === 'L')) {
        // The console owns its source-page checkpoint and all four tabs share one toggle.
        e.preventDefault();
        if (!e.repeat && !e.isComposing && e.keyCode !== 229) openDevConsole();
        return;
      }
      if (e.key === 'Escape' && readState().devToolsLoading) {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelPendingDevTools();
        return;
      }
      if (e.key === 'Escape' && readState().menuPageLoading) {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelPendingMenuPageOpen();
        return;
      }
      if (e.key === 'Escape' && (readState().cardPageLoading || readState().baseHubLoading)) {
        // 输入法组合中（keyCode 229）：Esc 是取消拼音组合，不是关浮层
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        closeCardPageTop();
        return;
      }
      const tag = e.target && /** @type {Element} */ (e.target).tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || /** @type {HTMLElement} */ (e.target)?.isContentEditable) return;
      // Native buttons own Space/Enter. Do not let map shortcuts swallow keyboard activation.
      if ((e.key === ' ' || e.key === 'Enter') && e.target?.closest?.('button,summary,[role="button"]')) return;
      if (!gameplayInputAllowed() && e.key !== 'Escape') return;
      const action = readState().input && readState().input.actionFor(e);
      if (!action) return;
      switch (action) {
        case 'roll': {
          e.preventDefault();
          chooseNextTarget(1);
          break;
        }
        case 'movePrev': e.preventDefault(); chooseNextTarget(-1); break;
        case 'moveConfirm':
          e.preventDefault();
          if (!isLingang() || manualInputAllowed() && !e.repeat) confirmTarget();
          break;
        case 'moveCancel':
          // IME Escape cancels composition before any overlay or map action.
          if (e.isComposing || e.keyCode === 229) return;
          e.preventDefault();
          // 卡牌特写浮层挂在 body（overlay 之外）：Esc 先收回特写，
          // 否则会把底下的背包/整备页一起关掉、特写残留在画面上
          {
            const zoom = document.getElementById('cardZoom');
            if (zoom) { /** @type {HTMLElement} */ (zoom.querySelector('.cz-backdrop'))?.click(); break; }
          }
          // 浮层打开时 Esc 优先关浮层（战斗页内部不受影响），否则清移动目标
          if (!UI.el.overlay.hidden && UI.closeTopOverlayByEsc()) break;
          if (!isLingang() || manualInputAllowed()) dismissMapTarget();
          break;
        case 'camRotateL': readState().cam.angle -= .2; renderScheduler.invalidate(); break;
        case 'camRotateR': readState().cam.angle += .2; renderScheduler.invalidate(); break;
        case 'camOverview':
          if (manualInputAllowed()) {
            const { game, cam } = readState();
            if (cam.toggleLingangOverview) cam.toggleLingangOverview(game);
            else cam.frameExploration(game, true);
            renderScheduler.invalidate();
          }
          break;
        case 'camFocus':
          if (manualInputAllowed()) { readState().cam.frameExploration(readState().game); renderScheduler.invalidate(); }
          break;
        case 'backpack': showBackpack(); break;
        case 'nodeNumbers': readState().game.toggles.index = !readState().game.toggles.index; if (UI.el.tglIndex) /** @type {HTMLInputElement} */ (UI.el.tglIndex).checked = readState().game.toggles.index; renderScheduler.invalidate(); break;
      }
    });

  }
  return { bindInput };
}
