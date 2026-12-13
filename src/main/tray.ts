import { app, Menu, nativeImage, shell, Tray } from 'electron'
import { join } from 'node:path'
import trayIconB64 from './assets/tray-icon.b64?raw'
import { log, logPath } from './logger'
import { loadConfig } from './config'
import { resetPosition, setAlwaysOnTop, setQuitting, showAndFocus, toggleVisible } from './window'

let tray: Tray | null = null

export async function createTray(): Promise<void> {
  const b64 = trayIconB64.trim()
  const image = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'))
  if (image.isEmpty()) {
    log('error', '托盘图标解析失败（base64 为空或不合法），托盘将不可用')
    return
  }

  tray = new Tray(image.resize({ width: 16, height: 16 }))
  tray.setToolTip('Amadeus')
  tray.on('click', () => toggleVisible())

  const cfg = await loadConfig()
  let alwaysOnTop = cfg.alwaysOnTop

  const menu = Menu.buildFromTemplate([
    { label: '显示 / 收起', click: () => toggleVisible() },
    { label: '聚焦窗口', click: () => showAndFocus() },
    { type: 'separator' },
    {
      label: '窗口置顶',
      type: 'checkbox',
      checked: alwaysOnTop,
      click: async (item) => {
        alwaysOnTop = item.checked
        await setAlwaysOnTop(item.checked)
      }
    },
    { label: '重置位置', click: () => void resetPosition() },
    { type: 'separator' },
    {
      label: '打开日志目录',
      click: () => {
        const p = logPath()
        if (p) shell.showItemInFolder(p)
        else shell.openPath(app.getPath('userData'))
      }
    },
    {
      label: '打开数据目录',
      click: () => void shell.openPath(app.getPath('userData'))
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        setQuitting(true)
        app.quit()
      }
    }
  ])

  tray.setContextMenu(menu)
  log('info', '托盘已创建')
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}

// 供 future 使用：数据目录路径
export function dataDir(): string {
  return join(app.getPath('userData'))
}
