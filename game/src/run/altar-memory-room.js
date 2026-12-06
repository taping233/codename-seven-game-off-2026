import { altarMemoryContent } from '../core/altar-memory-content.js';
import { characterFor } from '../core/characters.js';
import { esc } from '../core/shared.js';
import { createCardInstance } from '../cards/card-instance.js';
import { displayCardName } from '../cards/card-language.js';
import { canSacrificeCard } from '../hub/sacrifice-policy.js';
import { createRoomActions } from '../ui/room-actions.js';
import { gameLanguage, translateGameText, uiText } from '../ui/game-language.js';
import { nodeActionBinding } from './node-reward-state.js';

const lootTypes = new Set(['武术', '法术', '装备']);
const altarNodeKey = game => `${game.layerIdx},${game.trackPos}`;
const offerableItems = game => game.ownedCards.filter(owned => canSacrificeCard(owned, '道具'));

function speakWhisper(text, language, muted, onEnd) {
  const speech = globalThis.speechSynthesis;
  if (muted || !speech || typeof SpeechSynthesisUtterance !== 'function') return () => {};
  const languagePrefix = language.split('-')[0].toLowerCase();
  const voice = speech.getVoices().find(entry => entry.localService && entry.lang.toLowerCase().split(/[-_]/)[0] === languagePrefix);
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
    const language = gameLanguage();
    const content = character && altarMemoryContent(character.id, language);
    const memory = record && content?.memories[record.stage - 1];
    const phase = record?.phase || 'offering';
    const items = phase === 'offering' ? offerableItems(game) : [];
    const pool = phase === 'offering' ? Cards.all().filter(card => lootTypes.has(card.type) && Cards.isRandomObtainable(card)) : [];
    const progress = !record && content ? Meta.altarMemoryProgress(character.id) : 0;
    const stage = record?.stage ?? Math.min(4, progress + 1);
    const fullStory = progress === 4;
    let title = uiText('污染祭坛', 'Corrupted Altar');
    let sub = '';
    let body = '';
    let anchor = '';

    if (phase === 'offering') {
      sub = uiText('献上普通背包中的全部道具。每张道具将化为一张随机招式或装备。', 'Offer all items in your regular backpack. Each item becomes one random Technique or Equipment card.');
      anchor = 'altarOfferAll';
      const detail = !content ? uiText('请先选择角色。', 'Choose a character first.')
        : !items.length ? uiText('背包里没有可献祭的道具。', 'There are no items in your backpack to offer.')
        : !pool.length ? uiText('当前卡库中没有可转换的招式或装备。', 'There are no eligible Techniques or Equipment cards in the card library.')
        : fullStory ? uiText('四段回忆已解锁。献祭后可再次作出觉醒抉择。', 'All four memories are unlocked. Make another offering to choose an awakening again.')
        : uiText(`献祭不可撤回。仪式将唤起第 ${stage} 段回忆。`, `This offering is permanent. The ritual will awaken memory ${stage}.`);
      body = nodeOpt(anchor, uiText(`献祭全部道具（${items.length} 张）`, `Offer All Items (${items.length})`), esc(detail), 'danger',
        content && items.length && pool.length ? '' : 'disabled');
    } else if (phase === 'whisper') {
      title = uiText('古神低语', 'Whisper of an Old God');
      sub = uiText('祭坛中央传来低语。', 'A whisper rises from the heart of the altar.');
      anchor = 'altarListen';
      body = `<blockquote class="altar-memory-copy">${esc(memory?.whisper || '')}</blockquote>`
        + nodeOpt(anchor, uiText('听完低语', 'Finish Listening'), uiText('进入角色回忆', 'Enter the character’s memory'), 'ok');
    } else if (phase === 'memory') {
      title = memory?.title || uiText('祭坛回忆', 'Altar Memory');
      const name = esc(character?.id === 'wu' ? uiText(character.name, 'Wu') : translateGameText(character?.name || ''));
      sub = uiText(`${name}的回忆  ${record.stage} / 4`, `${name} · Memory ${record.stage} of 4`);
      anchor = 'altarRemember';
      body = `<div class="altar-memory-copy">${(memory?.paragraphs || []).map(line => `<p>${esc(line)}</p>`).join('')}</div>`
        + nodeOpt(anchor, uiText('结束回忆', 'Finish Memory'), record.stage === 4
          ? uiText('记录回忆并面对最终抉择', 'Record the memory and face the final choice')
          : uiText('记录到基地的人物档案', 'Record this memory in the character’s base dossier'), 'ok');
    } else if (phase === 'choice') {
      title = uiText('走出干扰', 'Break the Old God’s Hold');
      sub = uiText('选择一种方式走出古神的干扰。每种选择对应一张觉醒卡。', 'Choose how to break the old god’s hold. Each choice grants a different Awakening card.');
      anchor = 'altarAwaken';
      body = (content?.choices || []).map((choice, index) => {
        const available = Cards.all().find(card => card.id === choice.cardId && card.type === '能力卡');
        const cardName = available && displayCardName(available);
        return nodeOpt(anchor, esc(choice.label), esc(available
          ? `${choice.detail} ${uiText(`获得觉醒卡「${cardName}」。`, `Gain the Awakening card “${cardName}”.`)}`
          : uiText('当前卡库缺少对应的觉醒卡。', 'The corresponding Awakening card is unavailable.')), '', `data-i="${index}" ${available ? '' : 'disabled'}`);
      }).join('');
    } else {
      title = uiText('祭坛仪式结束', 'Altar Ritual Complete');
      sub = record.pendingCardIds.length ? uiText('还有卡牌等待领取。可整理背包后继续。', 'Some cards still await collection. Make room in your backpack to continue.')
        : uiText('仪式完成，可以继续探索。', 'The ritual is complete. You can resume exploring.');
      anchor = record.pendingCardIds.length ? 'altarTake' : 'altarExit';
      const cardName = id => {
        const card = Cards.all().find(entry => entry.id === id);
        return card ? displayCardName(card) : id;
      };
      const names = record.pendingCardIds.map(cardName);
      body = record.pendingCardIds.length
        ? nodeOpt('altarTake', uiText(`领取待收卡牌（${names.length} 张）`, `Claim Pending Cards (${names.length})`), esc(names.join(uiText('、', ', '))), 'ok')
        : nodeOpt('altarExit', uiText('继续探索', 'Resume Exploration'), uiText('返回地图', 'Back to Map'), 'ok');
      const rewardNames = record.cardIds.map(cardName);
      body = `<p class="altar-memory-copy">${uiText('本次仪式卡牌：', 'Cards from this ritual: ')}${esc(rewardNames.join(uiText('、', ', ')))}</p>` + body;
    }

    game.state = 'modal';
    nodeShell({
      tone:'altar', icon:'[[icon:altar]]', title, sub, body,
      confirmChoices:phase === 'choice',
      exitAction:'altarMemoryLeave',
      showExit:phase === 'offering' || phase === 'reward',
      foot:phase === 'offering' || phase === 'reward'
        ? `<button type="button" class="ov-btn" data-act="altarMemoryBag">${uiText('整理背包', 'Manage Backpack')}</button><output class="altar-memory-notice" role="status"></output>`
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
      try { cancelWhisper = speakWhisper(memory?.whisper || '', language, Sound.muted, finishWhisper); }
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
            showNotice(uiText('回忆还未写入人物档案，请重试。', 'The memory was not saved to the character dossier. Try again.'));
            return false;
          }
          record.phase = record.stage === 4 ? 'choice' : 'reward';
          if (record.phase === 'reward') updateCompletion(record);
          return await saveAndShow();
        } catch {
          if (page()) showNotice(uiText('回忆还未写入人物档案，请重试。', 'The memory was not saved to the character dossier. Try again.'));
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
          showNotice(uiText('背包放不下待领卡牌。整理背包后可继续。', 'The pending cards will not fit. Make room in your backpack to continue.'));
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
