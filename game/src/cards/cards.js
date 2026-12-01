/* ESM 垫片：window.SDT 命名空间的模块内引用（由 main.js 的加载顺序保证已存在） */
const SDT = window.SDT;
import { Random } from '../core/random.js';
import { cardHTML, cardBackHTML } from './cards.view.js';
import { DATA } from '../core/data-loader.js';
import { createLegacyCardNormalizer } from './card-text-admission.js';
import { normalizeCardDescription } from './card-description-migration.js';
import { createCardRenderContext } from './card-render-context.js';

/* ============================================================
 * 搜打撤 v0.8 —— 卡牌系统数据（localStorage 持久化）
 *
 * 卡牌要素（开发者可在"卡牌制作坊"里自行设计）：
 *   id      自动生成
 *   name    名称
 *   cost    费用：0 ~ 5 费（桌游手绘卡最高 5 费，如「狙击」）
 *   rarity  稀有度：初始 / 古朴 / 稀有 / 史诗 / 传说 / 衍生 / 职业 / 棱彩
 *           （2026-09-04 定版：衍生（tokenOf）展示与计价继承创造者稀有度；
 *            能力卡（hero）及其衍生牌按「棱彩」展示——渐变棱彩流转边框，传说英雄金光变体；
 *            宝石配色：古朴白 / 稀有蓝 / 史诗紫 / 传说金，见 base.css rv*） / 职业
 *           （职业稀有度，设计者 2026-09-04 定版：卡面棱形宝石为黑色；
 *           职业卡牌不能被发现或随机获取到，除非明确表示是从职业卡池中获取
 *           —— 即只经 classPool / randomClassCard 发放；2026-09-05 职业整合定版：
 *           5 职业（侠客/战士/牧师/法师/降临者），每职业 10-12 张职业卡，
 *           不同职业不互通，归属总表见 docs/class-consolidation.md）
 *   type    类型：武术 / 法术 / 生物 / 道具 / 装备 / 事件 / 能力卡 / 资源
 *           （「生物」2026-09-04 定版新增：敌人图鉴卡，与武术/法术等并列；
 *             无法打出、不进商店/发现/随机池，全量敌人信息见 BESTIARY）
 *   dmg     伤害词条：仅武术/法术卡有效，战斗中对目标造成 N 点伤害
 *   dmgType 伤害类型词条（四类伤害体系，design.md §3，dmg>0 时有效）：
 *           'attack' 攻（+n）= n + 攻击力，可触发流血 ｜ 'spell' n' = n + 法伤加成
 *           'fixed' n 固定伤害，不受任何加成（如「射击」2 点固定）
 *           'true'  n'' 真实伤害，无视一切防御手段
 *           缺失时由 ensureDmgTypes() 按描述/类型自动回填（规则见 deriveDmgType）
 *   draw    抽卡词条 N：对战 BOSS 时从牌库抽 N 张；对战普通敌人时改为获得 N 张初始攻击
 *           （设计者 2026-09-02 定版；缺失时由 ensureEffectFields() 按描述「抽 N 张牌」回填）
 *   infuse  注能词条 N：打出这张卡时需先选择并消耗 N 张手牌才能发动
 *           （被消耗的牌进消耗区，可在火堆复原；「注能(小)」按 1 层计；
 *           缺失时由 ensureEffectFields() 按描述「注能(N)/注能(小)」回填）
 *   heal    回复词条 N：回复 N 点生命（禁疗时无效；可由「回复 N 点生命/+N 血」回填）
 *   armor   护甲词条 N：获得 N 点护甲（可由「获得 N 点护甲/+N 甲」回填）
 *   desc    效果描述（可选）
 *   value   币值 [[icon:coin]]：桌游道具卡的标注价值（右下角金色角标，商店收购参考价）
 *   sellable 可否出售：true = 可出售（缺省视为不可出售；描述带「可出售」备注的卡
 *           同样视为可出售，完整判定规则见 isSellable()）
 *   unrandom 随机池排除：true = 无法被随机或发现获得（传说特例卡，设计者
 *           2026-09-01 定版：非常强力，只能通过设计者指定的途径获取，
 *           不进商店随机槽位与「发现/随机获取」效果卡池，判定见 isRandomObtainable()）
 * ============================================================ */

