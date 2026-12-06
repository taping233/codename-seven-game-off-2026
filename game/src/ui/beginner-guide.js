import { uiText } from './game-language.js';
import guideData from '../../data/beginner-guide.json';
import englishGuide from '../../data/beginner-guide.en.json';
import { linkedBackHTML } from './home-linked-interactions.js';
import { transitionRegion, cancelRegionTransition } from './region-transition.js';
import { waitPageVisual } from './page-visual-ready.js';
import { syncViewChildren } from './view-children-sync.js';
import { esc } from '../core/shared.js';
import { rect } from './ui-scale.js';
import { motionReduced, motionTiming, motionEasing } from './motion-presets.js';
import { trackLinkedAnimation } from './home-linked-interactions.js';

const pages = Array.isArray(guideData?.pages) ? guideData.pages : [];

function localizedPage(page) {
  const translation = uiText(null, englishGuide[page.id]);
  if (!translation) return page;
  return { ...page, ...translation,
    steps: page.steps.map((step, index) => ({ ...step, ...translation.steps[index] })),
  };
}

export function runGuideSwitchLabel(enabled) {
  return enabled ? uiText('局内引导 · 已开启', 'In-run Guidance · On') : uiText('局内引导 · 已关闭', 'In-run Guidance · Off');
}

function escapeHTML(value) {
  return esc(value ?? '');
}

function pageIndex(value) {
  const index = Number.parseInt(value, 10);
  return Number.isFinite(index) ? Math.max(0, Math.min(pages.length - 1, index)) : 0;
}

function imageReaderHTML(page) {
  return `<section class="bg-image-reader" role="dialog" aria-modal="true" aria-label="${escapeHTML(page.title)} · ${uiText('原图阅读', 'Full-size Image')}" hidden>
    <header><div><span class="bg-eyebrow">${uiText('原图阅读', 'Full-size Image')}</span><h3>${escapeHTML(page.caption)}</h3></div>
      <button type="button" class="bg-reader-close" data-act="guideImageClose" data-cancel="true">${uiText('关闭大图 ', 'Close Image ')}<kbd>Esc</kbd></button></header>
    <div class="bg-reader-scroll" tabindex="0" aria-label="${uiText('实机原图，可横向和纵向滚动', 'Gameplay screenshot, scrollable horizontally and vertically')}"><img data-guide-original="${escapeHTML(page.image)}" alt="${escapeHTML(page.caption)}" draggable="false"></div>
  </section>`;
}

export function beginnerGuidePageCount() { return pages.length; }

function guidePageHTML(page) {
  const steps = (Array.isArray(page.steps) ? page.steps : []).map((step, stepIndex) => `
    <li class="bg-step"><span class="bg-step-number">${stepIndex + 1}</span>
      <div><h3>${escapeHTML(step.title)}</h3><p>${escapeHTML(step.text)}</p></div>
    </li>`).join('');
  const markers = (page.steps || []).map((step, stepIndex) => step.point ?
    `<span class="bg-image-point" style="left:${Number(step.point[0])}%;top:${Number(step.point[1])}%" aria-hidden="true">${stepIndex + 1}</span>` : '').join('');
  const notes = (page.notes || []).map(note => `<div class="bg-note"><h4>${escapeHTML(note.title)}</h4><p>${escapeHTML(note.text)}</p></div>`).join('');
  const controls = (Array.isArray(page.controls) ? page.controls : []).map(control => `
    <span class="bg-control"><kbd>${escapeHTML(control.key)}</kbd><span>${escapeHTML(control.text)}</span></span>`).join('');

  return `<article class="bg-page" aria-label="${escapeHTML(page.title)}">
        <div class="bg-page-heading">
          <span class="bg-eyebrow">${escapeHTML(page.eyebrow)}</span>
          <h2>${escapeHTML(page.title)}</h2>
          <p class="bg-lead">${escapeHTML(page.lead)}</p>
        </div>
        <div class="bg-content">
          <figure class="bg-illustration">
            <div class="bg-image-frame"><div class="bg-shot"><img data-visual-critical src="${escapeHTML(page.image)}" alt="${escapeHTML(page.caption)}" draggable="false">${markers}</div></div>
            <figcaption><span><b>${uiText('实机界面示例', 'Gameplay Screenshot')}</b>${escapeHTML(page.caption)}</span><button type="button" data-act="guideImageOpen" class="bg-image-open" aria-haspopup="dialog">${uiText('查看大图 ↗', 'View Full Size ↗')}</button></figcaption>
            <div class="bg-image-key"><span class="bg-image-key-mark">1</span><span>${uiText('画面编号对应右侧说明', 'Numbered markers match the steps')}</span></div>
          </figure>
          <div class="bg-copy">
            <ol class="bg-steps">${steps}</ol>
            ${page.feature ? `<section class="bg-feature"><h3>${escapeHTML(page.feature.title)}</h3><p>${escapeHTML(page.feature.text)}</p></section>` : ''}
            <aside class="bg-tip"><span class="bg-tip-label">${uiText('要点', 'Tip')}</span><p>${escapeHTML(page.tip)}</p></aside>
            ${notes ? `<details class="bg-more"><summary>${escapeHTML(page.moreTitle || uiText('继续了解', 'Learn More'))}</summary>${notes}</details>` : ''}
            ${controls ? `<div class="bg-controls" aria-label="${uiText('本页操作提示', 'Controls for this chapter')}">${controls}</div>` : ''}
          </div>
        </div>
      </article>`;
}

