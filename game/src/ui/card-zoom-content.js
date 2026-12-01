import { esc } from '../core/shared.js';
import { DRAW_EXPLANATION, hasDrawExplanation } from '../cards/card-draw-explanation.js';
import { photoMountFor } from '../hub/photo-studio-presentation.js';
import { termKeyFor } from './term-tips.js';
import { readDisplayNumber } from '../cards/card-state-presentation.js';
import { cardRarityCategories } from '../cards/card-rarity.js';

export const cardNoteStatus = {
  pending: '未保存，已暂存',
  saved: '已保存',
  empty: '暂无备注',
};

/** Preserve the photo's printed fee format at its existing escape point.
 * @param {*} value */
function escapeDisplayCost(value) {
  try { return esc(value); }
  catch (error) {
    if (error instanceof TypeError) return '?';
    throw error;
  }
}

/** Render-only content. Service readers stay live across opens and host reconfiguration. */
export function createCardZoomContent(card, opts, descriptionRenderer, { readCards, readArt }) {
  // 2026-09-19 留言 #29：特写多一个「馆方记录」区，展示老板手写的正式记录（卡牌库可编辑）
  const note = (opts.note != null ? opts.note : (card.note || '')) || '';
  const noteLabel = opts.noteLabel || '备注';
  const notePlaceholder = opts.notePlaceholder || '写备注……';
  const noteHTML = opts.hideNote ? '' : opts.noteEditable ? `
    <label class="cz-note${note && !opts.notePending ? ' has' : ''} editable">
      <span class="cz-note-tag">${esc(noteLabel)}</span>
      <textarea class="cz-note-input" maxlength="240" rows="3" placeholder="${esc(notePlaceholder)}" aria-label="${esc(noteLabel)}">${esc(note)}</textarea>
      <span class="cz-note-status" aria-live="polite">${opts.notePending ? cardNoteStatus.pending : note ? cardNoteStatus.saved : cardNoteStatus.empty}</span>
    </label>` : `
    <div class="cz-note${note ? ' has' : ''}">
      <span class="cz-note-tag">${esc(noteLabel)}</span>
      <p class="cz-note-text">${note ? esc(note) : '暂无备注'}</p>
    </div>`;
  const photoMode = opts.presentation === 'photo';
  const ruleSheet = !photoMode && !['inventory', 'expedition'].includes(opts.presentation);
  const previewCard = opts.presentation === 'inventory' && opts.inventoryDescription != null
    ? { ...card, desc:opts.inventoryDescription }
    : card;
  const descriptionHTML = descriptionRenderer.render(previewCard.desc || '', previewCard.id, opts.descriptionQuery || '', previewCard);
  const sourceImage = photoMode && opts.photoMotion === 'exhibition'
    ? /** @type {HTMLImageElement | null} */ (opts.from?.querySelector?.('img')) : null;
  const readyPhotoSrc = sourceImage?.complete && sourceImage.naturalWidth > 0 ? sourceImage.currentSrc : '';
  const photoArt = readyPhotoSrc
    ? `<img src="${esc(readyPhotoSrc)}" alt="${esc(sourceImage.alt)}" width="${sourceImage.naturalWidth}" height="${sourceImage.naturalHeight}" decoding="async">`
    : photoMode && readArt()?.cardIcon ? readArt().cardIcon(card, { low: true }) : '';
  let photoFullSrc = '';
  if (photoMode && !readyPhotoSrc && readArt()?.cardIcon) {
    const fullArt = document.createElement('template');
    fullArt.innerHTML = readArt().cardIcon(card);
    photoFullSrc = /** @type {HTMLImageElement} */ (fullArt.content.querySelector('img'))?.getAttribute('src') || '';
  }
  const photoRarity = photoMode ? readCards().rarityOf(card) : '';
  const photoRarityLabel = photoMode ? cardRarityCategories(card, photoRarity).join(' · ') : '';
  const photoMount = photoMode ? photoMountFor(photoRarity) : null;
  const creatureStats = photoMode && card.type === '生物'
    ? String(card.desc || '').match(/^攻击(?:力)?\s*(\d+)\s*(?:点，|\/)\s*生命\s*(\d+)/)
    : null;
  const cardDamage = readDisplayNumber(card.dmg || 0, 'unary');
  const showPhotoDamage = photoMode && readCards().DMG_TYPES.includes(card.type)
    && cardDamage !== null && (cardDamage > 0 || (cardDamage < 0 && card.dmgType === 'attack'));
  const photoStats = photoMode ? [
    card.type && ['类型', card.type],
    photoRarityLabel && ['稀有度', photoRarityLabel],
    card.cost != null && ['费用', card.cost],
    creatureStats ? ['攻击力', creatureStats[1]] : (showPhotoDamage && [`${readCards().DMG_TYPE_META?.[card.dmgType]?.name || ''}伤害`, card.dmg]),
    creatureStats ? ['生命', creatureStats[2]] : (card.hp != null && ['生命', card.hp]),
  ].filter(Boolean) : [];
  const photoDetails = photoStats.map(([label, value]) => `<div class="cz-photo-detail"><span${termKeyFor(label) ? ` data-term="${termKeyFor(label)}"` : ''}>${esc(label)}</span><b${label === '稀有度' ? ` data-studio-rarity="${esc(photoRarity)}"` : ''}>${label === '费用' ? escapeDisplayCost(value) : esc(value)}</b></div>`).join('');
  const photoIndex = photoMode && opts.photoNumber != null
    ? `<div class="cz-photo-index">藏品编号 № ${esc(opts.photoNumber)}</div>`
    : '';
  const closeButton = photoMode && opts.photoMotion === 'exhibition'
    ? ''
    : `<button type="button" class="cz-close" aria-label="${photoMode ? '收回照片' : '关闭卡牌详情'}">[[icon:cross]]</button>`;
  const photoHTML = photoMode ? `<div class="cz-photo-layout">
    <div class="cz-photo-main"><div class="cz-photo-paper" data-photo-mount="${photoMount.kind}">
      <span class="studio-mount-mark" aria-hidden="true"></span>
      <div class="cz-photo-image">${photoArt}</div>
      <span class="studio-photo-ornament" aria-hidden="true"><i class="studio-photo-corner corner-tl"></i><i class="studio-photo-corner corner-tr"></i><i class="studio-photo-corner corner-br"></i><i class="studio-photo-corner corner-bl"></i></span>
      <div class="cz-photo-caption">${esc(card.name || '未命名卡牌')}</div>
    </div></div>
    <aside class="cz-photo-info" aria-label="照片背签与卡牌信息">
      ${closeButton}
      <h2 class="cz-photo-title"><span>${esc(card.name || '未命名卡牌')}</span></h2>
      ${photoIndex}
      <div class="cz-photo-details">${photoDetails}</div>
      ${descriptionHTML ? `<div class="cz-photo-rules">${descriptionHTML}</div>` : ''}
      ${hasDrawExplanation(card, readCards().deriveDraw?.(card)) ? `<p class="studio-draw-explanation">${esc(DRAW_EXPLANATION)}</p>` : ''}
      ${noteHTML}
    </aside>
  </div>` : '';
  const fill = el => {
    el.innerHTML = `<div class="cz-backdrop" aria-hidden="true"></div>
      ${photoMode ? '' : closeButton}
      ${photoMode ? photoHTML : `<div class="cz-reading-layout"><div class="cz-card">${readCards().cardHTML(previewCard, 'lg')}</div>${ruleSheet ? `<article class="cz-rule-sheet inventory-zoom-info" aria-label="卡牌规则"><header><small>卡牌规则</small><h2>${esc(card.name || '未命名卡牌')}</h2><p>${esc([readCards().rarityOf?.(card) ?? card.rarity, card.type].filter(Boolean).join(' · '))}${card.cost != null ? ` · ${escapeDisplayCost(card.cost)} 费` : ''}</p></header><section class="cz-rule-scroll card-rules-copy" tabindex="0" aria-label="卡牌效果">${descriptionHTML || '<p>暂无额外规则。</p>'}${hasDrawExplanation(card, readCards().deriveDraw?.(card)) ? `<p class="cz-rule-draw">${esc(DRAW_EXPLANATION)}</p>` : ''}</section>${noteHTML}</article>` : ''}</div>${ruleSheet ? '' : noteHTML}`}
      ${opts.footer ? `<div class="cz-foot">${opts.footer}</div>` : ''}`;
    if (!photoMode && descriptionHTML) {
      const description = /** @type {HTMLElement} */ (el.querySelector('.cz-card .hsc-desc'));
      if (description) description.innerHTML = '<span>' + descriptionHTML + '</span>';
    }
  };
  return { noteLabel, photoMode, photoFullSrc, readyPhotoSrc, fill };
}
