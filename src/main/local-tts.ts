import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, existsSync, openSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { log } from './logger'

/**
 * 本地 GPT-SoVITS 侧车（tools/tts-server.py）。
 *
 * 策略：
 *   1. 先探测 http://127.0.0.1:9889/health；在就直接用（用户可能手动开着）。
 *   2. 不在就用配置里的训练目录拉起 python 侧车，等它加载好模型（首次 10~20 秒）。
 *   3. 健康检查只在模型加载完成后才返回，所以"健康"即"可合成"。
 *   4. 任何失败都抛错并写日志，不静默降级到云端——provider 是用户明确选的。
 */

let child: ChildProcess | null = null
let starting: Promise<void> | null = null
let serverBase = ''

async function healthy(): Promise<boolean> {
  if (serverBase.length === 0) return false
  try {
    const res = await fetch(`${serverBase}/health`, { signal: AbortSignal.timeout(800) })
    return res.ok
  } catch {
    return false
  }
}

function pythonPath(home: string): string {
  return process.env['AMADEUS_TTS_PYTHON'] || join(home, 'envs', 'amadeus-tts', 'python.exe')
}

function serverScript(home: string): string {
  return join(home, 'tools', 'tts-server.py')
}

/** 确保本地侧车在跑；成功返回，失败抛错 */
export async function ensureLocalTts(local: { localHome: string; localUrl: string }): Promise<void> {
  const base = local.localUrl || 'http://127.0.0.1:9889'
  if (base !== serverBase) {
    serverBase = base
  }
  if (await healthy()) return
  if (starting) return starting

  const home = local.localHome || process.env['AMADEUS_TTS_HOME'] || join(homedir(), 'AmadeusTTS')
  const py = pythonPath(home)
  const script = serverScript(home)
  if (!existsSync(py)) throw new Error(`找不到本机 Python：${py}（AMADEUS_TTS_HOME 配置是否正确？）`)
  if (!existsSync(script)) throw new Error(`找不到侧车脚本：${script}`)

  const port = new URL(base).port || '9889'
  const logFile = join(app.getPath('userData'), 'logs', 'local-tts.log')
  const fd = openSync(logFile, 'a')
  closeSync(fd)

  log('info', '启动本地 TTS 侧车', { python: py, script, port, log: logFile })

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${join(home, 'tools', 'ffmpeg', 'bin')};${process.env['PATH'] ?? ''}`,
    PYTHONPATH: `${join(home, 'GPT-SoVITS')};${join(home, 'GPT-SoVITS', 'GPT_SoVITS')}`,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUNBUFFERED: '1',
    PYTHONNOUSERSITE: '1',
    AMADEUS_TTS_ROOT: home
  }
  // 本机服务不需要代理；代理开着时访问 127.0.0.1 反而会被拦
  delete env['HTTP_PROXY']
  delete env['HTTPS_PROXY']
  delete env['http_proxy']
  delete env['https_proxy']
  delete env['ALL_PROXY']
  delete env['all_proxy']

  starting = (async () => {
    const out = openSync(logFile, 'a')
    let proc: ChildProcess
    try {
      proc = spawn(py, ['-u', script, '--port', port], {
        cwd: join(home, 'GPT-SoVITS'),
        env,
        stdio: ['ignore', out, out],
        windowsHide: true
      })
    } finally {
      closeSync(out)
    }
    child = proc
    proc.on('exit', (code) => {
      if (child === proc) child = null
      log('warn', '本地 TTS 侧车退出', { code })
    })
    proc.on('error', (e) => {
      log('error', '本地 TTS 侧车启动失败', e.message)
    })

    const deadline = Date.now() + 120_000
    while (Date.now() < deadline) {
      if (await healthy()) {
        log('info', '本地 TTS 侧车就绪', { url: serverBase })
        return
      }
      if (proc.exitCode !== null) {
        throw new Error(`本地 TTS 侧车启动后退出（code=${proc.exitCode}），日志：${logFile}`)
      }
      await new Promise((r) => setTimeout(r, 500))
    }
    throw new Error(`本地 TTS 侧车 120 秒内未就绪，日志：${logFile}`)
  })()

  try {
    await starting
  } finally {
    starting = null
  }
}

/** 合成一句；文本由调用方先 normalizeSpeech */
export async function localTts(
  text: string,
  local: { localHome: string; localUrl: string }
): Promise<{ data: Buffer; mime: string }> {
  await ensureLocalTts(local)
  const res = await fetch(`${serverBase}/tts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(180_000)
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`本地 TTS HTTP ${res.status}${detail ? '：' + detail.slice(0, 200) : ''}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length < 512) throw new Error('本地 TTS 返回的音频过短')
  return { data: buf, mime: 'audio/wav' }
}

/** 应用退出时调用：停掉自己拉起的侧车 */
export function stopLocalTts(): void {
  if (child && child.exitCode === null) {
    log('info', '停止本地 TTS 侧车')
    try {
      child.kill()
    } catch {
      /* ignore */
    }
  }
  child = null
}
