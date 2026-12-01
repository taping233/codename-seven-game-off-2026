/* 选角叶页面：仅由 class-choice 轻门面在用户请求时装载，共用 session / Base 单例。 */
import { classChoiceHTML, classPoolFilterHTML, classPoolPagerHTML, classPoolPreviewHTML, classPoolGridHTML, classPoolHTML, classChoiceRetryHTML } from '../ui/class-choice-view.js';
import { createClassChoiceInteractions } from '../ui/class-choice-interactions.js';
import { CHARACTERS, characterFor, characterName } from '../core/characters.js';
import { getLingangMapLayout } from '../core/lingang-map-data.js';
import { beginLingangMapPrelude, currentLingangMapPrelude } from '../ui/lingang-map-entry-prelude.js';
import { esc } from '../core/shared.js';
import { MAP, game, getActiveSlot, exitToTitle, saveGame } from './game.session.js';
import { slamSkillFor } from '../battle/bag/battle.slam-skill.js';
import { createEntrySupply } from './node-reward-state.js';
import { createCharacterViewMotion } from '../ui/character-view-motion.js';
import { captureOverlayReturnState, restoreOverlayReturnState } from '../ui/overlay-return-state.js';
import { captureOverlayPage } from '../ui/overlay-page.js';
import { Sfx } from '../hub/game.cardslib.js';
import { captureBattleContext, ensureBattleReady } from '../battle/battle-loader.js';
import { preloadAllNodeShellBgs, showRunTransition } from './game.run.scenes.js';
import { saveRunCheckpoint } from '../core/run-checkpoint.js';
import { createOperationNotice } from '../ui/operation-notice.js';
import { holdHubOperationControls } from '../hub/hub.presentation.js';
import { whenPageLoadingEnds } from '../ui/page-loading.js';

