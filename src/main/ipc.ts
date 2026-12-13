import { ipcMain } from 'electron'
import { loadConfig, saveConfig } from './config'
import { isIgnoringMouse, setIgnoreMouse, dragEnd, dragMove, dragStart, fitWindow } from './window'
import { resolveAssets } from './assets'
import { log } from './logger'
import type { AppConfig, LogLevel } from '../shared/api'

let registered = false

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

  ipcMain.handle('assets:info', () => resolveAssets())

  ipcMain.on('renderer:log', (_e, level: LogLevel, message: string) => {
    const safeLevel: LogLevel = level === 'error' || level === 'warn' ? level : 'info'
    log(safeLevel, `[renderer] ${String(message).slice(0, 2000)}`)
  })

  log('info', 'IPC 已注册')
}
