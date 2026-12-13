import { app } from 'electron'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { LogTail } from '../shared/api'

/** 日志目录与最新日志文件的读取（给日志面板用） */

export function logDir(): string {
  return join(app.getPath('userData'), 'logs')
}

export function latestLogFile(): string {
  const dir = logDir()
  if (!existsSync(dir)) return ''
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.log'))
    .sort()
  return files.length > 0 ? join(dir, files[files.length - 1]) : ''
}

export function tailLogs(count = 200): LogTail {
  const file = latestLogFile()
  if (file.length === 0) return { file: '', lines: [] }

  try {
    const text = readFileSync(file, 'utf8')
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0)
    const n = Math.max(1, Math.min(2000, Math.floor(count)))
    return { file, lines: lines.slice(-n) }
  } catch {
    return { file, lines: [] }
  }
}
