import { defineConfig } from "vite";
import vue2 from "@vitejs/plugin-vue2";

// 组件库构建配置：npm run build:lib
// 与 app 模式分离：不配 core 源码别名，vue 与 core 标记 external，
// dist 构建后还会把 core 引用重写为相对路径（见根目录 build.js）
export default defineConfig({
  plugins: [vue2()],
  publicDir: false,
  build: {
    outDir: "dist-lib",
    emptyOutDir: true,
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: "index",
    },
    rollupOptions: {
      external: ["vue", "@sitorhy/fusion-auth-core"],
    },
  },
});
