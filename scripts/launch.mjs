#!/usr/bin/env node
// Amadeus launcher (console output is English on purpose - see note below).
//
// Why English: start.cmd runs under the OEM code page, and mixing UTF-8 Chinese
// into a .cmd/.mjs console pipeline produces mojibake that is hard to diagnose.
// The app's own logs (.data/logs) stay in Chinese.
//
// Why a runtime mirror: this repo lives under a directory tree that DSH stamped
// with a Low integrity label; Chromium aborts there (0x80000003 / 0xFFFF7003).
// So out/ and package.json are synced to a clean directory outside that tree.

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
const dataDir = process.env.AMADEUS_DATA_DIR || join(root, '.data')
const runDir = process.env.AMADEUS_RUN_DIR || join(resolve(root, '..', '..'), 'AmadeusRun')
const appLogDir = join(dataDir, 'logs')

const MODES = [
  { label: 'default sandbox', args: [] },
  { label: '--disable-gpu-sandbox', args: ['--disable-gpu-sandbox'] },
  { label: '--no-sandbox', args: ['--no-sandbox'] },
  { label: '--no-sandbox --disable-gpu', args: ['--no-sandbox', '--disable-gpu'] }
]

function log(msg) {
  const line = `[${new Date().toLocaleTimeString('en-GB', { hour12: false })}] ${msg}`
  console.log(line)
  try {
    appendFileSync(logPath, line + '\n', 'utf8')
  } catch {
    /* logging must never break the launch */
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
  rl.question('\nPress Enter to close', () => {
    rl.close()
    process.exit(code)
  })
}

function robocopy(src, dst) {
  const r = spawnSync('robocopy', [src, dst, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], {
    stdio: 'ignore'
  })
  return r.status === null ? 16 : r.status
}

/** 判断是否已有实例在运行（app 启动时会写 instance.pid） */
function runningInstancePid() {
  const pidFile = join(dataDir, 'instance.pid')
  if (!existsSync(pidFile)) return null
  const pid = Number(readFileSync(pidFile, 'utf8').trim())
  if (!Number.isFinite(pid) || pid <= 0) return null
  try {
    process.kill(pid, 0)
    return pid
  } catch {
    return null
  }
}

/** Read repo-root .env (KEY=VALUE); real environment variables win. */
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

console.log('============================================')
console.log('  Amadeus Desktop')
console.log('============================================\n')

// ---------------- pre-flight ----------------

const electronInRepo = join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
if (!existsSync(electronInRepo)) {
  log('Dependencies missing. Run: npm install')
  pause(1)
}

const builtMain = join(root, 'out', 'main', 'index.js')
if (!existsSync(builtMain)) {
  log('First run, building...')
  const r = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true })
  if (r.status !== 0) {
    log('Build failed. See launcher.log')
    pause(1)
  }
  log('Build finished')
}

// ---------------- runtime mirror ----------------

log(`Runtime directory: ${runDir}`)
try {
  mkdirSync(runDir, { recursive: true })
} catch (e) {
  log(`Cannot create runtime directory: ${e.message}`)
  pause(1)
}

try {
  copyFileSync(join(root, 'package.json'), join(runDir, 'package.json'))
} catch (e) {
  log(`Cannot copy package.json: ${e.message}`)
  pause(1)
}

let code = robocopy(join(root, 'out'), join(runDir, 'out'))
if (code >= 8) {
  log(`Sync out/ failed (robocopy ${code})`)
  pause(1)
}

const runExe = join(runDir, 'node_modules', 'electron', 'dist', 'electron.exe')
if (!existsSync(runExe)) {
  log('Preparing runtime for the first time: copying dependencies (~300MB, once)...')
  code = robocopy(join(root, 'node_modules'), join(runDir, 'node_modules'))
  if (code >= 8) {
    log(`Copy dependencies failed (robocopy ${code})`)
    pause(1)
  }
  log('Runtime ready')
}

// ---------------- launch ----------------

try {
  mkdirSync(dataDir, { recursive: true })
} catch (e) {
  log(`Cannot create data directory: ${e.message}`)
  pause(1)
}

const childEnv = {
  ...loadDotEnv(),
  ...process.env,
  AMADEUS_DATA_DIR: dataDir,
  AMADEUS_ASSETS_DIR: join(root, 'assets')
}
delete childEnv.ELECTRON_RUN_AS_NODE // otherwise Electron degrades into plain Node

const existing = runningInstancePid()
if (existing !== null) {
  log(`Another instance is already running (pid ${existing}).`)
  log('Newly built code will NOT take effect until you quit it from the tray menu.')
}

let modes = MODES
if (existsSync(modePath)) {
  const saved = readFileSync(modePath, 'utf8').trim()
  if (saved) {
    log(`Reusing last working launch mode: '${saved}'`)
    const savedMode = MODES.find((m) => m.args.join(' ') === saved)
    modes = [savedMode ?? { label: saved, args: saved.split(/\s+/).filter(Boolean) }].concat(
      MODES.filter((m) => m.args.join(' ') !== saved)
    )
  }
}

let worked = null
let lastCode = null

for (const mode of modes) {
  log(`Launching with: ${mode.label}`)
  const r = spawnSync(runExe, [...mode.args, '.'], {
    cwd: runDir,
    env: childEnv,
    stdio: 'inherit'
  })
  lastCode = r.status === null ? -1 : r.status
  log(`Exit code: ${lastCode}`)

  if (lastCode === 0) {
    worked = mode
    break
  }
  if (lastCode === -2147483645) {
    log('  Chromium sandbox refused (STATUS_BREAKPOINT), trying next mode...')
  } else if (lastCode === -36861 || lastCode === 4294933507) {
    log('  crashpad not registered (0xFFFF7003), path still restricted, trying next mode...')
  } else {
    log('  Unexpected exit code, trying next mode...')
  }
}

if (!worked) {
  console.log('')
  log(`All launch modes failed. Last exit code: ${lastCode}`)
  log(`Full output: ${logPath}`)
  console.log('\n----- launcher.log tail -----')
  for (const line of tail(logPath, 30)) console.log(line)
  pause(1)
}

writeFileSync(modePath, worked.args.join(' '), 'ascii')

console.log('')
log(`Launched successfully with: '${worked.label}'`)
log(`Data directory: ${dataDir}`)
log(`Runtime directory: ${runDir}`)

if (existsSync(appLogDir)) {
  const list = readdirSync(appLogDir)
    .filter((f) => f.endsWith('.log'))
    .sort()
  const last = list[list.length - 1]
  // Only print the path: the app log itself is Chinese and must not go through
  // the console code page.
  if (last) log(`App log: ${join(appLogDir, last)}`)
}

pause(0)
