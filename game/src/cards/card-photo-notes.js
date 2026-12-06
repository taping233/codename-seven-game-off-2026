/* 卡牌备注（2026-09-20 老板定版）：
 *
 * 两层结构：
 *   1. 永久底稿 —— data/card-notes.json，可为空；已有条目随版本分发。
 *   2. 人工改写 —— 老板在卡牌库内手写，存 localStorage；展示时优先于底稿。
 *
 * 空白手写会删除手写层，并回落到底稿；无底稿时返回空字符串供界面显示占位。
 * 守卫测试 tests/card-notes-coverage.test.js 检查已有条目。
 */
import notesData from '../../data/card-notes.json';
import englishNotes from '../../data/locale/en/card-notes.json';
import { gameLanguage } from '../ui/game-language.js';

const BASE_NOTES = Object.freeze(Object.assign(Object.create(null), notesData.notes || {}));
const PHOTO_NOTE_KEY = 'sdt-card-photo-notes-v1';
export const PHOTO_NOTE_PLACEHOLDER = '写下这条卡的备注……';
// 未确认落盘的编辑留在本次会话，空字符串表示待保存的清空操作。
const pendingNotes = new Map();

function noteId(card) {
  return String(card?.id || card?.name || '').trim();
}

function readSavedNotes() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PHOTO_NOTE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, code: 'INVALID_STORAGE', notes: {} };
    return { ok: true, notes: parsed };
  } catch {
    return { ok: false, code: 'READ_FAILED', notes: {} };
  }
}

function applyPendingNotes(notes) {
  const next = Object.assign(Object.create(null), notes);
  for (const [id, note] of pendingNotes) {
    if (note) next[id] = note;
    else delete next[id];
  }
  return next;
}

export function photoNotePending(card) {
  return pendingNotes.has(noteId(card));
}

export function savePhotoNoteResult(card, value) {
  const id = noteId(card);
  const note = String(value || '').trim().slice(0, 240);
  if (!id) return { ok: false, persisted: false, note, code: 'INVALID_CARD' };
  pendingNotes.set(id, note);
  const read = readSavedNotes();
  // 读取失败或原串损坏时保留原档，不把尚未读取的其他备注覆盖掉。
  if (!read.ok) return { ok: false, persisted: false, note, code: read.code };
  try {
    localStorage.setItem(PHOTO_NOTE_KEY, JSON.stringify(applyPendingNotes(read.notes)));
  } catch {
    return { ok: false, persisted: false, note, code: 'WRITE_FAILED' };
  }
  pendingNotes.clear();
  return { ok: true, persisted: true, note };
}

// 旧调用方的字符串返回口径保留；需要展示落盘状态的 UI 使用结果接口。
export function savePhotoNote(card, value) {
  return savePhotoNoteResult(card, value).note;
}

export function photoNoteFor(card) {
  const id = noteId(card);
  if (!id) return '';
  const canonical = String(BASE_NOTES[id] || '').trim();
  const translated = Object.hasOwn(englishNotes, id) ? englishNotes[id] : undefined;
  const fallback = gameLanguage() === 'en' && translated?.source === canonical ? translated.note : canonical;
  if (pendingNotes.has(id)) return pendingNotes.get(id) || fallback;
  const { notes } = readSavedNotes();
  return (Object.hasOwn(notes, id) ? String(notes[id] || '').trim() : '') || fallback;
}

export function photoNoteEditorValue(card) {
  const id = noteId(card);
  // A pending clear stays empty in the editor while the gallery shows the fallback.
  return pendingNotes.has(id) ? pendingNotes.get(id) : photoNoteFor(card);
}
