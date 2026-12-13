import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

let logFile = ''

/**
 * 初始化日志。第一条硬规则：任何失败都必须有落盘的出口，
 * 不允许出现"没动静但也没记录"的静默降级。
 */
export function initLogger(): void {
  try {
    const dir = join(app.getPath('userData'), 'logs')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const day = new Date().toISOString().slice(0, 10)
    logFile = join(dir, `app-${day}.log`)
  } catch (e) {
    console.error('[logger] 初始化失败', e)
  }
}

export function logPath(): string {
  return logFile
}

function stringify(extra: unknown): string {
  try {
    return typeof extra === 'string' ? extra : JSON.stringify(extra)
  } catch {
    return String(extra)
  }
}

export function log(level: 'info' | 'warn' | 'error', msg: string, extra?: unknown): void {
  const line = `[${new Date().toISOString()}] [${level}] ${msg}${
    extra === undefined ? '' : ' ' + stringify(extra)
  }`
  if (level === 'error') console.error(line)
  else console.log(line)
  if (!logFile) return
  try {
    appendFileSync(logFile, line + '\n', 'utf8')
  } catch {
    // 日志本身失败时不能再抛，否则会把上层逻辑带崩
  }
}
