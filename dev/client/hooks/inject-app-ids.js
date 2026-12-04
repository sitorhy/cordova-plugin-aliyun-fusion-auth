#!/usr/bin/env node
'use strict';

// 从本地 app-ids.local.json 注入 Android PackageName / iOS BundleId，
// after_prepare：此时 Cordova 已按 config.xml 生成平台工程，直接改写生成物。

const fs = require('fs');
const path = require('path');

/**
 * hook 官方文档 https://cordova.apache.org/docs/en/latest/guide/appdev/hooks/
 * @param context - 文档描示 context 对大致长这样子  { hook: 'before_plugin_install', opts: {...} }
 */
module.exports = function (context) {
  const projectRoot = context.opts.projectRoot;
  const idsFile = path.join(projectRoot, 'app-ids.local.json');

  if (!fs.existsSync(idsFile)) {
    console.log('[inject-app-ids] 未找到 app-ids.local.json，跳过注入（将使用 config.xml 中的占位标识）');
    return;
  }

  let ids;
  try {
    ids = JSON.parse(fs.readFileSync(idsFile, 'utf8'));
  } catch (err) {
    throw new Error(`[inject-app-ids] app-ids.local.json 解析失败: ${err.message}`);
  }

  context.opts.platforms.forEach((platform) => {
    if (platform === 'android' && ids.androidPackageName) {
      injectAndroid(projectRoot, ids.androidPackageName);
    }
    if (platform === 'ios' && ids.iosBundleId) {
      injectIos(projectRoot, ids.iosBundleId);
    }
  });
};

function injectAndroid(projectRoot, packageName) {
  const platformRoot = path.join(projectRoot, 'platforms', 'android');
  const manifestPath = path.join(platformRoot, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (!fs.existsSync(manifestPath)) return;

  const pkg = packageName.replace(/-/g, '_');
  const manifest = fs.readFileSync(manifestPath, 'utf8');
  const match = manifest.match(/package="([^"]+)"/);
  if (!match) return;

  const oldPkg = match[1];
  if (oldPkg !== pkg) {
    fs.writeFileSync(manifestPath, manifest.replace(`package="${oldPkg}"`, `package="${pkg}"`));
    moveMainActivity(platformRoot, oldPkg, pkg);
  }

  console.log(`[inject-app-ids] Android applicationId -> ${pkg}`);
}

// Gradle 的 applicationId 构建时从 Manifest 读取，但 MainActivity 的源码路径/包名也要跟着改
function moveMainActivity(platformRoot, oldPkg, pkg) {
  const javaRoot = path.join(platformRoot, 'app', 'src', 'main', 'java');
  const oldFile = path.join(javaRoot, ...oldPkg.split('.'), 'MainActivity.java');
  const newFile = path.join(javaRoot, ...pkg.split('.'), 'MainActivity.java');
  if (!fs.existsSync(oldFile) || oldFile === newFile) return;

  const source = fs.readFileSync(oldFile, 'utf8').replace(/package [\w.]+;/, `package ${pkg};`);
  fs.mkdirSync(path.dirname(newFile), { recursive: true });
  fs.writeFileSync(newFile, source);
  fs.unlinkSync(oldFile);

  let dir = path.dirname(oldFile);
  while (dir !== javaRoot && fs.readdirSync(dir).length === 0) {
    fs.rmdirSync(dir);
    dir = path.dirname(dir);
  }
}

function injectIos(projectRoot, bundleId) {
  const platformRoot = path.join(projectRoot, 'platforms', 'ios');
  if (!fs.existsSync(platformRoot)) return;

  const projectDir = fs.readdirSync(platformRoot).find((name) => name.endsWith('.xcodeproj'));
  if (!projectDir) return;

  const pbxprojPath = path.join(platformRoot, projectDir, 'project.pbxproj');
  const pbxproj = fs.readFileSync(pbxprojPath, 'utf8');
  const updated = pbxproj.replace(
    /PRODUCT_BUNDLE_IDENTIFIER = "?[^";\n]+"?;/g,
    `PRODUCT_BUNDLE_IDENTIFIER = ${bundleId};`
  );

  if (updated !== pbxproj) {
    fs.writeFileSync(pbxprojPath, updated);
    console.log(`[inject-app-ids] iOS PRODUCT_BUNDLE_IDENTIFIER -> ${bundleId}`);
  }
}
