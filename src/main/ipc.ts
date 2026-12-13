import { ipcMain } from 'electron'
import { loadConfig, saveConfig } from './config'
import {
  dragEnd,
  dragMove,
  dragStart,
  fitWindow,
  isIgnoringMouse,
  notifyModelChanged,
  setIgnoreMouse
} from './window'
import { resolveAssets } from './assets'
import { log } from './logger'
import type { AppConfig, LogLevel } from '../shared/api'

let registered = false

/** 切换模型：写配置 + 通知渲染进程重载 */
export async function selectModel(id: string): Promise<boolean> {
  const config = await loadConfig()
  const info = resolveAssets(config)
  const model = info.models.find((m) => m.id === id && m.available)
  if (!model) {
    log('warn', '切换模型失败：不存在或文件缺失', { id })
    return false
  }
  await saveConfig({ modelId: id })
  notifyModelChanged(id)
  log('info', '模型已切换', { id, name: model.name })
  return true
}

export function registerIpc(): void {
  if (registered) return
  registered = true

  ipcMain.handle('config:get', () => loadConfig())

  ipcMain.handle('config:set', (_e, patch: Partial<AppConfig>) => saveConfig(patch))

  ipcMain.on('window:ignore-mouse', (_e, ignore: boolean) => {
    setIgnoreMouse(Boolean(ignore))
  })

  ipcMain.on('window:drag-start', (_e, p: { x: number; y: number }) => {
    if (typeof p?.x === 'number' && typeof p?.y === 'number') dragStart(p.x, p.y)
  })

  ipcMain.on('window:drag-move', (_e, p: { x: number; y: number }) => {
    if (typeof p?.x === 'number' && typeof p?.y === 'number') dragMove(p.x, p.y)
  })

  ipcMain.on('window:drag-end', () => {
    void dragEnd()
  })

  ipcMain.handle('window:state', () => ({ ignoring: isIgnoringMouse() }))

  ipcMain.on('window:fit', (_e, size: { width: number; height: number }) => {
    if (typeof size?.width === 'number' && typeof size?.height === 'number') {
      fitWindow(size)
    }
  })

  ipcMain.handle('assets:info', async () => resolveAssets(await loadConfig()))

  ipcMain.handle('models:select', async (_e, id: string) => {
    if (typeof id === 'string' && id.length > 0) await selectModel(id)
    return resolveAssets(await loadConfig())
  })

  ipcMain.on('renderer:log', (_e, level: LogLevel, message: string) => {
    const safeLevel: LogLevel = level === 'error' || level === 'warn' ? level : 'info'
    log(safeLevel, `[renderer] ${String(message).slice(0, 2000)}`)
  })

  log('info', 'IPC 已注册')
}
