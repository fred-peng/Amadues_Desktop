// 训练启动包装器：转发 stdout/stderr 到日志，且每次追加都重新打开文件。
//
// 为什么需要它：直接把 Python 的 stdout 重定向到文件时，Windows 下文件会被训练
// 进程独占，外部（进度看板、Get-Content）读不到。Node 的 appendFileSync 是
// 每次打开-写入-关闭，不长期持锁，看板才能实时读。
//
// 用法: node run-train.mjs <脚本相对路径> <配置文件> <日志文件>
// 例:   node run-train.mjs GPT_SoVITS/s2_train.py configs/s2-v2-amadeus.json logs/train-s2.log
//
// 环境变量：
//   AMADEUS_TTS_ROOT   训练目录，默认 ~/AmadeusTTS
//   AMADEUS_CUDA_DEV   显存卡号，默认 0
import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const ROOT = process.env.AMADEUS_TTS_ROOT ?? join(homedir(), 'AmadeusTTS')
const PY = `${ROOT}/envs/amadeus-tts/python.exe`
const [script, config, logFile] = process.argv.slice(2)
if (!script || !config || !logFile) {
  console.error('用法: node run-train.mjs <脚本> <配置> <日志文件>')
  process.exit(1)
}

const env = {
  ...process.env,
  PATH: `${ROOT}/tools/ffmpeg/bin;${process.env.PATH ?? ''}`,
  PYTHONPATH: `${ROOT}/GPT-SoVITS;${ROOT}/GPT-SoVITS/GPT_SoVITS`,
  PYTHONIOENCODING: 'utf-8',
  PYTHONNOUSERSITE: '1',
  PYTHONUNBUFFERED: '1',
  _CUDA_VISIBLE_DEVICES: process.env.AMADEUS_CUDA_DEV ?? '0',
  // s1 的数据集读这个环境变量（默认 25hz，显式写上更稳）
  hz: '25hz'
}

// s2 用 --config，s1 用 --config_file，按脚本名区分（不要写死）
const configFlag = /s1_train/.test(script) ? '--config_file' : '--config'

const child = spawn(PY, ['-u', '-s', script, configFlag, config], {
  cwd: `${ROOT}/GPT-SoVITS`,
  env,
  stdio: ['ignore', 'pipe', 'pipe']
})

const write = (chunk) => {
  try {
    appendFileSync(logFile, chunk)
  } catch {
    /* 读的人正开着，忽略 */
  }
  process.stdout.write(chunk)
}

child.stdout.on('data', write)
child.stderr.on('data', write)
child.on('exit', (code) => {
  write(`\n[wrapper] process exited with code ${code}\n`)
  process.exit(code ?? 0)
})
