import { app, globalShortcut, Menu } from 'electron'
import { createMainWindow, setQuitting, showAndFocus, toggleVisible } from './window'
import { createTray, destroyTray } from './tray'
import { registerIpc } from './ipc'
import { initLogger, log } from './logger'

const SHORTCUT = 'CommandOrControl+Alt+A'

// 单实例：重复启动只会把已有窗口叫出来
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    showAndFocus()
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.amadeus.desktop')
    Menu.setApplicationMenu(null)

    initLogger()
    log('info', 'Amadeus 启动', {
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome
    })

    registerIpc()

    try {
      await createMainWindow()
    } catch (e) {
      log('error', '创建主窗口失败', e instanceof Error ? e.stack : e)
    }

    try {
      await createTray()
    } catch (e) {
      log('error', '创建托盘失败', e instanceof Error ? e.stack : e)
    }

    const ok = globalShortcut.register(SHORTCUT, () => toggleVisible())
    if (!ok) log('warn', `全局快捷键注册失败：${SHORTCUT}`)
    else log('info', `全局快捷键已注册：${SHORTCUT}`)
  }).catch((e) => {
    log('error', '启动过程中未捕获的异常', e instanceof Error ? e.stack : e)
  })

  // 桌宠常驻：所有窗口关闭也不退出（退出走托盘菜单）
  app.on('window-all-closed', () => {
    log('info', '所有窗口已关闭（应用继续驻留托盘）')
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    destroyTray()
    setQuitting(true)
    log('info', 'Amadeus 退出')
  })
}
