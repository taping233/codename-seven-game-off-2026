import { defineConfig } from 'vite';
import TestTimingReporter from './scripts/test-timing-reporter.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync, chmodSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectVerifiedRuntimeAssetAliases } from './scripts/runtime-asset-aliases.mjs';
import { minifyStandaloneCssAssets } from './scripts/css-asset-minification.mjs';
import { componentScopesPlugin } from './scripts/css-component-scopes.mjs';
import { serializeAssetManifest } from './scripts/asset-manifest-source.mjs';
import {
  collectUnreferencedDevelopmentSfxPrefixes, fontLicenseFileNames,
  shouldPublishRuntimeAsset, includeRuntimeThumbnailMetadata, RUNTIME_ASSET_DIRS,
} from './scripts/runtime-asset-publication.mjs';
import {
  assertExcludedRuntimeAssetReferences, assertRuntimeExclusionPlanUnchanged,
  collectReviewedRuntimeAssetExclusions,
} from './scripts/runtime-asset-redundancy.mjs';

// 逐文件读写拷贝：copyFileSync 在 Windows 下对只读源文件会 EPERM，read+write 则正常
function copyDir(src, dest, relativePrefix = '', excludedPrefixes = new Set()) {
  if (!shouldPublishRuntimeAsset(relativePrefix, excludedPrefixes, reviewedRuntimeAssetExclusions)) return;
  mkdirSync(dest, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dest, e.name);
    const relativeAsset = relativePrefix ? `${relativePrefix}/${e.name}` : e.name;
    if (e.isDirectory()) copyDir(s, d, relativeAsset, excludedPrefixes);
    else {
      if (!shouldPublishRuntimeAsset(relativeAsset, excludedPrefixes, reviewedRuntimeAssetExclusions)) continue;
      if (getAliasedDuplicateAssets().has(relativeAsset)) continue;
      // 只读残留会令 writeFileSync EPERM，且 rmSync 对只读文件静默失败，先清属性再删
      try { chmodSync(d, 0o666); } catch { /* 不存在则忽略 */ }
      rmSync(d, { force: true });
      writeFileSync(d, readFileSync(s));
    }
  }
}

function clearGeneratedDir(dir) {
  const expectedParent = path.join(ROOT, 'desktop-app');
  const relative = path.relative(expectedParent, dir);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !path.basename(dir).startsWith('game')) {
    throw new Error(`Refusing to clear unexpected build directory: ${dir}`);
  }
  if (!existsSync(dir)) return;
  // node 的 rmSync 在部分环境下会静默失败（不删除也不报错），旧哈希产物因此逐次堆积；
  // 改用系统原生命令删除，删除后必须校验目录确实消失；失败时停止，避免混叠旧产物。
  const nativeRemove = process.platform === 'win32'
    ? `rd /s /q "${dir}"`
    : `rm -rf "${dir}"`;
  try { execSync(nativeRemove, { stdio: 'ignore' }); } catch { /* 由下方 existsSync 兜底校验 */ }
  if (existsSync(dir)) {
    throw new Error(`旧产物目录清理失败，构建已停止：${dir}`);
  } else {
    console.log(`[assets] cleared generated directory: ${dir}`);
  }
}

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const GAME_ROOT = path.join(ROOT, 'game');
const OUT_DIR = process.env.SDT_BUILD_OUT_DIR
  ? path.resolve(ROOT, process.env.SDT_BUILD_OUT_DIR)
  : path.join(ROOT, 'desktop-app', 'game');
const ASSETS_ROOT = path.join(GAME_ROOT, 'assets');
const RUNTIME_ASSET_PREFIXES = RUNTIME_ASSET_DIRS.map(dir => dir.split(path.sep).join('/') + '/');
const IMAGE_EXT_RE = /\.(webp|png|jpe?g|gif|svg)$/i;
const ITEM_ART_ALIAS = Object.freeze({ id: 'tt-token-color', target: 'cmtmvq6ss84l' });
let aliasedDuplicateAssets = null;
let verifiedRuntimeAssetAliases = null;
let reviewedRuntimeAssetExclusions = new Set();
let configuredRuntimeAssetExclusions = null;

function getVerifiedRuntimeAssetAliases() {
  if (!verifiedRuntimeAssetAliases) verifiedRuntimeAssetAliases = collectVerifiedRuntimeAssetAliases(ASSETS_ROOT);
  return verifiedRuntimeAssetAliases;
}

