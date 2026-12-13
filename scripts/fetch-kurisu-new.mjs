#!/usr/bin/env node
// 下载并规范化「红莉栖 · 新版」模型（Cubism 4）。
//
// 源文件名是中文（红莉栖.model3.json / 红莉栖.2048/texture_00.png …），
// 自定义协议拼 URL 时容易出问题，所以这里统一改成 ASCII 文件名，
// 并同步重写 model3.json 里的引用。
//
// 用法：node scripts/fetch-kurisu-new.mjs
// 产物：assets/live2d/kurisu-new/（该目录已被 .gitignore 排除）

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'assets', 'live2d', 'kurisu-new')

const BASE = 'https://static.amadeus-web.top/live2dmodels/steinsGateKurisuNew/'
const ENTRY = '红莉栖.model3.json'

function urlFor(rel) {
  return BASE + rel.split('/').map(encodeURIComponent).join('/')
}

async function download(rel) {
  const url = urlFor(rel)
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'amadeus-desktop/0.1' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (attempt === 3) throw new Error(`下载失败 ${rel}: ${e.message}`)
      await new Promise((r) => setTimeout(r, 800 * attempt))
    }
  }
}

const slug = (s) => s.replace(/[^a-zA-Z0-9_-]/g, '')

const main = async () => {
  mkdirSync(outDir, { recursive: true })

  console.log('读取模型描述…')
  const entry = JSON.parse((await download(ENTRY)).toString('utf8'))
  const refs = entry.FileReferences

  /** @type {Array<{from: string, to: string, kind: string}>} */
  const files = []
  const moc = `kurisu.moc3`
  files.push({ from: refs.Moc, to: moc, kind: 'moc' })

  const textures = []
  ;(refs.Textures ?? []).forEach((t, i) => {
    const to = `texture_${String(i).padStart(2, '0')}.png`
    textures.push(to)
    files.push({ from: t, to, kind: 'texture' })
  })

  let physics = null
  if (refs.Physics) {
    physics = 'kurisu.physics3.json'
    files.push({ from: refs.Physics, to: physics, kind: 'physics' })
  }

  let display = null
  if (refs.DisplayInfo) {
    display = 'kurisu.cdi3.json'
    files.push({ from: refs.DisplayInfo, to: display, kind: 'display' })
  }

  const expressions = []
  for (const exp of refs.Expressions ?? []) {
    const from = exp.File.replace(/^\.\//, '')
    const to = `exp-${slug(exp.Name)}.exp3.json`
    expressions.push({ Name: exp.Name, File: `./${to}` })
    files.push({ from, to, kind: 'expression' })
  }

  const motions = {}
  for (const [group, list] of Object.entries(refs.Motions ?? {})) {
    motions[group] = []
    for (const m of list) {
      const from = m.File.replace(/^\.\//, '')
      const to = `mot-${slug(group)}.motion3.json`
      motions[group].push({ ...m, File: `./${to}` })
      files.push({ from, to, kind: 'motion' })
    }
  }

  console.log(`共 ${files.length} 个文件，开始下载…`)
  for (const f of files) {
    const buf = await download(f.from)
    writeFileSync(join(outDir, f.to), buf)
    console.log(`  ${f.kind.padEnd(10)} ${f.to}  ${(buf.length / 1024).toFixed(0)} KB`)
  }

  const normalized = {
    Version: entry.Version,
    FileReferences: {
      Moc: moc,
      Textures: textures,
      ...(physics ? { Physics: physics } : {}),
      ...(display ? { DisplayInfo: display } : {}),
      ...(expressions.length ? { Expressions: expressions } : {}),
      ...(Object.keys(motions).length ? { Motions: motions } : {})
    },
    Groups: entry.Groups ?? []
  }

  writeFileSync(join(outDir, 'kurisu.model3.json'), JSON.stringify(normalized, null, 2), 'utf8')
  console.log('\n完成：assets/live2d/kurisu-new/kurisu.model3.json')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
