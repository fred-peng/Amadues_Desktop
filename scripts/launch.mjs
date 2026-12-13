#!/usr/bin/env node
// Amadeus 启动器
//
// 为什么不用 PowerShell：批处理的延迟变量和括号解析坑太多，
// PowerShell 又会遇到执行策略与编码问题。Node 是项目本来就有的依赖。
//
// 为什么要做运行时镜像：
// 本仓库位于 DSH 打过「低完整性」标签的目录树里，Chromium 在该路径下
// 会以 0x80000003 / 0xFFFF7003 立即中止（连 JS 都不执行）。
// 因此把 out/ 与 package.json 同步到标签之外的目录再启动。

import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const root = resolve(scriptDir, '..')

const logPath = join(root, 'launcher.log')
const modePath = join(root, 'launch-mode.txt')

// 数据目录默认放在工作区内（不写 C 盘），可用 AMADEUS_DATA_DIR 覆盖
const dataDir = process.env.AMADEUS_DATA_DIR || join(root, '.data')

// 运行时目录必须在低完整性标签树之外，所以放到工作区的上两级目录下
const runDir =
  process.env.AMADEUS_RUN_DIR || join(resolve(root, '..', '..'), 'AmadeusRun')

const appLogDir = join(dataDir, 'logs')

const MODES = [
  { label: '默认沙箱', args: [] },
  { label: '--disable-gpu-sandbox', args: ['--disable-gpu-sandbox'] },
  { label: '--no-sandbox', args: ['--no-sandbox'] },
  { label: '--no-sandbox --disable-gpu', args: ['--no-sandbox', '--disable-gpu'] }
]

function log(msg) {
  const line = `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${msg}`
  console.log(line)
  try {
    appendFileSync(logPath, line + '\n', 'utf8')
  } catch {
    /* 日志失败不能影响主流程 */
  }
}

function tail(file, lines = 30) {
  try {
    const content = readFileSync(file, 'utf8').trimEnd().split(/\r?\n/)
    return content.slice(-lines)
  } catch {
    return []
  }
}

function pause(code) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  rl.question('\n按 Enter 关闭窗口', () => {
    rl.close()
    process.exit(code)
  })
}

function robocopy(src, dst) {
  // robocopy 退出码 < 8 表示成功（0 无变化 ~ 7 有复制）
  const r = spawnSync('robocopy', [src, dst, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], {
    stdio: 'ignore'
  })
  return r.status === null ? 16 : r.status
}

console.log('============================================')
console.log('  Amadeus Desktop')
console.log('============================================\n')

// ---------------- 前置检查 ----------------

const electronInRepo = join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
if (!existsSync(electronInRepo)) {
  log('依赖未安装，请先在本目录运行：npm install')
  pause(1)
}

const builtMain = join(root, 'out', 'main', 'index.js')
if (!existsSync(builtMain)) {
  log('首次运行，正在构建…')
  const r = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true })
  if (r.status !== 0) {
    log('构建失败，详见 launcher.log')
    pause(1)
  }
  log('构建完成')
}

// ---------------- 运行时镜像 ----------------

log(`运行目录：${runDir}`)
try {
  mkdirSync(runDir, { recursive: true })
} catch (e) {
  log(`创建运行目录失败：${e.message}`)
  pause(1)
}

try {
  copyFileSync(join(root, 'package.json'), join(runDir, 'package.json'))
} catch (e) {
  log(`复制 package.json 失败：${e.message}`)
  pause(1)
}

let code = robocopy(join(root, 'out'), join(runDir, 'out'))
if (code >= 8) {
  log(`同步 out/ 失败（robocopy ${code}）`)
  pause(1)
}

const runExe = join(runDir, 'node_modules', 'electron', 'dist', 'electron.exe')
if (!existsSync(runExe)) {
  log('首次准备运行环境，复制依赖约 300MB（1~2 分钟，只做一次）…')
  code = robocopy(join(root, 'node_modules'), join(runDir, 'node_modules'))
  if (code >= 8) {
    log(`复制依赖失败（robocopy ${code}）`)
    pause(1)
  }
  log('运行环境准备完成')
}

// ---------------- 启动 ----------------

try {
  mkdirSync(dataDir, { recursive: true })
} catch (e) {
  log(`创建数据目录失败：${e.message}`)
  pause(1)
}

/** 读取仓库根目录的 .env（KEY=VALUE）；真实环境变量优先级更高，不会被覆盖 */
function loadDotEnv() {
  const p = join(root, '.env')
  if (!existsSync(p)) return {}
  const out = {}
  for (const raw of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (line.length === 0 || line.startsWith('#')) continue
    const i = line.indexOf('=')
    if (i <= 0) continue
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}

const childEnv = {
  ...loadDotEnv(),
  ...process.env,
  AMADEUS_DATA_DIR: dataDir,
  AMADEUS_ASSETS_DIR: join(root, 'assets')
}
delete childEnv.ELECTRON_RUN_AS_NODE // 否则 Electron 会退化成纯 Node

let modes = MODES
if (existsSync(modePath)) {
  const saved = readFileSync(modePath, 'utf8').trim()
  if (saved) {
    log(`使用上次成功的启动模式：'${saved}'`)
    const savedMode = MODES.find((m) => m.args.join(' ') === saved)
    modes = [savedMode ?? { label: saved, args: saved.split(/\s+/).filter(Boolean) }]
      .concat(MODES.filter((m) => m.args.join(' ') !== saved))
  }
}

let worked = null
let lastCode = null

for (const mode of modes) {
  log(`尝试启动：${mode.label}`)
  const r = spawnSync(runExe, [...mode.args, '.'], {
    cwd: runDir,
    env: childEnv,
    stdio: 'inherit'
  })
  lastCode = r.status === null ? -1 : r.status
  log(`退出码：${lastCode}`)

  if (lastCode === 0) {
    worked = mode
    break
  }
  if (lastCode === -2147483645) {
    log('  Chromium 沙箱拒绝（STATUS_BREAKPOINT），继续降级…')
  } else if (lastCode === -36861 || lastCode === 4294933507) {
    log('  crashpad 未注册（0xFFFF7003），路径或权限仍受限，继续降级…')
  } else {
    log('  退出码异常，继续降级…')
  }
}

if (!worked) {
  console.log('')
  log(`所有启动模式均失败，最后一次退出码：${lastCode}`)
  log(`完整输出：${logPath}`)
  console.log('\n----- launcher.log 尾部 -----')
  for (const line of tail(logPath, 30)) console.log(line)
  pause(1)
}

writeFileSync(modePath, worked.args.join(' '), 'ascii')

console.log('')
log(`启动成功，使用模式：'${worked.label}'`)
log(`数据目录：${dataDir}`)
log(`运行目录：${runDir}`)

if (existsSync(appLogDir)) {
  const list = readdirSync(appLogDir)
    .filter((f) => f.endsWith('.log'))
    .sort()
  const last = list[list.length - 1]
  if (last) {
    const full = join(appLogDir, last)
    log(`应用日志：${full}`)
    console.log('\n----- 应用日志尾部 -----')
    for (const line of tail(full, 20)) console.log(line)
  }
}

pause(0)