// 已核验的宝箱/立绘帧及权威 itemArt 等字节别名，从发布清单与副本中省略旧键文件。
// 完整配置时若映射已恢复或源文件分歧，则保留两份；构建阶段内变化须重新配置。
function collectAliasedDuplicateAssets(aliases) {
  const duplicates = new Set(aliases.keys());
  const mapping = JSON.parse(readFileSync(path.join(GAME_ROOT, 'data', 'art-mapping.json'), 'utf8'));
  if (mapping.itemArt?.[ITEM_ART_ALIAS.id] !== ITEM_ART_ALIAS.target) return duplicates;
  for (const prefix of ['cards/items', 'thumbs/cards/items']) {
    const oldAsset = `${prefix}/${ITEM_ART_ALIAS.id}.webp`;
    const targetAsset = `${prefix}/${ITEM_ART_ALIAS.target}.webp`;
    const oldPath = path.join(ASSETS_ROOT, ...oldAsset.split('/'));
    const targetPath = path.join(ASSETS_ROOT, ...targetAsset.split('/'));
    if (existsSync(oldPath) && existsSync(targetPath)
      && readFileSync(oldPath).equals(readFileSync(targetPath))) duplicates.add(oldAsset);
  }
  return duplicates;
}

function getAliasedDuplicateAssets() {
  if (!aliasedDuplicateAssets) aliasedDuplicateAssets = collectAliasedDuplicateAssets(getVerifiedRuntimeAssetAliases());
  return aliasedDuplicateAssets;
}

function collectRuntimeAssetAliasPlan() {
  // Fresh evidence, independent of both the scanner's result and active caches.
  const aliases = new Map(collectVerifiedRuntimeAssetAliases(ASSETS_ROOT));
  return { aliases, omitted: new Set(collectAliasedDuplicateAssets(aliases)) };
}

function assertRuntimeAssetAliasPlanUnchanged(expected, actual, phase) {
  const sameAliases = expected.aliases.size === actual.aliases.size
    && [...expected.aliases].every(([alias, canonical]) => actual.aliases.has(alias) && actual.aliases.get(alias) === canonical);
  const sameOmissions = expected.omitted.size === actual.omitted.size
    && [...expected.omitted].every(asset => actual.omitted.has(asset));
  if (!sameAliases || !sameOmissions) {
    throw new Error(`[assets] ${phase}: runtime asset alias/omission plan changed; restart with a fresh build configuration.`);
  }
}

// 递归收集目录下图片文件，返回相对 assets/ 的 POSIX 路径
function collectImageFiles(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) found.push(...collectImageFiles(path.join(dir, e.name), rel));
    else if (IMAGE_EXT_RE.test(e.name)) found.push(rel);
  }
  return found;
}

// 卡面缩略图清单（assets/thumbs/**，由 game/tools/bake-card-thumbs.cjs 烘焙）：
// art.js 靠它判断某张图有没有缩略图变体，没有就回退原图，不会打 404。
// 这里重写一份是为了新增/删除缩略图后无需手动同步；thumbs 目录不存在时写出空清单。
function writeThumbManifest() {
  const omittedAliases = getAliasedDuplicateAssets();
  const files = collectImageFiles(path.join(GAME_ROOT, 'assets', 'thumbs'))
    .filter(file => shouldPublishRuntimeAsset(`thumbs/${file}`, [], reviewedRuntimeAssetExclusions)
      && includeRuntimeThumbnailMetadata(file, omittedAliases, getVerifiedRuntimeAssetAliases())).sort();
  const target = path.join(GAME_ROOT, 'src', 'generated', 'thumb-manifest.js');
  writeFileSync(
    target,
    serializeAssetManifest(files, { header:
      `// AUTO-GENERATED by vite.config.js (writeThumbManifest) / game/tools/bake-card-thumbs.cjs — 勿手改。\n`
      + `// 卡面缩略图清单：assets/thumbs/ 下全部图片（相对 thumbs/ 的 POSIX 路径）。\n` }),
  );
  console.log(`[assets] thumb manifest: ${files.length} images -> ${path.relative(ROOT, target)}`);
}

// 构建版本号（迭代评审 09-20 D-P2）：只取 version.json 的版本号，不再拼 Date.now()——
// 时间戳会让每次构建的全部资产 URL 变更，频繁构建下等效全量缓存失效；
// 版本随发版推进即失效，查询参数由 copyStatic.closeBundle 的产物级重写统一补齐
function buildVersion() {
  try {
    const { version } = JSON.parse(readFileSync(path.join(GAME_ROOT, 'version.json'), 'utf8'));
    return `${version}`;
  } catch {
    return 'dev';
  }
}

