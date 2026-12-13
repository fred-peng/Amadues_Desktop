#!/usr/bin/env node
// 把打包产物搬到"低完整性标签之外"的目录。
//
// 原因：这个仓库位于 DSH 打过 Low 完整性标签的目录树里，
// Chromium 从低完整性路径启动会被直接中止（0x80000003）。
// dist/ 里的 exe 继承了该标签，直接双击打不开，必须复制到普通目录。
//
// 用法：node scripts/stage-dist.mjs [目标目录]
// 默认目标：工作区的上两级 + AmadeusApp

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const distDir = join(root, 'dist')
const targetDir = process.argv[2]
  ? resolve(process.argv[2])
  : (process.env.AMADEUS_STAGE_DIR ?? join(resolve(root, '..', '..'), 'AmadeusApp'))

if (!existsSync(distDir)) {
  console.error('dist/ 不存在，先运行 npm run dist:portable')
  process.exit(1)
}

const portable = readdirSync(distDir).find((f) => /^Amadeus .*\.exe$/.test(f))
if (!portable) {
  console.error('dist/ 里找不到 portable 产物（Amadeus x.y.z.exe）')
  process.exit(1)
}

rmSync(targetDir, { recursive: true, force: true })
mkdirSync(targetDir, { recursive: true })

cpSync(join(distDir, portable), join(targetDir, portable))

const assets = join(root, 'assets')
if (existsSync(assets)) {
  cpSync(assets, join(targetDir, 'assets'), { recursive: true })
  console.log('已复制 assets/')
} else {
  console.warn('没有 assets/，运行时会显示"未找到模型"')
}

const size = (statSync(join(targetDir, portable)).size / 1024 / 1024).toFixed(1)
console.log(`已就绪：${join(targetDir, portable)} (${size} MB)`)
console.log('现在可以从这个目录双击运行，且能读到同级 assets/')
