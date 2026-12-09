import { fileURLToPath, URL } from "node:url";
import { defineConfig, type Plugin } from "vite";
import legacy from "@vitejs/plugin-legacy";
import vue2 from "@vitejs/plugin-vue2";
import vue2Jsx from "@vitejs/plugin-vue2-jsx";
import fs from "node:fs";
import path from "node:path";

// Cordova 插件，用于在开发时代理 cordova.js 和插件 JS 文件
const cordovaPlugin = (): Plugin => {
  // 定义 Cordova 各平台 www 目录的路径
  const platformWwwAndroid = path.resolve(
    __dirname,
    "../client/platforms/android/platform_www"
  );
  const platformWwwIOS = path.resolve(
    __dirname,
    "../client/platforms/ios/platform_www"
  );

  // iOS 平台专用 cordova 核心文件路径
  const cordovaMacPath = path.resolve(__dirname, "public/cordova_mac.js");
  const cordovaPluginMacPath = path.resolve(
    __dirname,
    "public/cordova_plugins_mac.js"
  );

  // 根据 User-Agent 判断是否为 iOS 设备
  // 如果是 Windows PC 浏览器且模拟为 iPhone 设备也会命中该链路，改为 Pixel 9 即可切回 android 链路
  const isIOSDevice = (userAgent: string): boolean => {
    return /iPhone|iPad|iPod/i.test(userAgent);
  };

  return {
    name: "vite-plugin-cordova",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) {
          next();
          return;
        }

        const userAgent = req.headers["user-agent"] || "";
        const isIOS = isIOSDevice(userAgent);

        // 拦截 cordova.js 请求：iOS 设备返回 cordova_mac.js
        if (req.url === "/cordova.js" || req.url.startsWith("/cordova.js?")) {
          if (isIOS && fs.existsSync(cordovaMacPath)) {
            console.log(
              `[vite-plugin-cordova] Serving cordova_mac.js for iOS device`
            );
            res.setHeader("Content-Type", "application/javascript");
            res.end(fs.readFileSync(cordovaMacPath));
            return;
          }
          // Android/其他设备交由默认 static 服务处理 public/cordova.js
          next();
          return;
        }

        // 拦截 cordova_plugins.js 请求：iOS 设备返回 cordova_plugin_mac.js
        if (
          req.url === "/cordova_plugins.js" ||
          req.url.startsWith("/cordova_plugins.js?")
        ) {
          if (isIOS && fs.existsSync(cordovaPluginMacPath)) {
            console.log(
              `[vite-plugin-cordova] Serving cordova_plugin_mac.js for iOS device`
            );
            res.setHeader("Content-Type", "application/javascript");
            res.end(fs.readFileSync(cordovaPluginMacPath));
            return;
          }
          // Android/其他设备交由默认 static 服务处理 public/cordova_plugins.js
          next();
          return;
        }

        // 拦截插件 JS 文件请求
        if (req.url.startsWith("/plugins/")) {
          // 根据设备类型选择对应的 platform_www 目录
          const platformWww = isIOS ? platformWwwIOS : platformWwwAndroid;
          const filePath = path.join(platformWww, req.url);

          if (fs.existsSync(filePath)) {
            console.log(
              `[vite-plugin-cordova] Serving ${req.url} from ${
                isIOS ? "iOS" : "Android"
              } platform`
            );
            res.setHeader("Content-Type", "application/javascript");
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

// https://vitejs.dev/config/
export default defineConfig({
  // 相对路径，避免依赖 https://localhost 站点根，file:// 回落时也能取到资源
  base: "./",
  plugins: [
    vue2(),
    vue2Jsx(),
    legacy({
      targets: ["ie >= 11"],
      additionalLegacyPolyfills: ["regenerator-runtime/runtime"]
    }),
    // 添加 Cordova 插件
    cordovaPlugin()
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // monorepo 内直接指向 core 源码，开发时无需等待 core 编译
      "@sitorhy/fusion-auth-core": fileURLToPath(
        new URL("../../packages/core/src/index.ts", import.meta.url)
      )
    }
  },
  build: {
    // 产物直接输出到 Cordova 工程的 www 目录，供 cordova build 打包
    outDir: path.resolve(__dirname, "../client/www"),
    emptyOutDir: true
  },
  server: {
    port: 7114,
    host: "0.0.0.0"
  }
});