// 静态引用与动态 assetUrl 引用统一落到同一份稳定路径。
// 过去静态引用输出 hash 文件、copyStatic 又复制原文件，单次构建会白白多出约 10MB。
function assetFileName(assetInfo) {
  const originals = assetInfo.originalFileNames || [];
  for (const original of originals) {
    // Vite/Rollup 报告的是相对 root(game/) 的路径，不是相对仓库根目录。
    const absolute = path.isAbsolute(original) ? original : path.resolve(GAME_ROOT, original);
    const relative = path.relative(ASSETS_ROOT, absolute).split(path.sep).join('/');
    if (relative.startsWith('../') || path.isAbsolute(relative)) continue;
    if (RUNTIME_ASSET_PREFIXES.some(prefix => relative.startsWith(prefix))) return `assets/${getVerifiedRuntimeAssetAliases().get(relative) || relative}`;
  }
  return 'assets/[name]-[hash][extname]';
}

// 只复制无法由 Vite 静态分析的动态资源族；其余图片、场景和音乐交给
// new URL(..., import.meta.url) / CSS 管线哈希，避免产物同时保留哈希版和原始版。
function copyStatic() {
  let aliasPlan = null;
  return {
    name: 'copy-static',
    apply: 'build',
    config(_config, { command }) {
      verifiedRuntimeAssetAliases = null;
      aliasedDuplicateAssets = null;
      aliasPlan = null;
      reviewedRuntimeAssetExclusions = command === 'build'
        ? collectReviewedRuntimeAssetExclusions(ROOT).excludedAssets : new Set();
      configuredRuntimeAssetExclusions = command === 'build'
        ? new Set(reviewedRuntimeAssetExclusions) : null;
      if (command === 'build') {
        aliasPlan = collectRuntimeAssetAliasPlan();
        verifiedRuntimeAssetAliases = new Map(aliasPlan.aliases);
        aliasedDuplicateAssets = new Set(aliasPlan.omitted);
      }
      return {
        define: {
          __RUNTIME_ASSET_ALIASES__: JSON.stringify(command === 'build'
            ? Object.fromEntries([...getVerifiedRuntimeAssetAliases()]
              .filter(([alias, canonical]) => !reviewedRuntimeAssetExclusions.has(alias) && !reviewedRuntimeAssetExclusions.has(canonical))
              .map(([alias, canonical]) => [`assets/${alias}`, `assets/${canonical}`]))
            : {}),
        },
      };
    },
    buildStart() {
      // Define injection already used this plan. Recheck before any cleanup or
      // manifest writes; never silently refresh one half of a configured build.
      const freshAliasPlan = collectRuntimeAssetAliasPlan();
      if (aliasPlan) assertRuntimeAssetAliasPlanUnchanged(aliasPlan, freshAliasPlan, 'buildStart');
      const publication = collectReviewedRuntimeAssetExclusions(ROOT);
      // The injected alias dictionary and thumbnail manifest must describe the
      // same selection. Changed sources require a fresh build configuration.
      if (configuredRuntimeAssetExclusions) {
        assertRuntimeExclusionPlanUnchanged(configuredRuntimeAssetExclusions, publication.excludedAssets);
      }
      // Direct hook callers without config establish their initial plan here.
      aliasPlan = freshAliasPlan;
      verifiedRuntimeAssetAliases = new Map(aliasPlan.aliases);
      aliasedDuplicateAssets = new Set(aliasPlan.omitted);
      reviewedRuntimeAssetExclusions = publication.excludedAssets;
      for (const warning of publication.warnings) console.warn(`[assets] ${warning}`);
      console.log(`[assets] reviewed unused production images omitted: ${reviewedRuntimeAssetExclusions.size}`);
      clearGeneratedDir(OUT_DIR);
      console.log(`[assets] cleared generated directory: ${OUT_DIR}`);
      // 模块解析前重写缩略图索引，保证本次构建的新增/删除立即生效。
      writeThumbManifest();
    },
    closeBundle() {
      // Rollup may already have emitted files. Reject before copy/version writes;
      // this relationship guard does not freeze bytes or eliminate scan/copy races.
      if (aliasPlan) assertRuntimeAssetAliasPlanUnchanged(aliasPlan, collectRuntimeAssetAliasPlan(), 'closeBundle');
      const srcAssets = path.join(GAME_ROOT, 'assets');
      const runtimeModules = typeof this?.getModuleIds === 'function'
        ? [...this.getModuleIds()].map(id => this.getModuleInfo(id)).filter(Boolean)
        : null;
      assertRuntimeExclusionPlanUnchanged(reviewedRuntimeAssetExclusions,
        collectReviewedRuntimeAssetExclusions(ROOT).excludedAssets);
      assertExcludedRuntimeAssetReferences(runtimeModules, reviewedRuntimeAssetExclusions);
      const excludedPrefixes = collectUnreferencedDevelopmentSfxPrefixes(runtimeModules, srcAssets);
      for (const relativeDir of RUNTIME_ASSET_DIRS) {
        const source = path.join(srcAssets, relativeDir);
        if (existsSync(source)) copyDir(source, path.join(OUT_DIR, 'assets', relativeDir), relativeDir.split(path.sep).join('/'), excludedPrefixes);
      }
      if (excludedPrefixes.size) console.log(`[assets] omitted unused development SFX libraries: ${[...excludedPrefixes].join(', ')}`);
      const fontLicenses = fontLicenseFileNames(srcAssets);
      if (fontLicenses.length) {
        const target = path.join(OUT_DIR, 'assets', 'fonts');
        mkdirSync(target, { recursive: true });
        for (const name of fontLicenses) writeFileSync(path.join(target, name), readFileSync(path.join(srcAssets, 'fonts', name)));
      }
      console.log(`[assets] font license documents copied verbatim: ${fontLicenses.length}`);
      writeFileSync(path.join(OUT_DIR, 'version.json'), readFileSync(path.join(GAME_ROOT, 'version.json')));
      patchAssetVersions();
      // 哨兵：正常构建产出 1 个入口 + 1 个异步 index chunk（共 2 个）；更多说明旧产物未清掉
      const jsDir = path.join(OUT_DIR, 'assets', 'js');
      if (existsSync(jsDir)) {
        const entries = readdirSync(jsDir).filter(name => /^index-.*\.js$/.test(name));
        if (entries.length > 2) {
          console.warn(`[assets] WARNING: 产物中出现 ${entries.length} 个 index bundle（应为 2 个），旧产物未清理干净: ${entries.join(', ')}`);
        }
      }
    },
  };
}

