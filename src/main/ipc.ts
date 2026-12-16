import { app, dialog, ipcMain } from 'electron'
import { promises as fs } from 'node:fs'
import { llmApiKey, loadConfig, redactConfig, saveConfig } from './config'
import {
  dragEnd,
  dragMove,
  dragStart,
  fitWindow,
  getWin,
  isIgnoringMouse,
  notifyModelChanged,
  setChatHeight,
  setChatMode,
  setCloseToTray,
  setIgnoreMouse
} from './window'
import { resolveAssets } from './assets'
import { cancelChat, chatHistory, sendUserMessage } from './chat'
import { openLogsWindow, openPath } from './settings-window'
import { stopSpeaking } from './speech'
import { assetsRoot } from './protocol'
import { cloneSiliconflowVoice, synthesize, ttsSettings } from './tts'
import { clearMemory, exportTranscript, memorySnapshot } from './memory'
import { applyAutoLaunch, autoLaunchEffective, registerGlobalShortcut } from './behavior'
import { latestLogFile, tailLogs } from './logs'
import { log } from './logger'
import type {
  AppConfig,
  LogLevel,
  PreviewResult,
  SettingsPatch,
  SettingsView
} from '../shared/api'

let registered = false

/** 设置窗口读到的视图：密钥只报是否已配置 */
async function settingsView(): Promise<SettingsView> {
  const config = await loadConfig()
  const settings = ttsSettings(config)
  return {
    llm: {
      baseUrl: config.llm.baseUrl,
      model: config.llm.model,
      hasKey: llmApiKey(config).length > 0,
      temperature: config.llm.temperature
    },
    tts: {
      provider: config.tts.provider,
      model: config.tts.model,
      hasKey:
        config.tts.provider === 'local'
          ? true
          : config.tts.provider === 'siliconflow'
            ? settings.sfApiKey.length > 0
            : settings.fishApiKey.length > 0,
      voiceSet: config.tts.siliconflowVoice.length > 0
    },
    debug: { perf: config.debug.perf },
    behavior: { ...config.behavior },
    memory: memorySnapshot(),
    paths: {
      data: app.getPath('userData'),
      assets: assetsRoot(),
      logFile: latestLogFile()
    },
    autoLaunchEffective: autoLaunchEffective()
  }
}

/** 留空字段表示不修改 */
async function applySettingsPatch(patch: SettingsPatch): Promise<SettingsView> {
  const config = await loadConfig()
  const next: Partial<AppConfig> = {}

  if (patch.llm) {
    const llm = { ...config.llm }
    if (patch.llm.baseUrl && patch.llm.baseUrl.trim().length > 0) llm.baseUrl = patch.llm.baseUrl.trim()
    if (patch.llm.model && patch.llm.model.trim().length > 0) llm.model = patch.llm.model.trim()
    if (typeof patch.llm.temperature === 'number') {
      llm.temperature = Math.min(1.5, Math.max(0, patch.llm.temperature))
    }
    if (patch.llm.apiKey && patch.llm.apiKey.trim().length > 0) llm.apiKey = patch.llm.apiKey.trim()
    next.llm = llm
  }

  if (patch.tts) {
    const tts = { ...config.tts }
    if (patch.tts.provider) tts.provider = patch.tts.provider
    if (patch.tts.model && patch.tts.model.trim().length > 0) tts.model = patch.tts.model.trim()
    if (patch.tts.apiKey && patch.tts.apiKey.trim().length > 0) {
      const key = patch.tts.apiKey.trim()
      if (tts.provider === 'siliconflow') tts.siliconflowApiKey = key
      else tts.fishApiKey = key
    }
    if (patch.tts.clearVoice === true) tts.siliconflowVoice = ''
    next.tts = tts
  }

  if (patch.debug && typeof patch.debug.perf === 'boolean') {
    next.debug = { perf: patch.debug.perf }
  }

  if (patch.behavior) {
    const behavior = { ...config.behavior, ...patch.behavior }
    if (typeof behavior.globalShortcut === 'string') {
      behavior.globalShortcut = behavior.globalShortcut.trim().slice(0, 64)
    }
    behavior.autoLaunch = behavior.autoLaunch === true
    behavior.closeToTray = behavior.closeToTray === true
    next.behavior = behavior
  }

  await saveConfig(next)

  // 行为项需要立刻生效，而不只是写进配置
  if (next.behavior) {
    setCloseToTray(next.behavior.closeToTray)
    if (patch.behavior?.globalShortcut !== undefined) {
      registerGlobalShortcut(next.behavior.globalShortcut)
    }
    if (patch.behavior?.autoLaunch !== undefined) {
      applyAutoLaunch(next.behavior.autoLaunch)
    }
  }

  log('info', '设置已保存')
  return settingsView()
}

