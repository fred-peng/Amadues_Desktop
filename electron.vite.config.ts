import { defineConfig } from 'electron-vite'

// 目录约定（electron-vite 默认）：
//   src/main/index.ts     → out/main/index.js
//   src/preload/index.ts  → out/preload/index.js
//   src/renderer/         → 渲染进程（index.html 为入口）
export default defineConfig({
  main: {},
  preload: {},
  renderer: {}
})
