import { app, Menu, nativeImage, shell, Tray } from 'electron'
import trayIconB64 from './assets/tray-icon.b64?raw'
import { log, logPath } from './logger'
import { loadConfig, saveConfig } from './config'
import { resolveAssets } from './assets'
import { selectModel } from './ipc'
import { playRandomClip } from './speech'
import { configurePerf } from './perf'
import { openLogsWindow, openSettingsWindow } from './settings-window'
import {
  getWin,
  resetPosition,
  setAlwaysOnTop,
  setFrame,
  setQuitting,
  showAndFocus,
  toggleVisible
} from './window'

let tray: Tray | null = null

async function buildMenu(): Promise<Menu> {
  const config = await loadConfig()
  const assets = resolveAssets(config)
  const current = assets.selectedId

  const modelItems = assets.models
    .filter((m) => m.available)
    .map((m) => ({
      label: m.name,
      type: 'radio' as const,
      checked: m.id === current,
      click: async (): Promise<void> => {
        const ok = await selectModel(m.id)
        if (!ok) log('warn', '托盘切换模型失败', { id: m.id })
        await rebuildMenu()
      }
    }))

  return Menu.buildFromTemplate([
    { label: '显示 / 收起', click: () => toggleVisible() },
    { label: '聚焦窗口', click: () => showAndFocus() },
    { type: 'separator' },
    {
      label: '角色模型',
      submenu:
        modelItems.length > 0 ? modelItems : [{ label: '（未找到可用模型）', enabled: false }]
    },
    {
      label: '播一句招牌台词',
      click: () => {
        const win = getWin()
        if (win) playRandomClip(win)
      }
    },
    {
      label: '性能计时（写日志）',
      type: 'checkbox',
      checked: config.debug.perf,
      click: async (item): Promise<void> => {
        await saveConfig({ debug: { perf: item.checked } })
        configurePerf(item.checked)
        await rebuildMenu()
      }
    },
    {
      label: '显示背景框',
      type: 'checkbox',
      checked: config.ui.frame,
      click: async (item): Promise<void> => {
        await saveConfig({ ui: { frame: item.checked } })
        setFrame(item.checked)
        const win = getWin()
        if (win && !win.isDestroyed()) win.webContents.send('ui:frame', item.checked)
        await rebuildMenu()
      }
    },
    { type: 'separator' },
    {
      label: '窗口置顶',
      type: 'checkbox',
      checked: config.alwaysOnTop,
      click: async (item): Promise<void> => {
        await setAlwaysOnTop(item.checked)
        await rebuildMenu()
      }
    },
    {
      label: '设置…',
      click: () => openSettingsWindow()
    },
    {
      label: '日志…',
      click: () => openLogsWindow()
    },
    { label: '重置位置', click: () => void resetPosition() },
    { type: 'separator' },
    {
      label: '打开日志目录',
      click: () => {
        const p = logPath()
        if (p) shell.showItemInFolder(p)
        else void shell.openPath(app.getPath('userData'))
      }
    },
    { label: '打开数据目录', click: () => void shell.openPath(app.getPath('userData')) },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        setQuitting(true)
        app.quit()
      }
    }
  ])
}

/** 菜单里的勾选状态会变，切换后重建 */
export async function rebuildMenu(): Promise<void> {
  if (!tray) return
  tray.setContextMenu(await buildMenu())
}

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
  tray.setContextMenu(await buildMenu())
  log('info', '托盘已创建')
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}
