/* ============================================================
 * game.session.kernel.js —— 会话内核（自 game.session.js 拆出，2026-09-25）
 *
 * 全会话共享的最底层状态与工具：运行时钩子（反向注入页面入口）、
 * GameStore/game 单例、由启动层注入的主画布与日志端口、相机活绑定和通用小工具。
 * 只被其他 game.session.* 模块与 game.session.js 依赖，自身不依赖任何会话模块。
 * 对外仍统一从 game.session.js 具名导出，本模块导出面是会话内部属地。
 * ============================================================ */
import { sdtDefine } from '../core/sdt-facade.js';
import { MAP } from '../core/mapData.js';
import { FX } from '../core/renderer.fx.js';
import { GameStore } from '../hub/game.store.js';
import { Random } from '../core/random.js';

// 业务依赖由 ESM 装配，不在求值时捕获门面中尚未发布的属性。
// 兼容内部既有导入；GameStore 与页面持有的仍是源模块的同一个对象。
export { MAP, FX };

// ---------- 运行时钩子（基地出发整备/选角页等 run 页面入口反向注入） ----------
/** @type {import('./game.session.kernel.types.js').GameRuntime} */
export const runtime = {
  openClassChoice: () => {},
  openBaseHub: () => {},
  rebuildNotes: () => {},
  resize: () => {},
  showRunTransition: async () => {},
  syncDevVisibility: () => {},
  resumeExtraction: () => ({ ok: false, code: 'EXTRACTION_UNAVAILABLE', message: '撤离整理界面尚未就绪' }),
  resumeChestsOnCell: /** @type {(saved: unknown) => boolean} */ (() => false),
  resumeEventCardChoice: /** @type {() => boolean} */ (() => false),
  resumeBattleRewards: /** @type {(saved: unknown) => boolean} */ (() => false),
  log: () => {},
};

/** @param {Partial<import('./game.session.kernel.types.js').GameRuntime> & { canvas?: HTMLCanvasElement, ctx?: CanvasRenderingContext2D }} hooks */
export function configureGameRuntime(hooks) {
  const ports = hooks || {};
  const { canvas: nextCanvas, ctx: nextContext, log, ...runtimeHooks } = ports;
  Object.assign(runtime, runtimeHooks);
  if (nextCanvas !== undefined) canvas = nextCanvas;
  if (nextContext !== undefined) ctx = nextContext;
  if (typeof log === 'function') runtime.log = log;
}
// 供基地出发整备在确认带入卡牌后打开选角页；通过运行时注入保持 session 不反向依赖 run 模块。
export function requestClassChoice(options) {
  return runtime.openClassChoice(options);
}

// ---------- 会话单例状态 ----------
const store = new GameStore(MAP);
export const game = store.state;
game.entrySupply = null;
game.nodeRewards = {};
game.getSnapshot = () => store.getSnapshot();

// ---------- 工具 ----------
// curLayer 返回运行时层数据（layerData，由生成器按种子产出，含逻辑格/门/入口）
export const curLayer = () => game.layerData[game.layerIdx];
// 结点地图：pos 与结点坐标一律为世界像素（几何唯一来源见 buildDerived 的 nodePos）
export const cellCenter = (li, idx) => ({ ...game.nodePos[li][idx] });
/** @template T @param {T[]} arr @returns {T} */
export const pick = (arr) => arr[Math.floor(Random.random('gameplay') * arr.length)];

/** @template {{w: number}} T @param {T[]} arr @returns {T} */
export const weighted = (arr) => {
  const total = arr.reduce((a, b) => a + b.w, 0);
  let r = Random.random('gameplay') * total;
  for (const e of arr) { r -= e.w; if (r <= 0) return e; }
  return arr[0];
};
game.curLayer = curLayer;
game.log = (...args) => runtime.log(...args);
game.debug = {}; // 调试入口由 game.run.dev.js 等开发工具填充
sdtDefine('game', game);

// ---------- 主画布由 browser adapter 注入；相机由渲染侧经活绑定回写 ----------
/** @type {HTMLCanvasElement} */
export let canvas = null;
/** @type {CanvasRenderingContext2D} */
export let ctx = null;
/** @type {import('../hub/game.store.types.js').CameraPort} */
export let cam;
export let dpr = 1;

export const _set_dpr = (v) => { dpr = v; };
export const _set_cam = (v) => { cam = v; };