let _cardsCache = null;   // all() 的内存缓存，见 all() 处注释（随存储层留壳）
import { KEY } from './cards.consts.js';
import { runCardMigrations } from './card-migrations.js';
import { rulesSlice } from './cards.rules.js';
import { dataSlice } from './cards.data.js';
import { syncSlice } from './cards.sync.js';
import { validateCardRules } from './card-rules.schema.js';

const normalizeLegacyCard = createLegacyCardNormalizer([
  DATA.cardsSync.cards, [rulesSlice.SHA, ...rulesSlice.STARTERS], ...Object.values(dataSlice).filter(Array.isArray),
]);

let _cardsCacheRaw = null;

// 坏库备份键（2026-09-24 F3）：口径对齐 base/run 的 corrupt 键（sdt-base-N-corrupt / sdt-run-N-corrupt）。
// 定义在本文件、不进 cards.consts.js：仅卡库存取层使用，避免触碰敏感的键定义区。
const CORRUPT_BACKUP_KEY = 'sdt-cards-corrupt';
// 库串损坏降级中：暂停一切卡库写回（含启动自动播种 ensureStarters 的 upsert/saveAll），
// 等待人工恢复——否则启动播种会用新手卡无备份地覆盖原库（F3）
let _corruptNoWrite = false;
let _corruptWriteWarned = false;
function warnCorruptNoWrite() {
  if (_corruptWriteWarned) return;
  _corruptWriteWarned = true;
  console.warn(`[cards] 自定义卡库串损坏，已降级为空库并暂停所有卡库写回（含启动自动播种）。` +
    `原串已备份到 ${CORRUPT_BACKUP_KEY}。人工恢复：localStorage.setItem('${KEY}', ` +
    `localStorage.getItem('${CORRUPT_BACKUP_KEY}')) 后刷新页面`);
}
// 空库统一指纹：KEY 缺失（null/undefined）与 '[]' 视为同一空库状态（F2 并发比对用）
const libFingerprint = (s) => (s == null || s === '[]') ? '' : s;

function restoreLastValidCardsCache() {
  if (_cardsCacheRaw == null) {
    _cardsCache = null;
    return;
  }
  try { _cardsCache = JSON.parse(_cardsCacheRaw); }
  catch { _cardsCache = null; }
}

