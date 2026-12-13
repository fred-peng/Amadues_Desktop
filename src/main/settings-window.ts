import { BrowserWindow, app, shell } from 'electron'
import { join } from 'node:path'
import { log } from './logger'

let win: BrowserWindow | null = null

/** 设置窗口：普通窗口，不进托盘层级、不置顶 */
export function openSettingsWindow(): void {
  if (win && win.isDestroyed() === false) {
    win.show()
    win.focus()
    return
  }

  win = new BrowserWindow({
    width: 660,
    height: 640,
    minWidth: 560,
    minHeight: 520,
    title: 'Amadeus 设置',
    backgroundColor: '#16120f',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => {
    win = null
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(`${devUrl}/settings.html`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/settings.html'))
  }

  log('info', '设置窗口已打开')
}

export function closeSettingsWindow(): void {
  if (win && win.isDestroyed() === false) win.close()
}

let logsWin: BrowserWindow | null = null

/** 日志面板：独立小窗口，避免和设置表单互相干扰 */
export function openLogsWindow(): void {
  if (logsWin && logsWin.isDestroyed() === false) {
    logsWin.show()
    logsWin.focus()
    return
  }

  logsWin = new BrowserWindow({
    width: 780,
    height: 540,
    minWidth: 520,
    minHeight: 320,
    title: 'Amadeus 日志',
    backgroundColor: '#0f0d0c',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  logsWin.once('ready-to-show', () => logsWin?.show())
  logsWin.on('closed', () => {
    logsWin = null
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void logsWin.loadURL(`${devUrl}/logs.html`)
  } else {
    void logsWin.loadFile(join(__dirname, '../renderer/logs.html'))
  }

  log('info', '日志窗口已打开')
}

export function openPath(target: 'data' | 'logs'): void {
  const base = app.getPath('userData')
  if (target === 'data') {
    void shell.openPath(base)
    return
  }
  void shell.openPath(join(base, 'logs'))
}