export function openClassChoice(options = {}) {
  const SDT = window.SDT;
  const UI = SDT.UI;
  const characterMotion = createCharacterViewMotion({ isCurrent:() => visible() });
  const choiceContext = captureBattleContext(game, getActiveSlot);
  const originalClass = game.myClass;
  let choiceRoot = null;
  const current = () => choiceContext() && game.myClass === originalClass && (!options.isCurrent || options.isCurrent());
  const choiceVisible = () => choiceRoot?.isConnected && !document.getElementById('overlay')?.hidden &&
    !document.getElementById('overlay')?.classList.contains('closing') &&
    document.querySelector('#overlay .cls2-page, #overlay .cls-pool-page') === choiceRoot;
  const visible = () => current() && choiceVisible();
  const act = (name, handler) => UI.act(name, data => {
    if (!visible() || name !== 'pickClass' && (confirmationStarted || confirmationPending || selectionPending)) return false;
    return handler(data);
  });
  const onCancel = typeof options.onCancel === 'function' ? options.onCancel : null;
  const onSelect = typeof options.onSelect === 'function' ? options.onSelect : null;
  const recoveryCharacter = options.recoveringRun && !game.myClass && game.departureCharacterId ? characterFor(game.departureCharacterId) : null;
  const confirmLabel = onSelect ? '下一步：选择卡牌' : recoveryCharacter ? '继续本次出征' : '出发';
  const beforeConfirm = typeof options.beforeConfirm === 'function' ? options.beforeConfirm : null;
  // Decorative node backgrounds and the battle runtime do not belong to the
  // character page's first paint. Keep warming them while that page stays open.
  const warm = () => {
    if (!visible() || document.hidden) return;
    preloadAllNodeShellBgs();
    return ensureBattleReady().catch(error => console.warn('[battle-loader] 选角页后台预取失败', error));
  };
  void whenPageLoadingEnds().then(opened => {
    if (opened === false || !visible()) return;
    if (globalThis.scheduler?.postTask) return globalThis.scheduler.postTask(warm, { priority: 'background' });
    if (typeof requestIdleCallback === 'function') requestIdleCallback(warm, { timeout: 3000 });
    else setTimeout(warm, 500);
  }).catch(() => {});
  const picks = (recoveryCharacter ? [recoveryCharacter] : CHARACTERS).map(c => c.rulesetId).filter(cl => SDT.Cards.classPool(cl).length);
  if (!picks.length) return false;
  game.state = 'modal';
  // 只把合法的已有角色作为初始选择；没有旧选择时同步选中第一名角色，
  // 避免舞台已经显示角色但提交值仍为空（预览与实际状态分离的误导）。
  const previous = recoveryCharacter || characterFor(options.initialCharacter || game.characterId || game.myClass);
  let sel = previous && picks.includes(previous.rulesetId) ? previous.rulesetId : picks[0];
  let confirmationStarted = false;
  let confirmationPending = false;
  let selectionPending = false;
  let entryPresented = false;
  let confirmation = null;
  let departurePending = null;
  let selectionGeneration = 0;
  const confirmationNotice = createOperationNotice();
  let view = 'select'; // 'select' 主选角页 | 'pool' 二级卡池页
  const poolCount = cl => SDT.Cards.classPool(cl).length;
  const interactions = createClassChoiceInteractions({
    getRoot:() => choiceRoot, isCurrent:() => visible(),
    getCard:index => (SDT.Cards.classPool(sel) || [])[index],
    renderPreviewHTML:card => classPoolPreviewHTML({ card, Cards:SDT.Cards }),
    richHTML:html => SDT.Icons?.rich ? SDT.Icons.rich(html) : html,
    previewMotion:preview => characterMotion.preview(preview),
    swapPortrait:(...args) => characterMotion.swapPortrait(...args),
    decodeIn:preview => { if (SDT.Art && SDT.Art.decodeIn) SDT.Art.decodeIn(preview); },
    tick:() => Sfx.tick(),
  });
  // 主选角页（2026-09-06 留言重做，排版参考杀戮尖塔 2 选人界面）：
  // 选中角色大幅立绘居右撑满，左侧信息面板（名字/职业/熟练度），
  // 底部全角色头像条，左下角红色返回键、右下角大确认键；卡池收进二级页
  const render = (local = false, direction = 1) => {
    if (view === 'pool') return renderPool();
    const displaySel = sel || picks[0];
    const story = characterFor(displaySel);
    const lv = displaySel ? SDT.Meta.classLv(displaySel) : 0;
    // 熟练度进度（真实存档数据）：xp / 升级所需，满级显示 MAX
    const xp = displaySel ? SDT.Meta.classXP(displaySel) : 0;
    const maxed = !!displaySel && lv >= SDT.Meta.LEVEL_MAX;
    const need = maxed ? 0 : (lv ? SDT.Meta.xpForNext(lv) : 0);
    const clsPct = maxed ? 100 : need ? Math.min(100, Math.round(xp / need * 100)) : 0;
    const skill = slamSkillFor(displaySel);
    const petHp = SDT.Base?.carriedPet?.()?.effect?.maxHp || 0;
    const hp = Number.isFinite(MAP.rules.playerMaxHp) ? MAP.rules.playerMaxHp + petHp + Math.max(0, lv - 1) : '—';
    const roster = picks.map(cl => ({ cl, c: characterFor(cl) }));
    const content = classChoiceHTML({ displaySel, sel, story, lv, xp, maxed, need, clsPct, skill, hp,
      baseAttack:MAP.rules.playerAtk, roster, onCancel:!!onCancel, onSelect:!!onSelect, confirmLabel,
      poolCount:poolCount(displaySel), perkText:SDT.Meta.perkText(lv),
      noticeHTML:confirmationNotice.html({ keepEmpty:true }), Art:SDT.Art });
    if (!interactions.refreshSelection({ local, content, selectedClass:sel, direction })) {
      UI.showOverlay('', content, 'page');
      choiceRoot = document.querySelector('#overlay .cls2-page');
      characterMotion.enter();
    }
  };
  // 二级页：角色卡冬日档案索引，保留实际卡面、左侧详情预览、分页与点击放大。
  let poolPage = 0;
  let poolFilter = 'all';
  let poolBrowse = null;
  let poolWarmRequest = 0;
  const rememberPoolBrowse = () => {
    if (view !== 'pool' || !choiceRoot?.matches('.cls-pool-page')) return;
    const index = Number(choiceRoot.querySelector('#poolPreview')?.getAttribute('data-card-index'));
    poolBrowse = { role:sel, page:poolPage, filter:poolFilter,
      selectedId:choiceRoot.querySelector('#poolPreview')?.getAttribute('data-card-id') || SDT.Cards.classPool(sel)[index]?.id,
      presentation:captureOverlayReturnState(choiceRoot),
    };
  };
  const POOL_PAGE_MAX = 10;
  // 尾页均衡（2026-09-20 P0）：固定 10 会切出 10+4/10+7 的孤页——size = ceil(总数 / ceil(总数/10))，
  // 14 张→7+7、17 张→9+8，两页行数接近满格
  const poolPageSize = (pool) => {
    const total = pool.length;
    const totalPages = Math.max(1, Math.ceil(total / POOL_PAGE_MAX));
    return Math.max(1, Math.ceil(total / totalPages));
  };
  // 分页条（2026-09-12 留言 #9/#10：原挂网格末尾会溢出浅色区压进深色底，且被页脚盖住点不了；
  // 现由页脚承载，与「返回选角/确认」同排，renderPoolGrid 翻页时同步刷新）
  const readPoolPage = (pool, requestedPage) => {
    const filtered = pool.map((card, index) => ({ card, index }))
      .filter(({ card }) => poolFilter === 'all' || (card.type || '未分类') === poolFilter);
    const size = poolPageSize(filtered);
    const totalPages = Math.max(1, Math.ceil(filtered.length / size));
    const page = Math.min(requestedPage, totalPages - 1);
    return { page, totalPages, count: filtered.length, cards: filtered.slice(page * size, (page + 1) * size),
      nextCards: filtered.slice((page + 1) * size, (page + 2) * size) };
  };
  const warmNextPoolPage = (cards) => {
    const request = ++poolWarmRequest;
    const root = choiceRoot;
    const art = SDT.Art;
    if (!cards.length || !art?.warm) return;
    const prepare = () => {
      if (request !== poolWarmRequest || choiceRoot !== root || !visible() || document.hidden) return;
      const urls = [];
      for (const { card } of cards) {
        const match = /src="([^"]+)"/.exec(art.cardIcon?.(card) || '');
        if (match) urls.push(match[1]);
      }
      if (urls.length) art.warm(urls);
    };
    // 可见页先解码。翻页、换筛选或离开时，旧空闲任务不再送图进解码池。
    if (typeof requestIdleCallback === 'function') requestIdleCallback(prepare);
    else setTimeout(prepare, 80);
  };
  // 翻页/重进只重绘卡格区与页脚分页状态（整页 showOverlay 会重置预览栏）
  const renderPoolGrid = (requestedPage = poolPage) => {
    const pool = SDT.Cards.classPool(sel);
    const { page, totalPages, count, cards, nextCards } = readPoolPage(pool, requestedPage);
    if (requestedPage > poolPage && page <= poolPage) return;
    poolPage = page;
    const previewSnapshot = interactions.capturePoolPreview();
    const selectedId = previewSnapshot.id || pool[previewSnapshot.index]?.id;
    interactions.refreshPoolSections({
      renderGridHTML:() => classPoolGridHTML({ cards, sel, Cards:SDT.Cards }),
      renderFilterHTML:() => classPoolFilterHTML({ pool, poolFilter }),
      renderPagerHTML:() => classPoolPagerHTML({ poolPage, totalPages, count }),
    });
    const selected = cards.find(entry => entry.card.id === selectedId) || cards[0];
    interactions.finishPoolRefresh({ previewSnapshot, selectedEntry:selected, selectedId, count });
    SDT.Art?.decodeIn?.(choiceRoot);
    warmNextPoolPage(nextCards);
  };
  const renderPool = () => {
    const saved = poolBrowse?.role === sel ? poolBrowse : null;
    poolPage = saved?.page || 0;
    poolFilter = saved?.filter || 'all';
    const pool = SDT.Cards.classPool(sel);
    const { page, totalPages, count, cards, nextCards } = readPoolPage(pool, poolPage);
    poolPage = page;
    const previewCard = cards.find(entry => entry.card.id === saved?.selectedId)?.card || cards[0]?.card;
    const previewIndex = previewCard ? pool.findIndex(card => card.id === previewCard.id) : -1;
    const story = characterFor(sel);
    UI.showOverlay('', classPoolHTML({ onCancel:!!onCancel, story, name:characterName(sel), poolCount:pool.length,
      filteredCount:count, previewIndex, previewCard, confirmLabel,
      previewHTML:classPoolPreviewHTML({ card:previewCard, Cards:SDT.Cards }),
      filterHTML:classPoolFilterHTML({ pool, poolFilter }), gridHTML:classPoolGridHTML({ cards, sel, Cards:SDT.Cards }),
      pagerHTML:classPoolPagerHTML({ poolPage, totalPages, count }) }), 'page');
    choiceRoot = document.querySelector('#overlay .cls-pool-page');
    interactions.markPreview(previewIndex);
    characterMotion.enter();
    interactions.bindFocusPreview();
    if (saved) restoreOverlayReturnState(choiceRoot, saved.presentation);
    SDT.Art?.decodeIn?.(choiceRoot);   // 首屏卡面显式解码，防 IAB 合成黑窗
    warmNextPoolPage(nextCards);
  };
  UI._hoverHandler = interactions.handleHover;
  act('poolZoom', (d) => {
    const list = sel ? SDT.Cards.classPool(sel) : [];
    const c = list[Number(d.i)];
    if (c) {
      UI.showCardZoom(c);
      interactions.fitDescriptions();
    }
  });
  act('poolPrev', () => { if (poolPage > 0) renderPoolGrid(poolPage - 1); });
  act('poolNext', () => renderPoolGrid(poolPage + 1));
  act('poolFilter', (d) => {
    if (d.filter === poolFilter) return;
    poolFilter = d.filter || 'all';
    poolPage = 0;
    renderPoolGrid();
  });
  act('selClass', (d) => {
    if (!picks.includes(d.cls) || confirmationStarted) return;
    characterMotion.cancelPage();
    if (d.cls === sel) return;
    const direction = picks.indexOf(d.cls) >= picks.indexOf(sel) ? 1 : -1;
    poolBrowse = null;
    sel = d.cls;
    selectionGeneration++;
    SDT.Sound.sfx('characterSelect');
    render(true, direction);
  });
  act('clsPool', () => {
    if (!sel) return;
    return characterMotion.page(() => {
      view = 'pool';
      Sfx.tick();
      render();
    });
  });
  act('clsBack', () => {
    rememberPoolBrowse();
    return characterMotion.page(() => {
      view = 'select';
      Sfx.tick();
      render();
    });
  });
  act('clsSkin', (d) => {   // 皮肤切换（2026-09-19）：只换选人页大立绘，会话内记忆不入存档
    if (SDT.Art.getSkin(d.cls) === d.skin) return;
    SDT.Art.setSkin(d.cls, d.skin);
    interactions.refreshSkinPortrait({ cls:d.cls, skin:d.skin,
      renderArtHTML:() => SDT.Art.classFullArt(d.cls),
      readCharacterId:() => characterFor(d.cls)?.id || '',
    });
    Sfx.tick();
  });
  act('cls2Quit', () => {   // 基地选角按入口回流；独立进入时回标题
    if (onCancel) { onCancel(); return; }
    // 迭代评审 09-20 客户端岗：setTimeout(240) 时序补丁退役——exitToTitle 现在自带
    // immediate 同步关层，淡出窗口竞态在 ui.js 层根治
    exitToTitle();
  });
  const confirmClass = async (cl, generation = selectionGeneration) => {
    if (confirmationPending || entryPresented) return false;
    if (generation !== selectionGeneration || cl !== sel) return false;
    if (confirmation ? !ownsConfirmationPage() : departurePending ? !ownsPendingDeparturePage() : !current()) return false;
    if (!confirmation && !departurePending && (onSelect ? options.isConfirmationCurrent && !options.isConfirmationCurrent() : !visible())) return false;
    const confirmationSlot = getActiveSlot();
    confirmationPending = true;
    /** @type {ReturnType<typeof showRunTransition>|null} */
    let heldTransition = null;
    let mapPrelude = null;
    try {
      if (!confirmation) {
        const confirmationBase = SDT.Base;
        if (departurePending) {
          const pending = departurePending;
          const release = holdHubOperationControls(pending.page.root?.querySelectorAll('[data-act="retryClassConfirmation"]') || []);
          let published;
          try {
            confirmationNotice.set('正在打开地图…');
            published = await pending.handle.retry();
          } finally { release(); }
          if (!ownsPendingDeparturePage()) return false;
          if (published !== true) { showPendingDepartureRetry(); return false; }
          confirmationNotice.clear();
        } else if (beforeConfirm) {
          const page = captureConfirmationPage();
          const baseSlot = confirmationBase?.slot;
          const baseGeneration = confirmationBase?._selectionGeneration;
          const result = await beforeConfirm();
          if (result?.status === 'departure-pending' && result.committed === true &&
            typeof result.retry === 'function' && typeof result.isCurrent === 'function') {
            departurePending = { handle:result, cl, generation, slot:confirmationSlot, base:confirmationBase,
              baseSlot, baseGeneration, page };
            confirmationStarted = true;
            if (ownsPendingDeparturePage()) showPendingDepartureRetry();
            return false;
          }
          if (result === false) return false;
        }
        // Deferred beforeConfirm owns newRun; its completed run is never created again on retry.
        if (getActiveSlot() !== confirmationSlot || SDT.Base !== confirmationBase || generation !== selectionGeneration || cl !== sel) return false;
        if (departurePending ? !ownsPendingDeparturePage() :
          (options.isCurrent && !options.isCurrent()) || (onSelect ? options.isConfirmationCurrent && !options.isConfirmationCurrent() : !visible())) return false;
        confirmation = { cl, current:captureBattleContext(game, getActiveSlot), base:confirmationBase,
          slot:confirmationSlot, baseSlot:confirmationBase?.slot, baseGeneration:confirmationBase?._selectionGeneration,
          generation, departureHandle:departurePending?.handle, page:captureConfirmationPage(),
          prepared:false, saved:false, transitioned:false, entrySaved:false };
      }
      if (!confirmation.prepared) {
        // 恢复句柄已完成基地教学处理；这里只承担普通入口的教学标记。
        if (!confirmation.departureHandle && !SDT.Base?.data?.ammoTaught) {
          const marked = await saveRunCheckpoint(() => SDT.Base?.markAmmoTaught?.());
          if (!ownsConfirmationPage() || (onSelect && options.isConfirmationCurrent && !options.isConfirmationCurrent())) return false;
          if (!marked && confirmationSlot != null) UI.log('[[icon:cross]] 教学标记尚未保存，请重试保存', 'warn');
        }
        const card = SDT.Cards.randomClassCard(cl);
        // 开局两张职业卡只抽取一次，保存失败后沿用同一份入城补给。
        let card2 = SDT.Cards.randomClassCard(cl);
        for (let i = 0; i < 8 && card2 && card && card2.id === card.id; i++) card2 = SDT.Cards.randomClassCard(cl);
        const supply = createEntrySupply(game, [card, card2]);
        const lv = SDT.Meta.classLv(cl);
        const bonus = lv > 1 ? (lv - 1) * 1 : 0;
        game.myClass = cl;
        game.characterId = characterFor(cl).id;
        game.departureCharacterId = null;
        game.classCard = null;
        game.maxHp += bonus; game.hp += bonus;
        game.entrySupply = supply;
        confirmation.prepared = true;
        confirmationStarted = true;
        UI.log(`[[icon:medal]] 本局角色：<b>${esc(characterName(cl))}</b>`, 'ok');
        // 熟练度加成：每级（Lv.1 起）生命上限 +1（2026-09-09 需求 #5），立即生效
        if (lv > 1) {
          UI.log(`[[icon:medal]] ${esc(characterName(cl))} 熟练度 <b>Lv.${lv}</b>：生命上限 +${bonus}（${game.maxHp}）`, 'ok');
        }
      }
      if (!confirmation.saved) {
        const saved = await saveRunCheckpoint(saveGame);
        if (!ownsConfirmationPage()) return false;
        if (!saved) { showConfirmationRetry('人物与初始职业卡已保留，出征进度尚未保存；请重试保存后出发。'); return false; }
        confirmation.saved = true;
      }
      const prepareLingang = game.runActive && !game.battleActive && !!getLingangMapLayout(game)
        && typeof SDT.Renderer?.prepare === 'function';
      if (!confirmation.transitioned) {
        // 2026-09-07 留言：选人进局要有过渡动画——复用节点过场（大门场景 + 角色名揭晓）；
        // 启程文案按人物区分（对应各自 tag 的语气）
        const START_LINES = {
          wu: '刀锋出鞘，踏雪先行',
          changwuyu: '契约既成，答案待启',
          baita: '口袋里的星图，亮了',
          heixiang: '最后一道防线，就位',
          xingyue: '灯已点亮，照归途',
        };
        const startLine = START_LINES[characterFor(cl).id] || '整备完毕，探索开始';
        if (prepareLingang) {
          mapPrelude = currentLingangMapPrelude() ||
            beginLingangMapPrelude({ isCurrent:() => confirmation?.current() && confirmationOwnerCurrent() });
          if (mapPrelude && !await mapPrelude.paper(game.layerIdx)) return false;
          if (!ownsConfirmationPage()) return false;
        }
        const transition = showRunTransition({
          tone: 'door', asset: 'scene-door-bg', eyebrow: 'EXPEDITION START',
          title: characterName(cl), detail: startLine, duration: 1600,
          prepare: () => SDT.Renderer?.warm?.(),
          presentation: 'city-cut',
          scene: 'departure',
          holdVisual: prepareLingang,
          resumeVisual: !!mapPrelude,
        });
        if (prepareLingang) heldTransition = transition;
        confirmation.page = captureConfirmationPage();
        const completed = await transition;
        if (!confirmation.current() || !transition.isCurrent() || !confirmationOwnerCurrent()) return false;
        if (completed === false) {
          if (ownsConfirmationPage()) showConfirmationRetry('出发演出尚未完成，人物与初始职业卡已保留，请继续出发。');
          return false;
        }
        // 持帧过场仍拥有原遮层。普通过场只认自己关闭后的空页面。
        if (heldTransition ? !ownsConfirmationPage() : !closedConfirmationPage(confirmation.page)) return false;
        confirmation.transitioned = true;
        confirmation.page = captureConfirmationPage();
      }
      // 地图在最终保存完成后开放；存档不持久化临时页面状态。
      game.state = 'modal';
      if (!confirmation.entrySaved) {
        const saved = await saveRunCheckpoint(saveGame);
        if (!ownsConfirmationPage()) return false;
        if (!saved) { showConfirmationRetry('出征已准备完成，进度尚未保存；请重试保存后继续探索。'); return false; }
        confirmation.entrySaved = true;
      }
      if (prepareLingang) {
        const current = () => ownsConfirmationPage() && !game.battleActive && game.state === 'modal';
        const prepared = await SDT.Renderer.prepare(game, current,
          mapPrelude ? { resumeEntry:true, replayEntry:true } : undefined);
        if (!current()) return false;
        if (prepared === false) { showConfirmationRetry('出征已保存，地图尚未准备完成；请重试继续探索。'); return false; }
      }
      if (heldTransition) {
        const page = confirmation.page;
        await heldTransition.release(mapPrelude ? { immediate:true } : undefined);
        if (!confirmation.current() || !confirmationOwnerCurrent() || game.battleActive ||
          game.state !== 'modal' || !closedConfirmationPage(page)) return false;
        heldTransition = null;
      } else UI.hideOverlay();
      entryPresented = true;
      confirmationNotice.clear();
      game.state = 'idle';
      UI.refresh(game);
      await mapPrelude?.unveil();
      return true;
    } catch (error) {
      console.warn('[选角] 确认未完成，保留当前进度。', error);
      if (confirmation && ownsConfirmationPage()) showConfirmationRetry('出发尚未完成，已完成的人物与补给进度保留，请重试。');
      else if (departurePending && ownsPendingDeparturePage()) showPendingDepartureRetry();
      else if (!confirmation && visible()) confirmationNotice.set('人物确认尚未完成，当前选择已保留，请重试。', 'warn');
      return false;
    } finally {
      try {
        mapPrelude?.dispose();
        if (heldTransition) await heldTransition.release({ immediate:true });
      }
      finally { confirmationPending = false; }
    }
  };
  const captureConfirmationPage = () => captureOverlayPage(UI);
  const closedConfirmationPage = page => page.matches({ includeRoot:false, includeRevision:false })
    && page.overlay?.hidden && !page.body?.firstElementChild
    && (!Number.isFinite(page.revision) || UI._overlayRevision === page.revision + 1);
  const ownsPage = page => !!page && page.matches() && page.overlay?.hidden === page.hidden &&
    !page.overlay?.classList.contains('closing');
  const ownsPendingDeparturePage = () => {
    const pending = departurePending;
    return !!pending && pending.handle.isCurrent() && pending.generation === selectionGeneration && pending.cl === sel &&
      getActiveSlot() === pending.slot && SDT.Base === pending.base && SDT.Base?.slot === pending.baseSlot &&
      SDT.Base?._selectionGeneration === pending.baseGeneration && ownsPage(pending.page);
  };
  const showPendingDepartureRetry = () => {
    if (!ownsPendingDeparturePage()) return;
    game.state = 'modal';
    confirmationNotice.set('远征已保存，地图尚未打开；请继续同一次出征。', 'warn');
    UI.showOverlay('', classChoiceRetryHTML({ title:'继续出征', noticeHTML:confirmationNotice.html(), buttonLabel:'重试打开地图' }), 'page');
    departurePending.page = captureConfirmationPage();
    UI.act('retryClassConfirmation', () => ownsPendingDeparturePage() && confirmClass(departurePending.cl, departurePending.generation));
    try { UI.refresh(game); }
    catch (error) { console.warn('[选角] 地图刷新未完成，保留继续出征页面。', error); }
  };
  const confirmationOwnerCurrent = () => !!confirmation && confirmation.generation === selectionGeneration && confirmation.cl === sel &&
    getActiveSlot() === confirmation.slot && SDT.Base === confirmation.base && SDT.Base?.slot === confirmation.baseSlot &&
    SDT.Base?._selectionGeneration === confirmation.baseGeneration &&
    (confirmation.departureHandle ? confirmation.departureHandle.isCurrent() : !options.isCurrent || options.isCurrent());
  const ownsConfirmationPage = () => {
    const page = confirmation?.page;
    return !!page && confirmation.current() && confirmationOwnerCurrent() && ownsPage(page);
  };
  const showConfirmationRetry = message => {
    if (!ownsConfirmationPage()) return;
    game.state = 'modal';
    confirmationNotice.set(message, 'warn');
    const buttonLabel = confirmation.entrySaved ? '重试打开地图'
      : confirmation.transitioned ? '重试保存并继续探索' : '重试保存并出发';
    UI.showOverlay('', classChoiceRetryHTML({ title:'继续出发', noticeHTML:confirmationNotice.html(), buttonLabel }), 'page');
    confirmation.page = captureConfirmationPage();
    UI.act('retryClassConfirmation', () => ownsConfirmationPage() && confirmClass(confirmation.cl, confirmation.generation));
    try { UI.refresh(game); }
    catch (error) { console.warn('[选角] 地图刷新未完成，保留出发重试页面。', error); }
  };
  act('pickClass', async () => {
    if (!sel || characterMotion.busy || selectionPending || confirmationPending || confirmationStarted) return false;
    const cl = sel;
    const generation = ++selectionGeneration;
    if (onSelect) {
      selectionPending = true;
      confirmationNotice.clear();
      try {
        const result = await onSelect(cl, () => confirmClass(cl, generation));
        if (result === false && visible()) confirmationNotice.set('整备页面尚未打开，当前人物选择已保留，请重试。', 'warn');
        return result !== false;
      } catch (error) {
        console.warn('[选角] 整备入口未完成。', error);
        if (visible()) confirmationNotice.set('整备页面尚未打开，当前人物选择已保留，请重试。', 'warn');
        return false;
      } finally { selectionPending = false; }
    }
    return confirmClass(cl, generation);
  });
  render();
  return true;
}