function assertValidCardRules(cards) {
  for (const card of cards) {
    if (!card || card.rules === undefined) continue;
    const result = validateCardRules(card);
    if (!result.ok) {
      const details = result.errors
        .map(error => `${error.cardId} ${error.path}: ${error.message}`)
        .join('; ');
      const error = new Error(`Invalid card rules: ${details}`);
      error.name = 'CardRulesValidationError';
      throw error;
    }
  }
}
  export const Cards = SDT.Cards = {
    ...rulesSlice,
    ...dataSlice,
    normalizeExecutionCard: card => normalizeCardDescription(normalizeLegacyCard(card)),

    all() {
      // 内存缓存（2026-09-07 性能）：卡库全量存 localStorage（数百张含全部描述文本），
      // 每张卡渲染时 rarityOf/sellPrice/isHeroLine 都会调 all() 全量 JSON.parse——
      // 战斗页一次 render 按「手牌衍生/能力卡数 ×2-3」放大解析次数。
      // 写路径由 saveAll / clearAll 同步缓存；序列化快照用于写失败时撤销调用方
      // 对 all() 缓存数组做过的原地修改。冷加载时仅校验一次，热读取不重复扫描。
      if (_cardsCache) return _cardsCache;
      let raw;
      let cards;
      try {
        raw = localStorage.getItem(KEY);
        const parsed = raw == null ? [] : JSON.parse(raw);
        // JSON 合法但不是数组（对象/数字/字符串）与解析失败同口径：先备份再降级，
        // 不在启动链上抛 TypeError 黑屏，也不给自动播种留下「空库可覆盖」的假象
        if (!Array.isArray(parsed)) throw new SyntaxError('card library is not an array');
        cards = parsed;
      } catch {
        // F3（2026-09-24）：解析失败不再静默当空库——先把原串备份到 corrupt 键
        //（口径同 base/run），再降级为空库并暂停一切卡库写回（含启动自动播种），
        // 避免几百张自定义卡被新手卡无备份覆盖
        _corruptNoWrite = true;
        try { if (raw != null) localStorage.setItem(CORRUPT_BACKUP_KEY, raw); } catch { /* 存储不可用 */ }
        warnCorruptNoWrite();
        _cardsCache = [];
        _cardsCacheRaw = '[]';
        return _cardsCache;
      }
      // 规则错误必须显式中断加载，保留原始 localStorage 内容供诊断/修复；
      // 这里与 JSON 解析失败分开，避免把有效但含未知规则版本的卡库当空库。
      assertValidCardRules(cards);
      _cardsCacheRaw = JSON.stringify(cards);
      _cardsCache = cards.map(normalizeCardDescription);
      return _cardsCache;
    },

    // 写入走安全封装（迭代评审 09-20 G-P2）：配额满时裸写曾抛未捕获异常、卡牌设计器无声失败
    saveAll(cards) {
      if (_corruptNoWrite) { warnCorruptNoWrite(); return false; }
      try { assertValidCardRules(cards); }
      catch (e) {
        restoreLastValidCardsCache();
        throw e;
      }
      // F2（2026-09-24）写前并发校验：重读当前库串与本页快照（_cardsCacheRaw）比对。
      // 不一致说明另一标签页/外部已改库（如新标签页刚播入 TT12 新批次）——旧缓存
      // 全量回写会把新数据整体回滚且播种 marker 已置、永不自愈。这里选择「放弃本次
      // 回写」而非合并：saveAll 收到的是调用方改过的全量数组，安全合并需按 id 做
      // 三方差异（删除语义不明）；放弃 + 失效缓存零风险，下一次 all() 自动读到最新库。
      // 单卡写入的合并重放见 upsert()。
      let currentRaw = null;
      try { currentRaw = localStorage.getItem(KEY); } catch { /* 读失败按无外部变化处理，写失败由下方兜底 */ }
      if (_cardsCacheRaw != null && libFingerprint(currentRaw) !== libFingerprint(_cardsCacheRaw)) {
        console.warn('[cards] 检测到卡牌库已被其他标签页或外部修改，本次写回已放弃（不覆盖新数据）；下次读取将自动刷新到最新库');
        _cardsCache = null;
        _cardsCacheRaw = null;
        return false;
      }
      try {
        const serialized = JSON.stringify(cards);
        localStorage.setItem(KEY, serialized);
        _cardsCache = cards;
        _cardsCacheRaw = serialized;
        return true;
      } catch (e) {
        restoreLastValidCardsCache();
        console.error('[cards] 自定义卡库保存失败（存储空间可能已满）：', e);
        return false;
      }
    },


    upsert(card) {
      if (_corruptNoWrite) { warnCorruptNoWrite(); return card; }
      if (!card.id) card.id = 'c' + Date.now().toString(36) + Math.floor(Random.random('identity') * 46656).toString(36);
      // F2（2026-09-24）：单卡写入语义明确（按 id 覆盖/追加），并发失配被拒时缓存已
      // 失效，重读最新库重放本次 upsert——既不回滚他人刚播入的批次，也不丢本次写入
      //（播种 marker+upsert 幂等设计允许重放）；重放仍失败（如配额满）按原口径静默。
      const apply = (list) => {
        const next = list.slice();
        const i = next.findIndex(c => c.id === card.id);
        if (i >= 0) next[i] = card; else next.push(card);
        return next;
      };
      if (!SDT.Cards.saveAll(apply(SDT.Cards.all()))) SDT.Cards.saveAll(apply(SDT.Cards.all()));
      return card;
    },


    remove(id) { SDT.Cards.saveAll(SDT.Cards.all().filter(c => c.id !== id)); },


    clearAll() {
      _cardsCache = null;
      _cardsCacheRaw = null;
      _corruptNoWrite = false;   // 显式清空卡库 = 人工处置完毕，恢复可写（corrupt 备份键保留供追查）
      _corruptWriteWarned = false;
      localStorage.removeItem(KEY);
    },

    // ---- 卡背图案（v0.21）：默认「行囊粗布」恒解锁，其余由成就领取解锁 ----
    // emblem 印在卡背中央；from 说明解锁途径（基地成就页展示）。
    CARD_BACKS: [
      { id: 'classic', name: '行囊粗布', icon: 'cards',   from: '默认卡背' },
      { id: 'wolf',    name: '猎手皮纸', icon: 'swords',  from: '成就「猎手」' },
      { id: 'coin',    name: '富商锦缎', icon: 'coin',    from: '成就「小有积蓄」' },
      { id: 'vault',   name: '仓廪木纹', icon: 'pocket',  from: '成就「仓廪充实」' },
      { id: 'boss',    name: '弑神黑曜', icon: 'demon',   from: '成就「弑神者」' },
      { id: 'altar',   name: '核心星轨', icon: 'crystal', from: '成就「净化征服者」' },
      { id: 'pet',     name: '忠犬爪印', icon: 'paw',     from: '成就「最忠实的伙伴」' },
    ],

    // 卡背/卡面渲染已外迁 cards.view.js（2026-09-11 架构批次 1：视图与数据分离）。
    // SDT.Cards 上保留同名转发，既有调用方（SDT.Cards.cardHTML 等）不受影响。
    cardBackHTML,
    cardHTML,

    // 播入初始牌「初始攻击」（只播一次，之后删改都尊重玩家）
    // 网页版卡牌库的修改同步进定版数据（老板 2026-09-09 拍板的机制）——
    // 数据由 scripts/sync-cards-from-live.mjs 生成写入 JSON，本文件只负责播种。
    // 沿用 TABLETOP10/11 模式：按 id 整卡覆盖 + 缺失补种 + RETIRE 退役；KEY 变更让旧环境重播。
    CARDS_SYNC: DATA.cardsSync.cards,
    RETIRE_CARDS_SYNC: DATA.cardsSync.retire,

    // 播入桌游手绘卡（第一批资源·道具 + 第二批装备/武术 + 第三批全套 + 第四/五批新设计）
    ensureTabletop() {
      runCardMigrations(SDT.Cards);
    },

    // 职业稀有度迁移（设计者 2026-09-04 定版）：老档里第七批职业卡（tt7- 前缀）
    // 还带着 初始/古朴/稀有 旧稀有度，一次性统一改为「职业」（黑棱形）。
    // 只改 rarity 字段，不覆盖玩家在制作坊改过的名字与描述；一次性运行，
    // 之后玩家手动改稀有度不再被纠正。
    ...syncSlice,

    /** @returns {Readonly<{
     * rarityOf: (card: import('./card-rarity.js').CardRarityInput) => import('./card-rarity.js').CardRarity | undefined,
     * isCurrent: () => boolean
     * }> | null} */
    createRarityContext() {
      if (this !== Cards || SDT.Cards !== Cards || Cards.all !== initialAll || Cards.rarityOf !== initialRarityOf) return null;
      const context = createCardRenderContext(() => Cards.all());
      return Object.freeze({
        rarityOf: context.rarityOf,
        isCurrent: () => SDT.Cards === Cards && Cards.all === initialAll && Cards.rarityOf === initialRarityOf,
      });
    },
  };

const initialAll = Cards.all;
const initialRarityOf = Cards.rarityOf;

export { KEY };
