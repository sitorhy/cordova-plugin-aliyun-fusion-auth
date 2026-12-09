'use strict';

// 可选后处理脚本：用 sdk/ 目录下最新的阿里云融合认证 SDK 更新 dist 构建产物。
// 与 build.js 相互独立，在 npm run build 之后按需执行：
//   node update-sdk.js                       # 更新全部平台（同一平台多个 zip 时取版本号最大的）
//   node update-sdk.js --platform android    # 只更新 Android
//   node update-sdk.js --platform ios        # 只更新 iOS
// 前提：dist/ 已存在（先跑 npm run build），sdk/ 内放的是需要集成的最新 zip。

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = __dirname;
const SDK_DIR = path.join(ROOT, 'sdk');
const DIST_DIR = path.join(ROOT, 'dist');

const args = process.argv.slice(2);
const onlyPlatform = (() => {
  const i = args.indexOf('--platform');
  if (i === -1) return null;
  const v = args[i + 1];
  if (v !== 'android' && v !== 'ios') {
    console.error('[sdk] --platform 只支持 android 或 ios');
    process.exit(1);
  }
  return v;
})();

if (!fs.existsSync(DIST_DIR)) {
  console.error(`[sdk] 缺少构建产物目录 ${DIST_DIR}，请先执行 npm run build`);
  process.exit(1);
}

const PLATFORMS = [
  { key: 'android', pattern: /^fusionAuthSDK_APP_Android_v(\d+(?:\.\d+)*)/, label: 'Android SDK' },
  { key: 'ios', pattern: /^fusionAuthSDK_APP_iOS_v(\d+(?:\.\d+)*)/, label: 'iOS SDK' },
];

// 从文件名解析版本号并比较，取最新的一个 zip
function findLatestZip(pattern) {
  const candidates = fs
    .readdirSync(SDK_DIR)
    .filter((f) => f.endsWith('.zip') && pattern.test(f))
    .map((f) => ({ f, v: pattern.exec(f)[1].split('.').map(Number) }));
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    for (let i = 0; i < Math.max(a.v.length, b.v.length); i++) {
      const d = (b.v[i] ?? 0) - (a.v[i] ?? 0);
      if (d !== 0) return d;
    }
    return a.f.localeCompare(b.f);
  });
  return candidates[0].f;
}

// zip 内统一是 <根名>/SDK/**，另可能有 ReleaseNote.txt / 其他文档
function findZipRoot(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const root = entries.find((e) => e.isDirectory());
  if (!root || !fs.existsSync(path.join(dir, root.name, 'SDK'))) {
    console.error(`[sdk] 解压结果异常，未找到 <根目录>/SDK 结构: ${dir}`);
    process.exit(1);
  }
  return path.join(dir, root.name);
}

function replaceDir(src, dest) {
  if (!fs.existsSync(src)) {
    console.warn(`[sdk] 源不存在，跳过: ${path.relative(SDK_DIR, src)}`);
    return false;
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
  console.log(`[sdk] 替换 ${path.relative(DIST_DIR, dest)}`);
  return true;
}

function updateAndroid(zipRoot) {
  const sdk = path.join(zipRoot, 'SDK');

  // 主 SDK aar：文件名内嵌版本号，整体替换后还需改写 plugin.xml
  const aars = fs.readdirSync(sdk).filter((f) => /^fusionauth-.*\.aar$/.test(f));
  if (aars.length !== 1) {
    console.error(`[sdk] Android aar 数量异常(${aars.length})，请检查 zip: ${aars.join(', ')}`);
    process.exit(1);
  }
  fs.rmSync(path.join(DIST_DIR, 'src', 'android', 'libs'), {
    recursive: true,
    force: true,
  });
  fs.cpSync(sdk, path.join(DIST_DIR, 'src', 'android', 'libs'), {
    recursive: true,
    filter: (src) => path.basename(src) !== 'ReleaseNote.txt',
  });
  console.log(`[sdk] 替换 src/android/libs/ (${aars[0]} + umeng)`);

  return { aarName: aars[0] };
}

function updateIos(zipRoot) {
  const iosDir = path.join(DIST_DIR, 'src', 'ios');
  replaceDir(path.join(zipRoot, 'SDK', 'xcframework'), path.join(iosDir, 'SDK', 'xcframework'));
  replaceDir(path.join(zipRoot, 'SDK', 'framework'), path.join(iosDir, 'SDK', 'framework'));
  const note = path.join(zipRoot, 'ReleaseNote.txt');
  if (fs.existsSync(note)) {
    fs.cpSync(note, path.join(iosDir, 'ReleaseNote.txt'));
    console.log('[sdk] 更新 src/ios/ReleaseNote.txt');
  }
}

// 只改 lib-file 的 src 指向（aar 文件名含版本号），路径统一用 POSIX 分隔符
function patchPluginXml(aarName) {
  const xmlPath = path.join(DIST_DIR, 'plugin.xml');
  const xml = fs.readFileSync(xmlPath, 'utf8');
  const out = xml.replace(
    /<lib-file\s+src="([^"]*?)([^"\/\\]+\.aar)"/g,
    (m, dir) => `<lib-file src="${dir.replace(/\\/g, '/')}${aarName}"`
  );
  if (out === xml) {
    console.warn(`[sdk] plugin.xml 未找到 <lib-file ...aar>，未改动`);
    return;
  }
  fs.writeFileSync(xmlPath, out);
  console.log(`[sdk] plugin.xml lib-file -> src/android/libs/${aarName}`);
}

const tmps = [];
try {
  for (const p of PLATFORMS) {
    if (onlyPlatform && onlyPlatform !== p.key) continue;
    const zip = findLatestZip(p.pattern);
    if (!zip) {
      console.error(`[sdk] ${p.label} 未找到对应 zip（sdk/${p.pattern.source}...）`);
      process.exit(1);
    }
    const version = p.pattern.exec(zip)[1];
    console.log(`[sdk] ${p.label}: ${zip} (v${version})`);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-sdk-'));
    tmps.push(tmp);
    execFileSync('unzip', ['-q', '-o', path.join(SDK_DIR, zip), '-d', tmp], { stdio: 'pipe' });
    const zipRoot = findZipRoot(tmp);

    let aarName = null;
    if (p.key === 'android') aarName = updateAndroid(zipRoot).aarName;
    else updateIos(zipRoot);

    if (p.key === 'android') patchPluginXml(aarName);
    console.log(`[sdk] ${p.label} v${version} 已更新到 dist/`);
  }
} finally {
  for (const tmp of tmps) fs.rmSync(tmp, { recursive: true, force: true });
}
