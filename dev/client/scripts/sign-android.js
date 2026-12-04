#!/usr/bin/env node
'use strict';

// 从 app-ids.local.json 读取签名密钥别名并对 APK 签名。
// 密码不入库，通过环境变量传入：KEYSTORE_PASS（必填）、KEY_PASS（可选，默认同库密码）。

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const projectRoot = path.resolve(__dirname, '..');
const idsFile = path.join(projectRoot, 'app-ids.local.json');

if (!fs.existsSync(idsFile)) {
  console.error(`[sign] 缺少 ${idsFile}`);
  process.exit(1);
}

let ids;
try {
  ids = JSON.parse(fs.readFileSync(idsFile, 'utf8'));
} catch (err) {
  console.error(`[sign] app-ids.local.json 解析失败: ${err.message}`);
  process.exit(1);
}

const keyAlias = ids.androidKeyAlias;
if (!keyAlias) {
  console.error('[sign] app-ids.local.json 缺少 androidKeyAlias');
  process.exit(1);
}

const keystorePath = path.resolve(projectRoot, process.env.KEYSTORE_PATH || 'my-release-key.keystore');
if (!fs.existsSync(keystorePath)) {
  console.error(`[sign] 密钥库不存在: ${keystorePath}（可通过 KEYSTORE_PATH 指定）`);
  process.exit(1);
}

const apkPath = path.resolve(
  projectRoot,
  process.argv[2] || 'platforms/android/app/build/outputs/apk/debug/app-debug.apk'
);
if (!fs.existsSync(apkPath)) {
  console.error(`[sign] APK 不存在: ${apkPath}`);
  process.exit(1);
}

if (!process.env.KEYSTORE_PASS && !ids.keystorePass) {
  console.error('[sign] 请在 app-ids.local.json 填写 keystorePass（或设置环境变量 KEYSTORE_PASS）');
  process.exit(1);
}

// 密码只注入给 apksigner 子进程，仍以 env: 引用传递，避免出现在命令行
const childEnv = { ...process.env };
if (ids.keystorePass) {
  childEnv.KEYSTORE_PASS = ids.keystorePass;
}
if (ids.keyPass) {
  childEnv.KEY_PASS = ids.keyPass;
}

const args = [
  'sign',
  '--ks', keystorePath,
  '--ks-key-alias', keyAlias,
  '--ks-pass', 'env:KEYSTORE_PASS'
];
if (childEnv.KEY_PASS) {
  args.push('--key-pass', 'env:KEY_PASS');
}
args.push(apkPath);

const apksigner = __dirname + path.sep + "apksigner"

const result = spawnSync(apksigner, args, {
  stdio: 'inherit',
  env: childEnv,
  shell: process.platform === 'win32'
});

if (result.error) {
  console.error(`[sign] 无法启动 ${apksigner}: ${result.error.message}（可通过 APKSIGNER 指定路径）`);
  process.exit(1);
}

process.exit(result.status === null ? 1 : result.status);
