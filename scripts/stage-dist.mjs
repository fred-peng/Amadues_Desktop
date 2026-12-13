#!/usr/bin/env node
// 把打包产物搬成"绿色版"，放到低完整性标签之外的目录。
//
// 两个原因：
// 1. 仓库位于 DSH 打过 Low 完整性标签的目录树，Chromium 从低完整性路径启动
//    会被直接中止（双击没反应、也没有日志）。
// 2. portable 单文件（NSIS 自解压）在本机会报 "Error writing temporary file"，
//    用解压好的目录最稳，不需要任何自解压步骤。
//
// 用法：node scripts/stage-dist.mjs [目标目录]
// 默认目标：工作区上两级 + AmadeusApp

import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const unpacked = join(root, 'dist', 'win-unpacked')
const targetDir = process.argv[2]
  ? resolve(process.argv[2])
  : (process.env.AMADEUS_STAGE_DIR ?? join(resolve(root, '..', '..'), 'AmadeusApp'))

if (!existsSync(unpacked)) {
  console.error('dist/win-unpacked 不存在，先运行 npm run dist:portable（会顺带产出 unpacked）')
  process.exit(1)
}

try {
  rmSync(targetDir, { recursive: true, force: true })
} catch (e) {
  console.error(`无法清空 ${targetDir}`)
  console.error(`原因：${e.code ?? e.message}`)
  console.error('多半是应用正在从该目录运行。请先从托盘菜单「退出」，再重跑本命令。')
  process.exit(1)
}
mkdirSync(targetDir, { recursive: true })

cpSync(unpacked, targetDir, { recursive: true })

const assets = join(root, 'assets')
if (existsSync(assets)) {
  cpSync(assets, join(targetDir, 'assets'), { recursive: true })
  console.log('已复制 assets/')
} else {
  console.warn('没有 assets/，运行时会显示"未找到模型"')
}

console.log(`已就绪：${join(targetDir, 'Amadeus.exe')}`)
console.log('这个目录是绿色版，双击 Amadeus.exe 即可运行；资源在同级 assets/')
