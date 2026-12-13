import { app } from 'electron'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AppConfig } from '../shared/api'

export type { AppConfig }

const DEFAULT_CONFIG: AppConfig = {
  version: 1,
  window: { x: null, y: null, width: 380, height: 560 },
  alwaysOnTop: true,
  modelId: null
}

let cache: AppConfig | null = null

function configPath(): string {
  return join(app.getPath('userData'), 'config.json')
}

export async function loadConfig(): Promise<AppConfig> {
  if (cache) return cache
  try {
    const raw = await fs.readFile(configPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<AppConfig>
    cache = {
      ...DEFAULT_CONFIG,
      ...parsed,
      window: { ...DEFAULT_CONFIG.window, ...(parsed.window ?? {}) }
    }
  } catch {
    // 首次启动或文件损坏：回落到默认值（不报错，但会由调用方记一条日志）
    cache = structuredClone(DEFAULT_CONFIG)
  }
  return cache
}

/** 原子写：先写 .tmp 再 rename，避免半截文件 */
export async function saveConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const cur = await loadConfig()
  const next: AppConfig = {
    ...cur,
    ...patch,
    window: { ...cur.window, ...(patch.window ?? {}) }
  }
  cache = next
  const p = configPath()
  const tmp = p + '.tmp'
  await fs.mkdir(dirname(p), { recursive: true })
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8')
  await fs.rename(tmp, p)
  return next
}
