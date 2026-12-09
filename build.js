'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = __dirname;
const PLUGIN_DIR = path.join(ROOT, 'dev', 'plugin-projects', 'FusionAuthPlugin');
const DIST_DIR = path.join(ROOT, 'dist');
const CORE_PKG = path.join(ROOT, 'packages', 'core');
const CORE_DIST = path.join(CORE_PKG, 'dist');
const ENTRIES = ['plugin.xml', 'package.json', 'src', 'www'];

for (const entry of ENTRIES) {
  if (!fs.existsSync(path.join(PLUGIN_DIR, entry))) {
    console.error(`[build] 缺少插件源文件: ${path.join(PLUGIN_DIR, entry)}`);
    process.exit(1);
  }
}

// 清场
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

// 复制插件代码
for (const entry of ENTRIES) {
  fs.cpSync(path.join(PLUGIN_DIR, entry), path.join(DIST_DIR, entry), { recursive: true });
}

// 编译核心库并复制编译产物
console.log('[build] 构建 @sitorhy/fusion-auth-core ...');
fs.rmSync(CORE_DIST, { recursive: true, force: true });
execSync('npm run build -w @sitorhy/fusion-auth-core', {
  cwd: ROOT,
  stdio: 'inherit',
});
fs.cpSync(CORE_DIST, path.join(DIST_DIR, 'core'), { recursive: true });
console.log('[build] 核心逻辑已输出到 dist/core/');

// 使用说明：源文件在 core 子项目下，随打包复制到 dist 根
const coreReadme = path.join(CORE_PKG, 'README.md');
if (!fs.existsSync(coreReadme)) {
  console.error(`[build] 缺少使用说明: ${coreReadme}`);
  process.exit(1);
}
fs.cpSync(coreReadme, path.join(DIST_DIR, 'README.md'));
console.log('[build] 使用说明已输出到 dist/README.md');

// 编译框架入口库并复制产物（需在 core 之后：d.ts 生成依赖 core 的类型产物）
const LIB_ENTRIES = [
  { workspace: 'vue2-api', target: 'vue2' },
  { workspace: 'vue3-api', target: 'vue3' },
  { workspace: 'react19-api', target: 'react' },
];
for (const { workspace, target } of LIB_ENTRIES) {
  console.log(`[build] 构建 ${workspace} 组件库 ...`);
  execSync(`npm run build:lib -w ${workspace}`, {
    cwd: ROOT,
    stdio: 'inherit',
  });
  const libDist = path.join(ROOT, 'packages', workspace, 'dist-lib');
  if (!fs.existsSync(libDist)) {
    console.error(`[build] 缺少库产物: ${libDist}`);
    process.exit(1);
  }
  fs.cpSync(libDist, path.join(DIST_DIR, target), { recursive: true });
  console.log(`[build] ${workspace} 产物已输出到 dist/${target}/`);
}

// 后处理：把库产物中对 @sitorhy/fusion-auth-core 的裸引用改为指向 dist/core 的相对路径
// （按每个文件所在目录计算，如 dist/vue3/index.js -> ../core/index.js）
const CORE_RE = /(["'])@sitorhy\/fusion-auth-core\1/g;
const CORE_ENTRY = path.join(DIST_DIR, 'core', 'index.js');
function rewriteCoreRefs(dir) {
  let rewritten = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(m?js|d\.ts)$/.test(entry.name)) continue;
      const src = fs.readFileSync(full, 'utf8');
      if (!CORE_RE.test(src)) continue;
      CORE_RE.lastIndex = 0;
      let rel = path
        .relative(path.dirname(full), CORE_ENTRY)
        .split(path.sep)
        .join('/');
      if (!rel.startsWith('.')) rel = './' + rel;
      fs.writeFileSync(full, src.replace(CORE_RE, (_, q) => `${q}${rel}${q}`));
      rewritten++;
    }
  };
  walk(dir);
  return rewritten;
}
for (const { target } of LIB_ENTRIES) {
  const n = rewriteCoreRefs(path.join(DIST_DIR, target));
  console.log(`[build] dist/${target}: 已重写 ${n} 个文件的 core 引用为相对路径`);
}

// 对齐版本号
const pkg = JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'package.json'), 'utf8'));
const xmlVersion = fs.readFileSync(path.join(DIST_DIR, 'plugin.xml'), 'utf8').match(/<plugin[^>]*\bversion="([^"]+)"/)?.[1];

console.log(`\n[build] ${pkg.name}@${pkg.version} -> dist/`);
if (xmlVersion !== pkg.version) {
  console.warn(`[build] 警告: plugin.xml 版本(${xmlVersion}) 与 package.json 版本(${pkg.version}) 不一致`);
}