/** 导出对话：让用户选保存位置，返回路径（取消返回 null） */
async function exportChatFile(): Promise<string | null> {
  const win = getWin()
  const stamp = new Date().toISOString().slice(0, 10)
  const options = {
    title: '导出对话',
    defaultPath: `amadeus-chat-${stamp}.md`,
    filters: [{ name: 'Markdown', extensions: ['md'] }]
  }
  const result = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  await fs.writeFile(result.filePath, exportTranscript(), 'utf8')
  log('info', '对话已导出', { file: result.filePath })
  return result.filePath
}

/** 用当前配置合成一句试用语音 */
async function previewSpeech(): Promise<PreviewResult> {
  try {
    const config = await loadConfig()
    const settings = ttsSettings(config)
    if (settings.provider === 'none') {
      return { ok: false, message: 'TTS 已关闭（provider=none）' }
    }

    let voice = settings.provider === 'siliconflow' ? settings.sfVoice : ''
    if (settings.provider === 'siliconflow' && voice.length === 0) {
      voice = await cloneSiliconflowVoice(settings)
      await saveConfig({ tts: { ...config.tts, siliconflowVoice: voice } })
    }

    const audio = await synthesize('テスト、ちゃんと聞こえてる？', settings, voice)
    if (!audio) return { ok: false, message: '合成结果为空' }
    return { ok: true, mime: audio.mime, data: audio.data.toString('base64') }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}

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

  ipcMain.handle('config:get', async () => redactConfig(await loadConfig()))

  ipcMain.handle('config:set', async (_e, patch: Partial<AppConfig>) =>
    redactConfig(await saveConfig(patch))
  )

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

  ipcMain.on('window:chat-mode', (_e, on: boolean) => {
    setChatMode(Boolean(on))
  })

  ipcMain.on('window:chat-height', (_e, height: number) => {
    if (typeof height === 'number' && Number.isFinite(height)) setChatHeight(height)
  })

  ipcMain.handle('assets:info', async () => resolveAssets(await loadConfig()))

  ipcMain.handle('models:select', async (_e, id: string) => {
    if (typeof id === 'string' && id.length > 0) await selectModel(id)
    return resolveAssets(await loadConfig())
  })

  // ---------------- 对话 ----------------

  ipcMain.on('chat:send', (_e, text: string) => {
    const win = getWin()
    if (!win) {
      log('warn', 'chat:send 到达但没有窗口')
      return
    }
    void sendUserMessage(win, String(text ?? ''))
  })

  ipcMain.on('chat:cancel', () => cancelChat())

  ipcMain.handle('chat:history', () => chatHistory())

  ipcMain.on('speech:stop', () => {
    stopSpeaking()
    log('info', '朗读已停止')
  })

  // ---------------- 设置 ----------------

  ipcMain.handle('settings:get', () => settingsView())

  ipcMain.handle('settings:save', (_e, patch: SettingsPatch) => applySettingsPatch(patch ?? {}))

  ipcMain.handle('settings:preview', () => previewSpeech())

  ipcMain.on('app:open-path', (_e, which: string) => {
    openPath(which === 'logs' ? 'logs' : 'data')
  })

  ipcMain.on('window:open-logs', () => openLogsWindow())

  // ---------------- 日志与数据 ----------------

  ipcMain.handle('logs:tail', (_e, count: number) =>
    tailLogs(typeof count === 'number' ? count : 200)
  )

  ipcMain.handle('data:memory', () => memorySnapshot())

  ipcMain.handle('data:clear-memory', async () => {
    await clearMemory()
    log('info', '记忆已清空')
    return true
  })

  ipcMain.handle('data:export-chat', () => exportChatFile())

  ipcMain.on('renderer:log', (_e, level: LogLevel, message: string) => {
    const safeLevel: LogLevel = level === 'error' || level === 'warn' ? level : 'info'
    log(safeLevel, `[renderer] ${String(message).slice(0, 2000)}`)
  })

  log('info', 'IPC 已注册')
}
