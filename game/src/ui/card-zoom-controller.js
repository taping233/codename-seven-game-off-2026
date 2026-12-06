import { reduceMotion } from '../core/motion.js';
import { createCardDescriptionRenderer } from '../cards/card-description-links.js';
import { completeSurfaceMotion } from './motion-completion.js';
import { motionTiming } from './motion-presets.js';
import { invokeUiAction } from './action-dispatch.js';
import { registerScreenOwner, currentScreenOwner } from './screen-owner.js';
import { trapDialogTab } from './dialog-surface.js';
import { claimInputIsolation } from './input-isolation.js';
import { cardNoteStatus, createCardZoomContent } from './card-zoom-content.js';
import { mountInventoryZoom } from './inventory-zoom.js';
import { loadPhotoSource, releasePhotoSource } from './card-zoom-photo-source.js';
import { displayCardName } from '../cards/card-language.js';
import { translateGameText, uiText } from './game-language.js';

/** Owns one dialog's input, focus, save and motion lifetime.
 * Readers resolve the current host services rather than freezing a game namespace.
 */
export function createCardZoomController({ readCards, readArt, readScale, readSound }) {
  return { show(host, card, opts = /** @type {import("./ui.dom.types.js").CardZoomOptions} */ ({})) {
    if (!card) return;
    const sourceBody = host.el.ovBody;
    const sourceRoot = sourceBody?.firstElementChild;
    const sourceRevision = host._overlayRevision;
    const sourceCurrent = () => (!sourceBody || (host.el.ovBody === sourceBody && sourceBody.firstElementChild === sourceRoot))
      && !(opts.from instanceof Element && !opts.from.isConnected);
    const descriptionRenderer = opts.descriptionRenderer || createCardDescriptionRenderer(readCards()?.all?.() || []);
    const referenceTrail = opts.referenceTrail || [];
    const old = /** @type {import('./ui.dom.types.js').CardZoomElement} */ (document.getElementById('cardZoom'));
    if (old) {
      if (typeof old._closeCardZoom === 'function') old._closeCardZoom(true);
      else old.remove();
    }
    const previousFocus = opts.returnFocus instanceof HTMLElement
      ? opts.returnFocus
      : (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const inertHost = host.el.overlay;
    const releaseIsolation = claimInputIsolation(inertHost);
    const content = createCardZoomContent(card, opts, descriptionRenderer, { readCards, readArt });
    const { noteLabel, photoMode, photoFullSrc, readyPhotoSrc } = content;
    const exhibitionMotion = photoMode && opts.photoMotion === 'exhibition';
    const photoEnterMs = exhibitionMotion ? 360 : motionTiming.photoEnter;
    const photoCloseMs = exhibitionMotion ? 260 : motionTiming.photoExit;
    const el = /** @type {import('./ui.dom.types.js').CardZoomElement} */ (document.createElement('div'));
    el.id = 'cardZoom';
    const restoreSource = () => {
      releaseIsolation();
      const owner = currentScreenOwner();
      const active = document.activeElement;
      if (!sourceCurrent() || host._overlayRevision !== sourceRevision || !previousFocus?.isConnected
        || previousFocus.closest('[hidden],[inert],[aria-hidden="true"]') || previousFocus.matches(':disabled')
        || owner && !owner.root.contains(previousFocus)
        || active !== document.body && active !== previousFocus && !el.contains(active)) return;
      previousFocus.focus({ preventScroll:true });
    };
    if (opts.presentation === 'expedition') el.classList.add('expedition-card-zoom');
    if (opts.presentation === 'inventory') el.classList.add('inventory-zoom');
    // 全屏特写期间暂停战斗层常驻动画（09-30 性能审计 F6，铁律①「不出画面即暂停」；
    // page-covered 机制只覆盖 #title，特写挂在 body 之外）：关闭时在 close() 入口摘除
    document.body.classList.add('zoom-open');
    const reducedMotion = photoMode && reduceMotion();   // 权威口径：媒体查询+设置开关（core/motion.js，带缓存）
    if (photoMode) {
      el.classList.add('cz-photo');
      if (exhibitionMotion) el.classList.add('cz-photo-exhibition');
      // Reserve the same artwork ratio before the full-resolution image decodes.
      // Thumbnail and original share composition; this avoids a frame jump on first open.
      const sourceImage = /** @type {HTMLImageElement} */ (opts.from?.querySelector?.('img'));
      const sourceRatio = sourceImage?.naturalHeight > 0 ? sourceImage.naturalWidth / sourceImage.naturalHeight : 1;
      el.style.setProperty('--cz-photo-ratio', String(sourceRatio > 0 ? sourceRatio : 1));
      if (!reducedMotion && !exhibitionMotion) el.classList.add('cz-photo-entering');
      el.style.setProperty('--cz-photo-enter-ms', `${photoEnterMs}ms`);
      el.style.setProperty('--cz-photo-close-ms', `${photoCloseMs}ms`);
      el.style.setProperty('--cz-photo-motion-ms', `${photoEnterMs}ms`);
    }
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', uiText(`${card.name || '卡牌'}大图${opts.hideNote ? '' : `与${noteLabel}`}`,
      `${displayCardName(card)} details${opts.hideNote ? '' : ` and ${noteLabel}`}`));
    el.tabIndex = -1;
    content.fill(el);
    if (referenceTrail.length) {
      const back = document.createElement('button'); back.type = 'button';
      back.className = 'cz-reference-back'; back.textContent = uiText('‹ 返回上一张', '‹ Back to Previous Card');
      back.setAttribute('aria-label', uiText('返回上一张卡牌', 'Back to Previous Card'));
      back.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        if (closed || opts.canNavigate?.() === false) return;
        const parent = referenceTrail[referenceTrail.length - 1];
        if (parent.options.onReopen) { parent.options.onReopen(); return; }
        host.showCardZoom(parent.card, { ...parent.options, referenceTrail: referenceTrail.slice(0, -1), returnFocus: previousFocus });
      });
      el.appendChild(back);
    }
    let closed = false;
    let releaseOwner = () => {};
    const items = opts.items || [];
    const fixedBrowse = { items, index:opts.index ?? items.findIndex(item => item === card || item.id === card.id) };
    const readBrowse = () => opts.getBrowseState ? opts.getBrowseState() : fixedBrowse;
    const initialBrowse = readBrowse();
    /** @type {HTMLElement | null} */ let navigation = null;
    /** @param {import("./ui.dom.types.js").CardZoomBrowseState | null} [snapshot] */
    const refreshBrowse = (snapshot = null) => {
      if (closed || !navigation) return;
      const { items:live, index } = snapshot ?? readBrowse();
      const available = Number.isInteger(index) && index >= 0 && index < live.length;
      navigation.hidden = !available || live.length < 2;
      navigation.style.display = navigation.hidden ? 'none' : '';
      const previous = /** @type {HTMLButtonElement} */ (navigation.querySelector('[data-cz-prev]'));
      const next = /** @type {HTMLButtonElement} */ (navigation.querySelector('[data-cz-next]'));
      previous.hidden = index <= 0; next.hidden = index >= live.length - 1;
      previous.disabled = next.disabled = opts.canNavigate?.() === false;
      navigation.querySelector('span').textContent = `${available ? index + 1 : 0} / ${live.length}`;
    };
    /** @param {number} direction @param {import("./ui.dom.types.js").CardZoomBrowseState | null} [snapshot] */
    const browse = (direction, snapshot = null) => {
      if (photoMode || closed || opts.canNavigate?.() === false) return;
      const state = snapshot ?? readBrowse();
      const { items:live, index } = state;
      // One synchronous browse and its controls share the same current projection.
      refreshBrowse(state);
      if (!Number.isInteger(index) || index < 0 || index >= live.length) return;
      const targetIndex = index + direction;
      if (!live[targetIndex] || (opts.from instanceof Element && !opts.from.isConnected)) return;
      const target = live[targetIndex];
      // Inventory presenters rebuild their current metadata and guarded actions.
      if (opts.onBrowse) { opts.onBrowse(target, targetIndex); return; }
      // Mutating actions belong to their current source card, never to a prior footer.
      host.showCardZoom(target, { ...opts, descriptionRenderer, from: undefined, footer: undefined, items:live, index:targetIndex, returnFocus:previousFocus });
    };
    if (!photoMode && (opts.getBrowseState || initialBrowse.items.length > 1)) {
      const nav = document.createElement('nav'); nav.className = 'cz-list-nav'; nav.setAttribute('aria-label', uiText('浏览同一列表', 'Browse Cards'));
      nav.innerHTML = `<button type="button" data-cz-prev aria-label="${uiText('上一张卡牌', 'Previous Card')}">‹</button><span></span><button type="button" data-cz-next aria-label="${uiText('下一张卡牌', 'Next Card')}">›</button>`;
      nav.querySelector('[data-cz-prev]').addEventListener('click', event => { event.stopPropagation(); browse(-1); });
      nav.querySelector('[data-cz-next]').addEventListener('click', event => { event.stopPropagation(); browse(1); });
      el.append(nav);
      navigation = nav;
      refreshBrowse(initialBrowse);
    }
    let removed = false;
    let noteSaveTimer = null;
    let noteNeedsSave = opts.notePending === true;
    let negTimer = null;
    let enterTimer = null;
    let photoSourceTimer = null;
    let photoSourceRequest = null;
    let cancelCloseMotion = () => {};
    let finishClose = null;
    let photoLayoutRect = null;
    let cardLayoutRect = null;
    let cardViewport = '';
    let photoViewport = null;
    let photoLayoutRatio = '';
    const viewportSignature = () => `${window.innerWidth},${window.innerHeight},${readScale().scale()}`;
    const visibleSourceRect = () => {
      const source = opts.from;
      if (!source?.isConnected || !source.getClientRects?.().length) return null;
      const rect = source.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) return null;
      let left = 0, top = 0, right = window.innerWidth, bottom = window.innerHeight;
      for (let node = source; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return null;
        if (node === source) continue;
        const clipsX = /^(auto|scroll|hidden|clip)$/.test(style.overflowX || style.overflow);
        const clipsY = /^(auto|scroll|hidden|clip)$/.test(style.overflowY || style.overflow);
        if (!clipsX && !clipsY) continue;
        const clip = node.getBoundingClientRect();
        if (clipsX) { left = Math.max(left, clip.left); right = Math.min(right, clip.right); }
        if (clipsY) { top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom); }
      }
      // A clipped source cannot provide a continuous shared-element transition.
      if (rect.left < left - 1 || rect.top < top - 1 || rect.right > right + 1 || rect.bottom > bottom + 1) return null;
      return readScale().rect(source);
    };
    const sourceTransform = (source, target) => {
      const x = source.left + source.width / 2 - target.left - target.width / 2;
      const y = source.top + source.height / 2 - target.top - target.height / 2;
      return `translate(${x}px, ${y}px) scale(${source.width / target.width})`;
    };
    const noteInput = /** @type {HTMLTextAreaElement} */ (el.querySelector('.cz-note-input'));
    const noteStatus = /** @type {HTMLElement} */ (el.querySelector('.cz-note-status'));
    if (noteStatus && noteInput) noteStatus.dataset.feedbackState = opts.notePending ? 'failure' : noteInput.value ? 'success' : 'neutral';
    /** @param {string} message @param {string} state */
    const showNoteStatus = (message, state) => {
      if (!noteStatus) return;
      noteStatus.textContent = translateGameText(message);
      noteStatus.dataset.feedbackState = state;
    };
    const saveNote = () => {
      if (!noteNeedsSave || !noteInput || typeof opts.onNoteSave !== 'function') return;
      const saved = opts.onNoteSave(noteInput.value);
      const result = saved && typeof saved === 'object' ? saved : null;
      const persisted = result ? result.ok === true && result.persisted === true : !!saved;
      noteNeedsSave = !persisted;
      const hasNote = !!noteInput.value.trim();
      if (result && !persisted) showNoteStatus(cardNoteStatus.pending, 'failure');
      else if (!hasNote) showNoteStatus(cardNoteStatus.empty, 'neutral');
      else if (persisted) showNoteStatus(cardNoteStatus.saved, 'success');
      else showNoteStatus(uiText('保存失败，请重试', 'Could not save. Try again.'), 'failure');
      // 存档章跟随真实内容（批次四：写空=章摘下，写了=章盖上）
      /** @type {HTMLElement} */ (el.querySelector('.cz-note'))?.classList.toggle('has', persisted && hasNote);
    };
    if (noteInput) {
      noteInput.addEventListener('input', () => {
        noteNeedsSave = true;
        showNoteStatus(uiText('保存中…', 'Saving…'), 'waiting');
        clearTimeout(noteSaveTimer);
        noteSaveTimer = setTimeout(saveNote, 240);
      });
      noteInput.addEventListener('blur', () => { clearTimeout(noteSaveTimer); saveNote(); });
    }
    const close = (immediate = false) => {
      releaseOwner();
      if (document.getElementById('cardZoom') === el) document.body.classList.remove('zoom-open');
      releasePhotoSource(photoSourceRequest);
      photoSourceRequest = null;
      if (closed) {
        if (immediate && !removed) {
          clearTimeout(enterTimer);
          clearTimeout(photoSourceTimer);
          cancelCloseMotion();
          removed = true;
          el.remove();
          restoreSource();
        }
        return;
      }
      clearTimeout(noteSaveTimer);
      clearTimeout(enterTimer);
      clearTimeout(photoSourceTimer);
      clearTimeout(negTimer);
      el.classList.remove('cz-neg');
      saveNote();
      closed = true;
      el.inert = true;
      if (photoMode && !immediate && !reducedMotion) {
        const photoPaper = /** @type {HTMLElement} */ (el.querySelector('.cz-photo-paper'));
        const viewportUnchanged = photoViewport
          && photoViewport.width === window.innerWidth
          && photoViewport.height === window.innerHeight
          && photoViewport.scale === readScale().scale();
        const sourceRect = viewportUnchanged ? visibleSourceRect() : null;
        const ratioChanged = photoLayoutRatio !== el.style.getPropertyValue('--cz-photo-ratio');
        const targetRect = sourceRect && ratioChanged
          ? (photoPaper && !el.classList.contains('cz-photo-flipping') ? readScale().rect(photoPaper) : null)
          : photoLayoutRect;
        el.style.setProperty('--cz-photo-motion-ms', `${photoCloseMs}ms`);
        el.classList.remove('cz-photo-entering');
        el.classList.add('cz-photo-closing');
        if (photoPaper) {
          if (sourceRect && targetRect?.width > 0) {
            el.style.setProperty('--cz-photo-to-transform', sourceTransform(sourceRect, targetRect));
            el.classList.add('cz-photo-closing-to-source');
          } else {
            el.classList.add('cz-photo-closing-fallback');
          }
        } else {
          el.classList.add('cz-photo-closing-fallback');
        }
        finishClose = () => {
          if (removed) return;
          removed = true;
          cancelCloseMotion();
          el.remove();
          restoreSource();
        };
        cancelCloseMotion = completeSurfaceMotion(photoPaper, finishClose, {
          event:'transitionend', name:'transform', duration:photoCloseMs,
        });
        return;
      }
      const cardEl = /** @type {HTMLElement} */ (el.querySelector(photoMode ? '.cz-photo-image' : '.cz-card'));
      const sourceRect = !immediate && cardLayoutRect && cardViewport === viewportSignature()
        && sourceCurrent() && host._overlayRevision === sourceRevision && !reduceMotion() ? visibleSourceRect() : null;
      const returnsToSource = cardEl && sourceRect?.width > 0;
      if (cardEl) {
        if (returnsToSource) {
          cardEl.style.animation = 'none';
          cardEl.style.transitionDuration = `${motionTiming.zoomExit}ms`;
          cardEl.style.transform = sourceTransform(sourceRect, cardLayoutRect);
          cardEl.style.opacity = '0';
        } else {
          cardEl.classList.remove('cz-flip');
          cardEl.style.transform = '';
          cardEl.style.opacity = '';
        }
      }
      finishClose = () => {
        if (removed) return;
        removed = true;
        cancelCloseMotion();
        el.remove();
        restoreSource();
      };
      el.classList.add('cz-out');
      cancelCloseMotion = completeSurfaceMotion(cardEl || el, finishClose, {
        event:returnsToSource ? 'transitionend' : 'animationend',
        name:returnsToSource ? 'transform' : 'czOut', duration:motionTiming.zoomExit, immediate:immediate || reducedMotion,
      });
    };
    el._closeCardZoom = close;
    el._refreshCardZoomBrowse = refreshBrowse;
    // 特写挂在 body（overlay 之外），footer 按钮的 data-act 走不到 ovBody 的全局委托；
    // 且不用 {once:true}：点按钮会白白消费掉监听，之后（含 bagZoomRemove 的模拟 backdrop
    // 点击）再也关不掉 → 整页卡死（2026-09-07 老板实测）。故监听常驻：非按钮区域总能收回，
    // footer 按钮（如「移出背包」）在本层直接分发。
    el.addEventListener('click', (e) => {
      if (closed || !(e.target instanceof Element)) return;
      const reference = /** @type {HTMLElement} */ (e.target.closest('[data-card-reference]'));
      if (reference) {
        e.preventDefault(); e.stopPropagation();
        if (closed || opts.canNavigate?.() === false) return;
        const target = descriptionRenderer.getCard(reference.dataset.cardReference);
        if (!target) return;
        const parentOptions = { ...opts, descriptionRenderer };
        delete parentOptions.referenceTrail;
        const targetOptions = opts.createReferenceOptions?.(target) || {};
        host.showCardZoom(target, {
          presentation: opts.presentation, photoMotion: opts.photoMotion, ...targetOptions,
          descriptionRenderer, createReferenceOptions: opts.createReferenceOptions,
          referenceTrail: [...referenceTrail, { card, options: parentOptions }].slice(-16),
          returnFocus: previousFocus,
        });
        return;
      }
      if (e.target.closest('.cz-close')) { close(); return; }
      const btn = /** @type {HTMLElement} */ (e.target.closest('.cz-foot [data-act]'));
      if (btn) {
        if (!sourceCurrent()) { close(); return; }
        invokeUiAction(host, btn, { allowBase:false });
        return;
      }
      if (photoMode) {
        // Layout gaps, info-panel padding and the hint are outside the photo too.
        // Keep the photo and editable/interactive content usable.
        if (!e.target.closest('.cz-photo-paper,.cz-note,button,input,textarea,select,a,[data-term]')) close();
        return;
      }
      if (e.target.closest('.cz-note, .inventory-zoom-info, .cz-list-nav')) return;
      close();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && (e.isComposing || e.keyCode === 229)) {
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (!photoMode && !e.isComposing && !e.ctrlKey && !e.altKey && !e.metaKey
        && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target instanceof Element
        && !e.target.closest('input,textarea,[contenteditable="true"]')) {
        const snapshot = readBrowse();
        if (snapshot.items.length > 1) {
          e.preventDefault(); e.stopPropagation(); browse(e.key === 'ArrowLeft' ? -1 : 1, snapshot); return;
        }
      }
    }, true);
    const exhibitionSource = exhibitionMotion && !reducedMotion ? visibleSourceRect() : null;
    if (opts.presentation === 'inventory') mountInventoryZoom(el, card, { description:opts.inventoryDescription });
    document.body.appendChild(el);
    releaseOwner = registerScreenOwner({ root:el, priority:50, onBack:() => close(),
      onTab:event => trapDialogTab(event, el) });
    if (photoMode) {
      const image = /** @type {HTMLImageElement} */ (el.querySelector('.cz-photo-image img'));
      const syncImageRatio = () => {
        if (el.isConnected && !closed && image?.naturalHeight > 0) {
          el.style.setProperty('--cz-photo-ratio', String(image.naturalWidth / image.naturalHeight));
        }
      };
      image?.addEventListener('load', syncImageRatio);
      syncImageRatio();
    }
    if (photoFullSrc) {
      photoSourceTimer = setTimeout(() => {
        const visibleImage = /** @type {HTMLImageElement} */ (el.querySelector('.cz-photo-image img'));
        if (!visibleImage || !el.isConnected || closed || visibleImage.src === new URL(photoFullSrc, document.baseURI).href) return;
        photoSourceRequest = loadPhotoSource(el, photoFullSrc, visibleImage);
      }, reducedMotion ? 0 : photoEnterMs);
    }
    // 大图显式解码，防 IAB 合成黑窗（同池页首屏/战斗手牌修法；2026-09-20 走查实锤特写黑窗）
    if (!readyPhotoSrc) readArt()?.decodeIn?.(el);
    // 彩蛋：长按大图 600ms「看底片」（挂 cz-neg，负片样式 scoped 在照相馆入口），松开恢复
    const zoomCard = el.querySelector(photoMode ? '.cz-photo-image' : '.cz-card');
    const clearNeg = () => { clearTimeout(negTimer); el.classList.remove('cz-neg'); };
    zoomCard?.addEventListener('pointerdown', () => {
      clearTimeout(negTimer);
      negTimer = setTimeout(() => el.classList.add('cz-neg'), 600);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
      zoomCard?.addEventListener(ev, clearNeg));
    const focusTarget = /** @type {HTMLElement} */ (el.querySelector('.cz-close')) ?? el;
    focusTarget.focus({ preventScroll: true });
    const photoPaper = photoMode ? /** @type {HTMLElement} */ (el.querySelector('.cz-photo-paper')) : null;
    if (photoPaper && exhibitionSource) {
      photoLayoutRect = readScale().rect(photoPaper);
      photoLayoutRatio = el.style.getPropertyValue('--cz-photo-ratio');
      photoViewport = { width: window.innerWidth, height: window.innerHeight, scale: readScale().scale() };
      if (photoLayoutRect.width > 0) {
        el.style.setProperty('--cz-photo-from-transform', sourceTransform(exhibitionSource, photoLayoutRect));
      }
    } else if (photoPaper && !exhibitionMotion) {
      // Measure the final paper box without its entrance transform; keep this natural rect
      // for reverse FLIP even when the user closes before the entrance finishes.
      const wasEntering = el.classList.contains('cz-photo-entering');
      const oldTransition = photoPaper.style.transition;
      photoPaper.style.transition = 'none';
      if (wasEntering) el.classList.remove('cz-photo-entering');
      photoLayoutRect = readScale().rect(photoPaper);
      photoLayoutRatio = el.style.getPropertyValue('--cz-photo-ratio');
      photoViewport = { width: window.innerWidth, height: window.innerHeight, scale: readScale().scale() };
      if (wasEntering) el.classList.add('cz-photo-entering');
      void photoPaper.offsetWidth;
      photoPaper.style.transition = oldTransition;
    }
    // FLIP 起点终点都取布局口径（UiScale.rect）：dx/dy 喂 transform（布局值），zoom≠1 才不错位
    const fromR = photoMode
      ? (exhibitionMotion ? null : visibleSourceRect())
      : opts.from && (opts.from.getBoundingClientRect ? readScale().rect(opts.from) : opts.from);
    if (photoMode) {
      if (fromR?.width > 0 && photoLayoutRect?.width > 0 && !reducedMotion) {
        // Commit the source pose without a transition before transitioning to the final pose.
        // Otherwise changing the source CSS variable starts a competing transition from .92.
        const previousTransition = photoPaper.style.transition;
        photoPaper.style.transition = 'none';
        el.style.setProperty('--cz-photo-from-transform', sourceTransform(fromR, photoLayoutRect));
        el.classList.add('cz-photo-flipping');
        void photoPaper.offsetWidth;
        photoPaper.style.transition = previousTransition;
        el.classList.remove('cz-photo-entering');
        enterTimer = setTimeout(() => el.classList.remove('cz-photo-flipping'), photoEnterMs + 20);
      } else {
        el.classList.add(reducedMotion ? 'cz-photo-reduced' : 'cz-photo-flipping');
        if (!exhibitionMotion) void photoPaper?.offsetWidth;
        el.classList.remove('cz-photo-entering');
        if (!reducedMotion) enterTimer = setTimeout(() => el.classList.remove('cz-photo-flipping'), photoEnterMs + 20);
      }
    } else if (fromR?.width > 0 && !reduceMotion()) {
      const cardEl = /** @type {HTMLElement} */ (el.querySelector('.cz-card'));
      cardEl.classList.add('cz-flip');
      const toR = readScale().rect(cardEl);
      if (toR.width > 0) {
        // FLIP：先摆到来源卡位置与等比尺寸（中心对齐），下一帧过渡到居中位。
        // 起步带低透明度 + 缓和曲线（.22,.61）：观感是"卡从原位浮现长大"，
        // 快曲线会让卡像从屏幕外冲进来（2026-09-12 老板复验反馈）。
        cardLayoutRect = toR;
        cardViewport = viewportSignature();
        cardEl.style.transitionProperty = 'none';
        cardEl.style.transform = sourceTransform(fromR, toR);
        cardEl.style.opacity = '0.25';
        // 强制 reflow 落定初态再清空即触发过渡——不能用双 rAF：后台窗口 rAF
        // 停转会永远冻在起点（2026-09-12 实测），reflow 同步触发无此依赖。
        void cardEl.offsetWidth;
        cardEl.style.transitionProperty = '';
        cardEl.style.transform = '';
        cardEl.style.opacity = '';
      } else cardEl.classList.remove('cz-flip');
    }
    readSound().sfx('hover');
    return el;
  } };
}
