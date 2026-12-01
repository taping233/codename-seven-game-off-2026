/* shared.js —— 零依赖纯工具，任意模块均可直接导入，无顶层全局门面解引用。 */
// @ts-check
// esc/escAttr 统一转义 & < > " ' 五字符；各消费方直接导入权威实现。
// preparation.view 保留空值策略包装，转义算法仍由本模块维护。
/** @type {Record<string, string>} */
const ESCAPE_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {unknown} value @returns {string} */
const esc = (value) => String(value).replace(/[&<>"']/g, character => ESCAPE_ENTITIES[character]);
/** @param {unknown} value @returns {string} */
const escAttr = (value) => esc(value);

// 深拷贝唯一权威（2026-09-28 自 hub/commands.shared.js 下沉）：空值直返不动
// （battle.engine cloneData 语义，严格超集——undefined 入参原实现会抛错）。
// 放 core 层让 battle 域也能用（架构禁 battle→hub 反向依赖），
// hub/commands.shared.js 转发导出保持八个命令文件 import 面不变。
/** @template T @param {T} value @returns {T} */
const clone = value => value == null ? value : /** @type {T} */ (JSON.parse(JSON.stringify(value)));

// 只接受有限数值或非空数值字符串，避免 Number 对数组、对象、布尔值的隐式转换。
/** @param {unknown} value @returns {number | null} */
function finiteNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export { clone, esc, escAttr, finiteNumber };