function guidePagerHTML(index) {
  return `<footer class="bg-pager">
      <button class="bg-page-button" data-act="guidePrev" type="button"${index === 0 ? ' disabled' : ''} aria-label="${uiText('上一章', 'Previous Chapter')}">← <span class="ui-control-label">${uiText('上一章', 'Previous Chapter')}</span></button>
      <div class="bg-page-status"><span>${String(index + 1).padStart(2, '0')}</span><i></i><span>${String(pages.length).padStart(2, '0')}</span><small>${uiText('章节', 'Chapter')}</small></div>
      <button class="bg-page-button is-next" data-act="guideNext" type="button"${index === pages.length - 1 ? ' disabled' : ''} aria-label="${uiText('下一章', 'Next Chapter')}"><span class="ui-control-label">${uiText('下一章', 'Next Chapter')}</span> →</button>
    </footer>`;
}

export function beginnerGuideHTML(requestedIndex = 0, guideEnabled = null) {
  const index = pageIndex(requestedIndex);
  const page = pages[index] && localizedPage(pages[index]);
  if (!page) return `<main class="beginner-guide" aria-labelledby="beginnerGuideTitle"><header class="bg-head"><h1 id="beginnerGuideTitle">${uiText('生存指南', 'Survival Guide')}</h1>${linkedBackHTML('guideBack', uiText('返回', 'Back'), 'bg-back')}</header><p class="bg-empty">${uiText('指南内容暂不可用，请返回后重试。', 'The guide is unavailable. Go back and try again.')}</p></main>`;

  const nav = pages.map((original, itemIndex) => {
    const item = localizedPage(original);
    return `
    <button class="bg-nav-item${itemIndex === index ? ' is-current' : ''}" type="button"
      data-act="guidePage" data-page-index="${itemIndex}" aria-current="${itemIndex === index ? 'step' : 'false'}">
      <span class="bg-nav-number">${String(itemIndex + 1).padStart(2, '0')}</span>
      <span class="bg-nav-title ui-control-label">${escapeHTML(item.navTitle || item.title)}</span>
      <span class="bg-nav-mark" aria-hidden="true"></span>
    </button>`;
  }).join('');
  return `<main class="beginner-guide" aria-labelledby="beginnerGuideTitle" data-guide-page="${index}">
    <header class="bg-head">
      <div class="bg-head-title"><span>${uiText('城市远征 · 入城手册', 'City Expedition Field Manual')}</span><h1 id="beginnerGuideTitle">${uiText('生存指南', 'Survival Guide')}</h1></div>
      ${guideEnabled === null ? `<span class="bg-head-note">${uiText('准备行囊，带回收获', 'Pack for the expedition and bring your loot home')}</span>` : `<button type="button" class="run-guide-switch" data-act="toggleRunGuide" aria-pressed="${guideEnabled}">${runGuideSwitchLabel(guideEnabled)}</button>`}
      ${linkedBackHTML('guideBack', uiText('返回', 'Back'), 'bg-back', 'button', { cancel:true, text:uiText('返回', 'Back') })}
    </header>
    <div class="bg-layout">
      <nav class="bg-nav" aria-label="${uiText('指南章节', 'Guide Chapters')}" data-guide-contents="${uiText('阅读目录', 'Contents')}">${nav}</nav>
      ${guidePageHTML(page)}
    </div>
    ${guidePagerHTML(index)}
    ${imageReaderHTML(page)}
  </main>`;
}

const imageMotions = new WeakMap();
function cancelImageMotion(root) {
  const previous = imageMotions.get(root);
  previous?.animation?.cancel();
  previous?.ghost?.remove();
  imageMotions.delete(root);
}

