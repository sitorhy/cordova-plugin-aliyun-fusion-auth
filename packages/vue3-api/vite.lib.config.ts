import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 组件库构建配置：npm run build:lib
// 与 app 模式的 vite.config.ts 分离：
// 1. 不配 core 的源码别名，保证产物保留 "@sitorhy/fusion-auth-core" 外部引用；
// 2. vue 与 core 均标记 external，不打进产物。
export default defineConfig({
  plugins: [vue()],
  // 库产物不拷贝 public（内嵌 cordova 测试脚本属于演示 app）
  publicDir: false,
  build: {
    outDir: 'dist-lib',
    emptyOutDir: true,
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: 'index',
    },
    rollupOptions: {
      external: ['vue', '@sitorhy/fusion-auth-core'],
    },
  },
})
