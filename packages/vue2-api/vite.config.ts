import { fileURLToPath, URL } from "node:url";
import { defineConfig, type Plugin } from "vite";
import vue2 from "@vitejs/plugin-vue2";
import fs from "node:fs";
import path from "node:path";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const devClientRoot = path.resolve(projectRoot, "../../dev/client");

// Cordova 插件，用于在开发时代理 cordova.js 和插件 JS 文件（参考 dev/web 同名插件）
const cordovaPlugin = (): Plugin => {
  // 定义 Cordova 各平台 www 目录的路径
  const platformWwwAndroid = path.resolve(
    devClientRoot,
    "platforms/android/platform_www"
  );
  const platformWwwIOS = path.resolve(
    devClientRoot,
    "platforms/ios/platform_www"
  );

  // iOS 平台专用 cordova 核心文件路径
  const cordovaMacPath = path.resolve(projectRoot, "public/cordova_mac.js");
  const cordovaPluginMacPath = path.resolve(
    projectRoot,
    "public/cordova_plugins_mac.js"
  );

  // 根据 User-Agent 判断是否为 iOS 设备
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
            res.setHeader("Content-Type", "application/javascript");
            res.end(fs.readFileSync(cordovaMacPath));
            return;
          }
          next();
          return;
        }

        // 拦截 cordova_plugins.js 请求：iOS 设备返回 cordova_plugins_mac.js
        if (
          req.url === "/cordova_plugins.js" ||
          req.url.startsWith("/cordova_plugins.js?")
        ) {
          if (isIOS && fs.existsSync(cordovaPluginMacPath)) {
            res.setHeader("Content-Type", "application/javascript");
            res.end(fs.readFileSync(cordovaPluginMacPath));
            return;
          }
          next();
          return;
        }

        // 拦截插件 JS 文件请求
        if (req.url.startsWith("/plugins/")) {
          const platformWww = isIOS ? platformWwwIOS : platformWwwAndroid;
          const filePath = path.join(platformWww, req.url);

          if (fs.existsSync(filePath)) {
            res.setHeader("Content-Type", "application/javascript");
            res.end(fs.readFileSync(filePath));
            return;
          }
        }

        next();
      });
    },
  };
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue2(), cordovaPlugin()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // monorepo 内直接指向 core 源码，开发时无需等待 core 编译
      "@sitorhy/fusion-auth-core": fileURLToPath(
        new URL("../../packages/core/src/index.ts", import.meta.url)
      ),
    },
  },
  server: {
    port: 8003,
    host: "0.0.0.0",
  },
});