/** Large-image reading stays inside this guide and returns to the same chapter. */
export function setBeginnerGuideImageReading(root, open) {
  const reader = root?.querySelector('.bg-image-reader');
  if (!reader) return false;
  if (reader.hidden === !open) return true;
  cancelImageMotion(root);
  const source = root.querySelector('.bg-image-frame');
  let ghost = null;
  if (!open && !motionReduced() && typeof reader.animate === 'function') {
    // The live dialog closes synchronously. Its inert visual copy returns to the source on the same chapter.
    ghost = reader.cloneNode(true);
    ghost.classList.add('bg-reader-return-plate');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.removeAttribute('aria-modal');
    ghost.removeAttribute('role');
    ghost.inert = true;
    ghost.querySelectorAll('[data-act], [data-cancel]').forEach(node => { node.removeAttribute('data-act'); node.removeAttribute('data-cancel'); });
    root.append(ghost);
    const fromScroll = reader.querySelector('.bg-reader-scroll'), toScroll = ghost.querySelector('.bg-reader-scroll');
    if (fromScroll && toScroll) { toScroll.scrollTop = fromScroll.scrollTop; toScroll.scrollLeft = fromScroll.scrollLeft; }
  }
  if (open) {
    const image = reader.querySelector('img');
    image.src = image.dataset.guideOriginal;
  }
  reader.hidden = !open;
  root.classList.toggle('is-reading-image', open);
  root.querySelectorAll(':scope > .bg-head, :scope > .bg-layout, :scope > .bg-pager').forEach(region => { region.inert = open; });
  root.querySelector(open ? '[data-act="guideImageClose"]' : '[data-act="guideImageOpen"]')?.focus({ preventScroll:true });
  const target = open ? reader : ghost;
  if (target && source && !motionReduced() && typeof target.animate === 'function') {
    const from = rect(source), to = rect(target);
    if (from.width > 0 && from.height > 0 && to.width > 0 && to.height > 0) {
      const folded = { transformOrigin:'0 0', transform:`translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity:.45 };
      const unfolded = { transformOrigin:'0 0', transform:'none', opacity:1 };
      const animation = trackLinkedAnimation(target.animate(open ? [folded, unfolded] : [unfolded, folded], {
        duration:open ? motionTiming.detailEnter : motionTiming.panelExit, easing:motionEasing.enter, fill:'backwards',
      }));
      const state = {animation, ghost};
      imageMotions.set(root, state);
      const done = () => { ghost?.remove(); if (imageMotions.get(root) === state) imageMotions.delete(root); };
      animation.finished.then(done, done);
    } else ghost?.remove();
  } else ghost?.remove();
  return true;
}

const readingPositions = new WeakMap();
/* Keep the article host, navigation and per-chapter reading position through paired changes. */
export async function updateBeginnerGuide(root, requestedIndex) {
  const index = pageIndex(requestedIndex);
  const chapter = pages[index] && localizedPage(pages[index]);
  if (!root || !chapter) return false;
  const page = /** @type {HTMLElement} */ (root.querySelector('.bg-page'));
  if (!page) return false;
  if (root.dataset.guidePage === String(index)) { cancelRegionTransition(page); return true; }
  const direction = index - Number(root.dataset.guidePage || 0);
  cancelImageMotion(root);
  root.dataset.guideDirection = direction < 0 ? 'previous' : 'next';
  const template = document.createElement('template');
  // Chapter changes reuse the mounted shell and navigation; only build the parts that change.
  template.innerHTML = guidePageHTML(chapter) + guidePagerHTML(index) + imageReaderHTML(chapter);
  const next = template.content;
  const nextPage = /** @type {HTMLElement} */ (next.querySelector('.bg-page'));
  if (!nextPage) return false;
  let positions = readingPositions.get(root);
  if (!positions) { positions = new Map(); readingPositions.set(root, positions); }
  positions.set(root.dataset.guidePage, { page:page.scrollTop,
    copy:page.querySelector('.bg-copy')?.scrollTop || 0 });
  return transitionRegion(page, () => {
    page.replaceChildren(...nextPage.childNodes);
    page.setAttribute('aria-label', nextPage.getAttribute('aria-label') || uiText('指南正文', 'Guide Content'));
    const pager = root.querySelector('.bg-pager'), nextPager = next.querySelector('.bg-pager');
    if (pager && nextPager) syncViewChildren(pager, nextPager);
    root.querySelector('.bg-image-reader')?.replaceWith(next.querySelector('.bg-image-reader'));
    const saved = positions.get(String(index));
    page.scrollTop = saved?.page || 0;
    const copy = page.querySelector('.bg-copy');
    if (copy) copy.scrollTop = saved?.copy || 0;
    root.dataset.guidePage = String(index);
    /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-act="guidePage"]')).forEach(button => {
      const current = button.dataset.pageIndex === String(index);
      button.classList.toggle('is-current', current);
      button.setAttribute('aria-current', current ? 'step' : 'false');
      if (current) button.scrollIntoView?.({ block:'nearest', inline:'nearest', behavior:'instant' });
    });
  }, {
    direction,
    enterGroups:['.bg-page-heading', '.bg-illustration', '.bg-copy'],
    isCurrent: () => root.isConnected,
    prepare: signal => waitPageVisual(page, { signal, timeout:600 }),
  });
}
