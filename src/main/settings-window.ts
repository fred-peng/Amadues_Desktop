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

export function openPath(target: 'data' | 'logs'): void {
  const base = app.getPath('userData')
  if (target === 'data') {
    void shell.openPath(base)
    return
  }
  void shell.openPath(join(base, 'logs'))
}
