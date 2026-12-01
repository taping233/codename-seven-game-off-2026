import { ALTAR_MEMORY_CONTENT } from '../core/altar-memory-content.js';
import { characterFor } from '../core/characters.js';
import { esc } from '../core/shared.js';
import { createCardInstance } from '../cards/card-instance.js';
import { canSacrificeCard } from '../hub/sacrifice-policy.js';
import { createRoomActions } from '../ui/room-actions.js';
import { nodeActionBinding } from './node-reward-state.js';

const lootTypes = new Set(['武术', '法术', '装备']);
const altarNodeKey = game => `${game.layerIdx},${game.trackPos}`;
const offerableItems = game => game.ownedCards.filter(owned => canSacrificeCard(owned, '道具'));
const altarHeading = '污染祭坛';

function speakWhisper(text, muted, onEnd) {
  const speech = globalThis.speechSynthesis;
  if (muted || !speech || typeof SpeechSynthesisUtterance !== 'function') return () => {};
  const voice = speech.getVoices().find(entry => entry.localService && /^zh(?:[-_]|$)/i.test(entry.lang));
  if (!voice) return () => {};
  const line = new SpeechSynthesisUtterance(text);
  line.voice = voice;
  line.lang = voice.lang;
  line.rate = .82;
  line.pitch = .65;
  line.onend = onEnd;
  speech.speak(line);
  return () => {
    line.onend = null;
    if (speech.speaking || speech.pending) speech.cancel();
  };
}

