import { app, globalShortcut, Menu } from 'electron'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createMainWindow,
  initChatHeight,
  setCloseToTray,
  setFrame,
  setQuitting,
  showAndFocus
} from './window'
import { createTray, destroyTray } from './tray'
import { registerIpc } from './ipc'
import { handleAssetsProtocol, registerAssetsScheme } from './protocol'
import { initLogger, log } from './logger'
import { loadConfig, llmApiKey } from './config'
import { loadMemory } from './memory'
import { ttsSettings } from './tts'
import { ensureLocalTts, stopLocalTts } from './local-tts'
import { configurePerf } from './perf'
import { applyAutoLaunch, autoLaunchEffective, applyBehaviorFromConfig } from './behavior'

// 自定义协议必须在 app ready 之前注册
registerAssetsScheme()

// 数据目录：默认跟随系统，但允许用 AMADEUS_DATA_DIR 指定。
// 桌面版通过启动器把它指到工作区的 .data/，避免往 C 盘写配置与日志。
// 必须在 requestSingleInstanceLock / app ready 之前设置。
const dataDirOverride = process.env['AMADEUS_DATA_DIR']
if (dataDirOverride && dataDirOverride.length > 0) {
  try {
    mkdirSync(dataDirOverride, { recursive: true })
    app.setPath('userData', dataDirOverride)
  } catch (e) {
    console.error('[amadeus] 设置数据目录失败，回落到系统默认路径', e)
  }
}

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
      chrome: process.versions.chrome,
      userData: app.getPath('userData')
    })

    registerIpc()
    handleAssetsProtocol()
    await loadMemory()

    // 记录 pid：启动器据此判断是否已有实例在跑（避免"新构建不生效"的困惑）
    try {
      const pidFile = join(app.getPath('userData'), 'instance.pid')
      writeFileSync(pidFile, String(process.pid), 'utf8')
      app.on('will-quit', () => {
        try {
          rmSync(pidFile, { force: true })
        } catch {
          /* ignore */
        }
      })
    } catch (e) {
      log('warn', '写入实例 pid 失败', e instanceof Error ? e.message : e)
    }

    try {
      const config = await loadConfig()
      configurePerf(config.debug.perf || process.env['AMADEUS_PERF'] === '1')
      log('info', '对话配置', {
        baseUrl: config.llm.baseUrl,
        model: config.llm.model,
        hasKey: llmApiKey(config).length > 0
      })
      log('info', '语音配置', {
        provider: config.tts.provider,
        model: config.tts.model,
        hasKey:
          config.tts.provider === 'local'
            ? true
            : config.tts.provider === 'siliconflow'
              ? ttsSettings(config).sfApiKey.length > 0
              : ttsSettings(config).fishApiKey.length > 0
      })

      // 本地优先：启动时就把侧车拉起来预热（模型加载要十几秒），不阻塞窗口
      if (config.tts.provider === 'local') {
        const local = ttsSettings(config)
        void ensureLocalTts({ localHome: local.localHome, localUrl: local.localUrl }).catch((e) => {
          log('warn', '本地 TTS 侧车预热失败，首次朗读时会重试', e instanceof Error ? e.message : e)
        })
      }

      // 行为项：关闭窗口的语义 + 开机自启（只在和系统状态不一致时写一次）
      setCloseToTray(config.behavior.closeToTray)
      initChatHeight(config.chat.height)
      setFrame(config.ui.frame)
      if (config.behavior.autoLaunch !== autoLaunchEffective()) {
        applyAutoLaunch(config.behavior.autoLaunch)
      }
      await applyBehaviorFromConfig()
    } catch (e) {
      log('warn', '读取对话配置失败', e instanceof Error ? e.message : e)
    }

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
    stopLocalTts()
    setQuitting(true)
    log('info', 'Amadeus 退出')
  })
}
