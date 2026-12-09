import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import fs from 'node:fs'
import path from 'node:path'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))
const devClientRoot = path.resolve(projectRoot, '../../dev/client')

// Cordova 插件，用于在开发时代理 cordova.js 和插件 JS 文件（参考 dev/web 同名插件）
const cordovaPlugin = (): Plugin => {
  // 定义 Cordova 各平台 www 目录的路径
  const platformWwwAndroid = path.resolve(
    devClientRoot,
    'platforms/android/platform_www'
  );
  const platformWwwIOS = path.resolve(
    devClientRoot,
    'platforms/ios/platform_www'
  );

  // iOS 平台专用 cordova 核心文件路径
  const cordovaMacPath = path.resolve(projectRoot, 'public/cordova_mac.js');
  const cordovaPluginMacPath = path.resolve(
    projectRoot,
    'public/cordova_plugins_mac.js'
  );

  // 根据 User-Agent 判断是否为 iOS 设备
  // 如果是 PC 浏览器模拟为 iPhone 设备也会命中该链路，切换 UA 即可切回 android 链路
  const isIOSDevice = (userAgent: string): boolean => {
    return /iPhone|iPad|iPod/i.test(userAgent);
  };

  return {
    name: 'vite-plugin-cordova',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) {
          next();
          return;
        }

        const userAgent = req.headers['user-agent'] || '';
        const isIOS = isIOSDevice(userAgent);

        // 拦截 cordova.js 请求：iOS 设备返回 cordova_mac.js
        if (req.url === '/cordova.js' || req.url.startsWith('/cordova.js?')) {
          if (isIOS && fs.existsSync(cordovaMacPath)) {
            console.log(
              `[vite-plugin-cordova] Serving cordova_mac.js for iOS device`
            );
            res.setHeader('Content-Type', 'application/javascript');
            res.end(fs.readFileSync(cordovaMacPath));
            return;
          }
          // Android/其他设备交由默认 static 服务处理 public/cordova.js
          next();
          return;
        }

        // 拦截 cordova_plugins.js 请求：iOS 设备返回 cordova_plugins_mac.js
        if (
          req.url === '/cordova_plugins.js' ||
          req.url.startsWith('/cordova_plugins.js?')
        ) {
          if (isIOS && fs.existsSync(cordovaPluginMacPath)) {
            console.log(
              `[vite-plugin-cordova] Serving cordova_plugins_mac.js for iOS device`
            );
            res.setHeader('Content-Type', 'application/javascript');
            res.end(fs.readFileSync(cordovaPluginMacPath));
            return;
          }
          // Android/其他设备交由默认 static 服务处理 public/cordova_plugins.js
          next();
          return;
        }

        // 拦截插件 JS 文件请求
        if (req.url.startsWith('/plugins/')) {
          // 根据设备类型选择对应的 platform_www 目录
          const platformWww = isIOS ? platformWwwIOS : platformWwwAndroid;
          const filePath = path.join(platformWww, req.url);

          if (fs.existsSync(filePath)) {
            console.log(
              `[vite-plugin-cordova] Serving ${req.url} from ${
                isIOS ? 'iOS' : 'Android'
              } platform`
            );
            res.setHeader('Content-Type', 'application/javascript');
            res.end(fs.readFileSync(filePath));
            return;
          }
        }

        // 对于其他请求，继续执行下一个中间件
        next();
      });
    }
  };
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({
      presets: [reactCompilerPreset()],
      // api/index.ts（axios-annotations）使用 TS 旧式装饰器，
      // React Compiler 的 babel 链需要能解析/转换该语法
      plugins: [
        ["@babel/plugin-proposal-decorators", { legacy: true }],
        ["@babel/plugin-transform-class-properties", { loose: true }],
      ],
    }),
    // 添加 Cordova 插件
    cordovaPlugin(),
  ],
  resolve: {
    alias: {
      // monorepo 内直接指向 core 源码，开发时无需等待 core 编译
      '@sitorhy/fusion-auth-core': fileURLToPath(
        new URL('../core/src/index.ts', import.meta.url)
      ),
    },
  },
  server: {
    port: 8002,
    host: '0.0.0.0',
  }
})