// The room owns the offering and its reserved rewards. Base owns the
// monotonic story unlock, so replaying a checkpoint cannot advance it twice.
export function createAltarMemoryRoom({
  game, UI, Cards, Meta, Sound, newUid, random, nodeShell, nodeOpt,
  saveProgress, leave, openBag, setBagReturnHook,
}) {
  let cancelWhisper = () => {};

  const readRecord = () => {
    const record = game.nodeRewards?.[altarNodeKey(game)];
    return record?.type === 'altar-memory' ? record : null;
  };

  function receiveAvailable(record) {
    let received = 0;
    const pending = [];
    for (const id of record.pendingCardIds) {
      const card = Cards.all().find(entry => entry.id === id);
      if (!card || !game.canReceiveCard(card)) {
        pending.push(id);
        continue;
      }
      game.ownedCards.push(createCardInstance(card, newUid()));
      received++;
    }
    record.pendingCardIds = pending;
    return received;
  }

  function updateCompletion(record) {
    game.altarActivated = true;
    game.altarRewardPending = record.pendingCardIds.length > 0;
  }

  function saveAndShow() {
    return saveProgress(() => {
      UI.refresh(game);
      open();
      return true;
    });
  }

  function open() {
    cancelWhisper();
    cancelWhisper = () => {};
    const record = readRecord();
    const character = characterFor(record?.characterId || game.characterId || game.myClass);
    const content = character && ALTAR_MEMORY_CONTENT[character.id];
    const memory = record && content?.memories[record.stage - 1];
    const phase = record?.phase || 'offering';
    const items = phase === 'offering' ? offerableItems(game) : [];
    const pool = phase === 'offering' ? Cards.all().filter(card => lootTypes.has(card.type) && Cards.isRandomObtainable(card)) : [];
    const progress = !record && content ? Meta.altarMemoryProgress(character.id) : 0;
    const stage = record?.stage ?? Math.min(4, progress + 1);
    const fullStory = progress === 4;
    let title = altarHeading;
    let sub = '';
    let body = '';
    let anchor = '';

    if (phase === 'offering') {
      sub = '献上普通背包中的全部道具。每张道具将化为一张随机招式或装备。';
      anchor = 'altarOfferAll';
      const detail = !content ? '请先选择角色。'
        : !items.length ? '背包里没有可献祭的道具。'
        : !pool.length ? '当前卡库中没有可转换的招式或装备。'
        : fullStory ? '四段回忆已解锁。献祭后可再次作出觉醒抉择。'
        : `献祭不可撤回。仪式将唤起第 ${stage} 段回忆。`;
      body = nodeOpt(anchor, `献祭全部道具（${items.length} 张）`, esc(detail), 'danger',
        content && items.length && pool.length ? '' : 'disabled');
    } else if (phase === 'whisper') {
      title = '古神低语';
      sub = '祭坛中央传来低语。';
      anchor = 'altarListen';
      body = `<blockquote class="altar-memory-copy">${esc(memory?.whisper || '')}</blockquote>`
        + nodeOpt(anchor, '听完低语', '进入角色回忆', 'ok');
    } else if (phase === 'memory') {
      title = memory?.title || '祭坛回忆';
      sub = `${esc(character?.name || '')}的回忆  ${record.stage} / 4`;
      anchor = 'altarRemember';
      body = `<div class="altar-memory-copy">${(memory?.paragraphs || []).map(line => `<p>${esc(line)}</p>`).join('')}</div>`
        + nodeOpt(anchor, '结束回忆', record.stage === 4 ? '记录回忆并面对最终抉择' : '记录到基地的人物档案', 'ok');
    } else if (phase === 'choice') {
      title = '走出干扰';
      sub = '选择一种方式走出古神的干扰。每种选择对应一张觉醒卡。';
      anchor = 'altarAwaken';
      body = (content?.choices || []).map((choice, index) => {
        const available = Cards.all().find(card => card.id === choice.cardId && card.type === '能力卡');
        return nodeOpt(anchor, esc(choice.label), esc(available
          ? `${choice.detail} 获得觉醒卡「${available.name}」。`
          : '当前卡库缺少对应的觉醒卡。'), '', `data-i="${index}" ${available ? '' : 'disabled'}`);
      }).join('');
    } else {
      title = '祭坛仪式结束';
      sub = record.pendingCardIds.length ? '还有卡牌等待领取。可整理背包后继续。' : '仪式完成，可以继续探索。';
      anchor = record.pendingCardIds.length ? 'altarTake' : 'altarExit';
      const names = record.pendingCardIds.map(id => Cards.all().find(card => card.id === id)?.name || id);
      body = record.pendingCardIds.length
        ? nodeOpt('altarTake', `领取待收卡牌（${names.length} 张）`, esc(names.join('、')), 'ok')
        : nodeOpt('altarExit', '继续探索', '返回地图', 'ok');
      const rewardNames = record.cardIds.map(id => Cards.all().find(card => card.id === id)?.name || id);
      body = `<p class="altar-memory-copy">本次仪式卡牌：${esc(rewardNames.join('、'))}</p>` + body;
    }

    game.state = 'modal';
    nodeShell({
      tone:'altar', icon:'[[icon:altar]]', title, sub, body,
      confirmChoices:phase === 'choice',
      exitAction:'altarMemoryLeave',
      showExit:phase === 'offering' || phase === 'reward',
      foot:phase === 'offering' || phase === 'reward'
        ? '<button type="button" class="ov-btn" data-act="altarMemoryBag">整理背包</button><output class="altar-memory-notice" role="status"></output>'
        : '<output class="altar-memory-notice" role="status"></output>',
    });
    const page = nodeActionBinding(game, UI, anchor);
    const act = createRoomActions(UI, page, {emptyData:true});
    const showNotice = text => {
      const output = UI.el?.ovBody?.querySelector('.altar-memory-notice');
      if (output) output.textContent = text;
    };
    setBagReturnHook(commit => commit(() => { open(); return true; }));
    act('altarMemoryBag', openBag);
    act('altarMemoryLeave', leave);
    act('altarExit', leave);

    if (phase === 'offering') {
      act('altarOfferAll', () => {
        if (readRecord() || !content) return false;
        const chosen = offerableItems(game);
        if (!chosen.length || !pool.length) return false;
        const paid = new Set(chosen);
        const cardIds = chosen.map(() => pool[Math.floor(random() * pool.length)].id);
        const next = {version:1, type:'altar-memory', characterId:character.id, stage,
          phase:fullStory ? 'choice' : 'whisper', cardIds, pendingCardIds:[...cardIds]};
        game.nodeRewards ||= {};
        game.nodeRewards[altarNodeKey(game)] = next;
        game.ownedCards = game.ownedCards.filter(card => !paid.has(card));
        receiveAvailable(next);
        try { Sound.sfx('altarActivate'); } catch { /* Audio does not own the ritual. */ }
        return saveAndShow();
      });
    } else if (phase === 'whisper') {
      const finishWhisper = () => {
        if (!page() || record.phase !== 'whisper') return false;
        record.phase = 'memory';
        cancelWhisper();
        return saveAndShow();
      };
      act('altarListen', finishWhisper);
      try { cancelWhisper = speakWhisper(memory?.whisper || '', Sound.muted, finishWhisper); }
      catch { /* The subtitle remains available without text-to-speech. */ }
    } else if (phase === 'memory') {
      let unlocking = false;
      act('altarRemember', async () => {
        if (unlocking || record.phase !== 'memory' || !memory) return false;
        unlocking = true;
        try {
          const unlocked = await Meta.unlockAltarMemory(record.characterId, record.stage);
          if (!page()) return false;
          if (!unlocked) {
            showNotice('回忆还未写入人物档案，请重试。');
            return false;
          }
          record.phase = record.stage === 4 ? 'choice' : 'reward';
          if (record.phase === 'reward') updateCompletion(record);
          return await saveAndShow();
        } catch {
          if (page()) showNotice('回忆还未写入人物档案，请重试。');
          return false;
        } finally {
          unlocking = false;
        }
      });
    } else if (phase === 'choice') {
      act('altarAwaken', data => {
        if (record.phase !== 'choice') return false;
        const choice = content?.choices[Number(data.i)];
        const card = choice && Cards.all().find(entry => entry.id === choice.cardId && entry.type === '能力卡');
        if (!card) return false;
        record.cardIds.push(card.id);
        record.pendingCardIds.push(card.id);
        record.awakeningId = card.id;
        record.phase = 'reward';
        receiveAvailable(record);
        updateCompletion(record);
        return saveAndShow();
      });
    } else if (phase === 'reward') {
      act('altarTake', () => {
        if (!receiveAvailable(record)) {
          showNotice('背包放不下待领卡牌。整理背包后可继续。');
          return false;
        }
        updateCompletion(record);
        return saveAndShow();
      });
    }
    UI.refresh(game);
    return true;
  }
  return { open, readRecord };
}
