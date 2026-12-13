import { contextBridge, ipcRenderer } from 'electron'
import type {
  AmadeusApi,
  AppConfig,
  AssetsInfo,
  ChatMessage,
  LogTail,
  MemorySnapshot,
  PreviewResult,
  SettingsPatch,
  SettingsView,
  SpeechAudioChunk,
  SpeechStartInfo
} from '../shared/api'

const api: AmadeusApi = {
  setIgnoreMouse: (ignore: boolean) => ipcRenderer.send('window:ignore-mouse', ignore),
  dragStart: (x: number, y: number) => ipcRenderer.send('window:drag-start', { x, y }),
  dragMove: (x: number, y: number) => ipcRenderer.send('window:drag-move', { x, y }),
  dragEnd: () => ipcRenderer.send('window:drag-end'),
  fitWindow: (size) => ipcRenderer.send('window:fit', size),
  setChatMode: (on) => ipcRenderer.send('window:chat-mode', on),
  setChatHeight: (height) => ipcRenderer.send('window:chat-height', height),
  onFrameChanged: (cb) => {
    ipcRenderer.on('ui:frame', (_e, on: boolean) => cb(on))
  },
  getConfig: () => ipcRenderer.invoke('config:get') as Promise<AppConfig>,
  setConfig: (patch: Partial<AppConfig>) =>
    ipcRenderer.invoke('config:set', patch) as Promise<AppConfig>,
  getAssets: () => ipcRenderer.invoke('assets:info') as Promise<AssetsInfo>,
  onModelChanged: (cb: (id: string | null) => void) => {
    ipcRenderer.on('model:changed', (_e, id: string | null) => cb(id))
  },
  log: (level, message) => ipcRenderer.send('renderer:log', level, message),

  chatSend: (text: string) => ipcRenderer.send('chat:send', text),
  chatCancel: () => ipcRenderer.send('chat:cancel'),
  chatHistory: () => ipcRenderer.invoke('chat:history') as Promise<ChatMessage[]>,
  onChatDelta: (cb: (text: string) => void) => {
    ipcRenderer.on('chat:delta', (_e, text: string) => cb(text))
  },
  onChatDone: (cb: (text: string) => void) => {
    ipcRenderer.on('chat:done', (_e, text: string) => cb(text))
  },
  onChatError: (cb: (message: string) => void) => {
    ipcRenderer.on('chat:error', (_e, message: string) => cb(message))
  },
  onChatEmotion: (cb: (emotion: string) => void) => {
    ipcRenderer.on('chat:emotion', (_e, emotion: string) => cb(emotion))
  },

  speechStop: () => ipcRenderer.send('speech:stop'),
  onSpeechStart: (cb: (info: SpeechStartInfo) => void) => {
    ipcRenderer.on('speech:start', (_e, info: SpeechStartInfo) => cb(info))
  },
  onSpeechAudio: (cb: (chunk: SpeechAudioChunk) => void) => {
    ipcRenderer.on('speech:audio', (_e, chunk: SpeechAudioChunk) => cb(chunk))
  },
  onSpeechEnd: (cb: () => void) => {
    ipcRenderer.on('speech:end', () => cb())
  },
  onSpeechError: (cb: (message: string) => void) => {
    ipcRenderer.on('speech:error', (_e, message: string) => cb(message))
  },

  settingsGet: () => ipcRenderer.invoke('settings:get') as Promise<SettingsView>,
  settingsSave: (patch: SettingsPatch) =>
    ipcRenderer.invoke('settings:save', patch) as Promise<SettingsView>,
  settingsPreview: () => ipcRenderer.invoke('settings:preview') as Promise<PreviewResult>,
  openDataDir: () => ipcRenderer.send('app:open-path', 'data'),
  openLogDir: () => ipcRenderer.send('app:open-path', 'logs'),
  openLogsWindow: () => ipcRenderer.send('window:open-logs'),

  logsTail: (lines: number) => ipcRenderer.invoke('logs:tail', lines) as Promise<LogTail>,
  memorySnapshot: () => ipcRenderer.invoke('data:memory') as Promise<MemorySnapshot>,
  memoryClear: () => ipcRenderer.invoke('data:clear-memory') as Promise<boolean>,
  exportChat: () => ipcRenderer.invoke('data:export-chat') as Promise<string | null>
}

contextBridge.exposeInMainWorld('amadeus', api)
