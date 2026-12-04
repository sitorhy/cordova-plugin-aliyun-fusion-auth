'use strict';

// 将 dev/plugin-projects/FusionAuthPlugin 组装为可发布的 npm 包，输出到 dist/
// 使用：node build.js → cd dist → npm publish

const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const PLUGIN_DIR = path.join(ROOT, 'dev', 'plugin-projects', 'FusionAuthPlugin');
const DIST_DIR = path.join(ROOT, 'dist');
const ENTRIES = ['plugin.xml', 'package.json', 'src', 'www'];

for (const entry of ENTRIES) {
  if (!fs.existsSync(path.join(PLUGIN_DIR, entry))) {
    console.error(`[build] 缺少插件源文件: ${path.join(PLUGIN_DIR, entry)}`);
    process.exit(1);
  }
}

fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

for (const entry of ENTRIES) {
  fs.cpSync(path.join(PLUGIN_DIR, entry), path.join(DIST_DIR, entry), { recursive: true });
}

const pkg = JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'package.json'), 'utf8'));
const xmlVersion = fs.readFileSync(path.join(DIST_DIR, 'plugin.xml'), 'utf8').match(/<plugin[^>]*\bversion="([^"]+)"/)?.[1];

console.log(`[build] ${pkg.name}@${pkg.version} -> dist/`);
if (xmlVersion !== pkg.version) {
  console.warn(`[build] 警告: plugin.xml 版本(${xmlVersion}) 与 package.json 版本(${pkg.version}) 不一致`);
}
console.log('[build] 发布: cd dist && npm publish');
