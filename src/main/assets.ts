import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AssetModel, AssetsInfo, AppConfig } from '../shared/api'
import { assetsRoot } from './protocol'
import { log } from './logger'

/**
 * 解析 assets/live2d/manifest.json，标注每个模型与运行时的可用性，
 * 并按「配置里的 modelId → 清单 default → 第一个可用模型」的顺序决定选中项。
 */
export function resolveAssets(config?: AppConfig): AssetsInfo {
  const root = assetsRoot()
  const info: AssetsInfo = {
    root,
    models: [],
    defaultId: null,
    selectedId: null,
    cubism4: existsSync(join(root, 'runtime', 'live2dcubismcore.min.js')),
    cubism2: existsSync(join(root, 'runtime', 'live2d.cubism2.min.js'))
  }

  const manifestPath = join(root, 'live2d', 'manifest.json')
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      default?: string
      models?: Array<Record<string, unknown>>
    }
    for (const raw of parsed.models ?? []) {
      const dir = typeof raw.dir === 'string' ? raw.dir : null
      const entry = typeof raw.entry === 'string' ? raw.entry : null
      if (!dir || !entry) continue
      info.models.push({
        id: typeof raw.id === 'string' ? raw.id : dir,
        name: typeof raw.name === 'string' ? raw.name : dir,
        dir,
        entry,
        scale: typeof raw.scale === 'number' ? raw.scale : 1,
        available: existsSync(join(root, 'live2d', dir, entry))
      })
    }
    info.defaultId = typeof parsed.default === 'string' ? parsed.default : (info.models[0]?.id ?? null)
  } catch (e) {
    log('warn', '读取模型清单失败', e instanceof Error ? e.message : e)
  }

  const usable = info.models.filter((m) => m.available)
  const wanted = config?.modelId ?? null
  const picked =
    usable.find((m) => m.id === wanted) ??
    usable.find((m) => m.id === info.defaultId) ??
    usable[0] ??
    null
  info.selectedId = picked ? picked.id : null

  log('info', '资源检查', {
    root,
    models: info.models.length,
    available: usable.length,
    selected: info.selectedId,
    cubism4: info.cubism4,
    cubism2: info.cubism2
  })
  return info
}

export function findModel(info: AssetsInfo, id: string | null): AssetModel | null {
  if (!id) return null
  return info.models.find((m) => m.id === id && m.available) ?? null
}