// 产物级静态资产缓存失效（迭代评审 09-20 D-P1/P2）：构建完成后重写 OUT_DIR 内的 JS/CSS，
// 给静态资产引用统一补 ?v=<version.json 版本>。只命中两种模式（引擎岗 R2 终裁口径）——
//   ① JS 内 new URL("assets/…") 字面量（Vite 打包后的静态引用）
//   ② CSS 内 url(…assets/…)
// 其余字符串（含运行时经 assetUrl() 自拼 ?v= 的 RUNTIME 路径）一律不碰，避免双版本参数；
// 版本号取 version.json（无时间戳），随发版推进即失效，频繁构建不产生缓存抖动。
function patchAssetVersions() {
  const version = buildVersion();
  const JS_RE = /new URL\((['"])(\.\/)?(assets\/[^'"]+?\.(?:webp|png|jpe?g|gif|svg|mp3|ogg|wav))\1/g;
  const CSS_RE = /url\((['"]?)([^)'"]*?assets\/[^)'"]+?\.(?:webp|png|jpe?g|gif|svg|mp3|ogg|wav|woff2?|ttf))\1\)/g;
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      if (!/\.(js|css)$/.test(e.name)) continue;
      const isCss = e.name.endsWith('.css');
      const before = readFileSync(full, 'utf8');
      const after = isCss
        ? before.replace(CSS_RE, (m, q, p) => p.includes('?v=') ? m : `url(${q}${p}?v=${version}${q})`)
        : before.replace(JS_RE, (m, q, dot, p) => p.includes('?v=') ? m : `new URL(${q}${dot || ''}${p}?v=${version}${q}`);
      if (after !== before) { writeFileSync(full, after); }
    }
  };
  walk(OUT_DIR);
  console.log(`[assets] asset URLs versioned: ?v=${version}`);
}

const NODE_TEST_GLOB = 'tests/{acceptance-gate,agent-compare-provenance,agent-run-provenance,bag-architecture,bag-return-hook,base-departure,base-mutation-types,base-progression-commands,battle-card-inspection,battle-discover-candidates,battle-discover-state,battle-hand-selection-rules,battle-modules,battle-preview-amount,battle-pure-rules,battle-resolution,battle-runtime-state-guard,battle-selection-flow-boundary,battle-settlement-types,battle-snapshot-types,battle-snapshot,battle-victory-progress,card-render-context,card-rules-schema,cards-catalog,characters,combat,commands-shared-contract,cov-motion-primitives,docs-consistency,e6-card-rules-types,encounter-meta,exp003-extraction-pocket-copy,extraction-preview,game-hub-preparation-feature,game-session-browser-boundary,game-store-snapshot,game-store-types,hand-cost-patterns,hub-flow-regression,layered-map-generator,m-execute-consume,m-hosted-contract,m03-home,m04-preview-contract,m04-visual-pack,m06-preparation,m1-data,m2-data,m3-data,m4-data,m5-data,m6-data,m7-data,m8-data,map-connectivity,map-rng-bit-equivalence,mech-sentences,multi-hit-retarget,narrative-coverage,narrative,nest-runemaster,perf-ledger-port-occupancy,photo-studio-presentation,premium-ui-pages,r2a-recovery,r5a-map-snapshot,r5b-dev-info,r5b-route-overlay,r7a-encounter-selector,random,recoverable-pair-contract,recoverable-pair-types,render-scheduler,rule-config,schema-op-coverage,selftest-paths,sound-bank,sound-policy,soundscape,suggestions-store,u4-nightshift-guards,ui-accessibility-regression,vite-card-chunk,workflow-cli-integration,workflow-dependencies,workflow-handoff,workflow-index,workflow-memory,workflow-scope,workflow-staged,workflow-task,workflow-tools}.test.js';

export default defineConfig({
  root: GAME_ROOT,
  base: './',
  publicDir: false,
  css: { postcss: { plugins: [componentScopesPlugin()] } },
  define: {
    __BUILD_VERSION__: JSON.stringify(buildVersion()),
  },
  test: {
    root: ROOT,
    reporters: ['dot', new TestTimingReporter()],
    environment: 'jsdom',
    // 进程孵化型测试（git/node spawn 的流程夹具）在全量并发满载下会抖超 5s 默认上限（10-03 冻结门实测
    // impact-query/workflow-ship/workflow-staged 轮流抖红）；超时只是上限不是放水，真挂死仍在 20s 显红。
    testTimeout: 20_000,
    // 进程隔离执行测试；纯逻辑测试使用 Node 项目，其余默认 jsdom。
    pool: 'forks',
    // 每个DOM worker独立加载jsdom与游戏模块；高逻辑核数主机也限制并发进程，避免内存争用拖住RPC回报。
    maxWorkers: Math.max(1, Math.min(4, availableParallelism() - 1)),
    // 纯 Node 清单与 DOM 其余集互斥；新增文件默认 jsdom，文件级环境声明仍生效。
    // 两个项目继承本配置的进程池、并发与超时，避免配置漂移或重复收集。
    projects: [
      { extends: true, test: { name: 'node', environment: 'node', include: [NODE_TEST_GLOB] } },
      { extends: true, test: { name: 'dom', environment: 'jsdom', include: ['tests/**/*.test.js'], exclude: [NODE_TEST_GLOB] } },
    ],
  },
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    // 音频/图片一律出文件，不内联 base64（桌面端 file 协议下更稳，也便于缓存）
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/js/[name]-[hash].js',
        chunkFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: assetFileName,
        // 大依赖各自成 chunk：主入口回到 500kB 以下，且库不升级时哈希稳定利于缓存。
        // three 分支删除（迭代评审 09-20 D-P3）：three 为死依赖已移除，规则永不命中徒增误导
        manualChunks(id) {
          const normalized = id.replace(/[\\/]/g, '/');
          // 卡牌定义与目录解析是稳定内容数据层：独立缓存，但仍是静态启动依赖，
          // perf-budget 的首屏总量会继续完整计入该 chunk。
          if (/\/game\/src\/(?:cards\/cards\.(?:data|catalog|consts)|core\/data-loader)\.js$/.test(normalized)) return 'game-card-catalog';
          // Canvas 兼容只在 WebGL 不可用时加载；不可并回普通 renderer 预载块。
          if (/\/node_modules\/(?:pixi\.js-legacy\/|@pixi\/canvas-)/.test(normalized)) return 'vendor-render-canvas';
          if (/[\\/]node_modules[\\/](pixi\.js|@pixi)[\\/]/.test(id)) return 'vendor-render';
          if (/[\\/]node_modules[\\/]inkjs[\\/]/.test(id)) return 'vendor-narrative';
          if (/[\\/]node_modules[\\/](howler|motion)[\\/]/.test(id)) return 'vendor-runtime';
        },
      },
    },
  },
  plugins: [copyStatic(), minifyStandaloneCssAssets()],
});
