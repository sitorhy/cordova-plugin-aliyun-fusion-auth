'use strict';

// 将 dev/plugin-projects/FusionAuthPlugin 组装为可发布的 npm 包，输出到 dist/
// 同时构建 core workspace（@sitorhy/fusion-auth-core）并把产物纳入 dist/core/
// 使用：node build.js → cd dist → npm publish

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = __dirname;
const PLUGIN_DIR = path.join(ROOT, 'dev', 'plugin-projects', 'FusionAuthPlugin');
const DIST_DIR = path.join(ROOT, 'dist');
const CORE_PKG = path.join(ROOT, 'packages', 'core');
const CORE_DIST = path.join(CORE_PKG, 'dist');
const ENTRIES = ['plugin.xml', 'package.json', 'src', 'www'];

// ─── 1. 检查插件源文件 ───────────────────────────────────────────────
for (const entry of ENTRIES) {
  if (!fs.existsSync(path.join(PLUGIN_DIR, entry))) {
    console.error(`[build] 缺少插件源文件: ${path.join(PLUGIN_DIR, entry)}`);
    process.exit(1);
  }
}

// ─── 2. 清空 dist 并复制插件静态资源 ──────────────────────────────────
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

for (const entry of ENTRIES) {
  fs.cpSync(path.join(PLUGIN_DIR, entry), path.join(DIST_DIR, entry), { recursive: true });
}

// ─── 3. 构建 core workspace 包（js + d.ts） ──────────────────────────
console.log('[build] 构建 @sitorhy/fusion-auth-core ...');
fs.rmSync(CORE_DIST, { recursive: true, force: true });
execSync('npm run build -w @sitorhy/fusion-auth-core', {
  cwd: ROOT,
  stdio: 'inherit',
});

// ─── 4. 复制 core 产物到 dist/core/ ──────────────────────────────────
fs.cpSync(CORE_DIST, path.join(DIST_DIR, 'core'), { recursive: true });
console.log('[build] 核心逻辑已输出到 dist/core/');

// ─── 5. 汇总信息 ─────────────────────────────────────────────────────
const pkg = JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'package.json'), 'utf8'));
const xmlVersion = fs.readFileSync(path.join(DIST_DIR, 'plugin.xml'), 'utf8').match(/<plugin[^>]*\bversion="([^"]+)"/)?.[1];

console.log(`\n[build] ${pkg.name}@${pkg.version} -> dist/`);
if (xmlVersion !== pkg.version) {
  console.warn(`[build] 警告: plugin.xml 版本(${xmlVersion}) 与 package.json 版本(${pkg.version}) 不一致`);
}
console.log('[build] 发布: cd dist && npm publish');
