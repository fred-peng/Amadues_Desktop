import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

// 目录约定（electron-vite 默认）：
//   src/main/index.ts     → out/main/index.js
//   src/preload/index.ts  → out/preload/index.js
//   src/renderer/         → 渲染进程（两个入口：桌宠面板 + 设置窗口）
export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          settings: resolve(__dirname, 'src/renderer/settings.html'),
          logs: resolve(__dirname, 'src/renderer/logs.html')
        }
      }
    }
  }
})
