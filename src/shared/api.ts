/** 主进程与渲染进程共享的类型契约（唯一事实来源） */

export interface LlmConfig {
  baseUrl: string
  model: string
  /** 主进程保存；下发给渲染进程时会被抹掉 */
  apiKey: string
  temperature: number
  maxTokens: number
}

export interface TtsConfig {
  provider: 'local' | 'siliconflow' | 'fish' | 'mock' | 'none'
  /** 当前 provider 使用的模型名 */
  model: string
  format: 'mp3' | 'wav'

  // 本地 GPT-SoVITS（侧车 HTTP 服务）
  /** 侧车地址，默认 http://127.0.0.1:9889 */
  localServerUrl: string
  /** 训练目录（含 envs/amadeus-tts 与 tools/tts-server.py） */
  localHome: string

  // Fish Audio
  /** 主进程保存；下发渲染进程时会被抹掉 */
  fishApiKey: string
  referenceId: string

  // 硅基流动
  /** 主进程保存；下发渲染进程时会被抹掉 */
  siliconflowApiKey: string
  /** 克隆成功后拿到的音色 uri，缓存起来避免重复上传 */
  siliconflowVoice: string

  // 克隆用的参考音频（留空则用 assets/voice/ 下的默认文件）
  refAudioPath: string
  refTextPath: string
}

export interface DebugConfig {
  /** 打开后日志里会记录首字/首段音频/打断耗时，平时关闭 */
  perf: boolean
}

export interface BehaviorConfig {
  /** 开机自启（默认关闭，需要用户显式打开） */
  autoLaunch: boolean
  /** 关闭窗口时收进托盘；关掉则关闭即退出 */
  closeToTray: boolean
  /** 全局快捷键，空字符串表示不注册 */
  globalShortcut: string
}

export interface AppConfig {
  version: number
  window: {
    x: number | null
    y: number | null
    width: number
    height: number
  }
  alwaysOnTop: boolean
  /** 选中的 Live2D 模型 id；null 表示用清单里的 default */
  modelId: string | null
  llm: LlmConfig
  tts: TtsConfig
  debug: DebugConfig
  behavior: BehaviorConfig
  chat: { height: number }
  ui: { frame: boolean }
}

export interface SpeechAudioChunk {
  seq: number
  total: number
  mime: string
  /** base64 */
  data: string
}

export interface SpeechStartInfo {
  total: number
  provider: string
}

/** 设置窗口读到的配置视图（密钥只报是否已配置） */
export interface SettingsView {
  llm: { baseUrl: string; model: string; hasKey: boolean; temperature: number }
  tts: {
    provider: TtsConfig['provider']
    model: string
    hasKey: boolean
    voiceSet: boolean
  }
  debug: { perf: boolean }
  behavior: BehaviorConfig
  memory: { facts: string[]; turns: number; summary: string }
  paths: { data: string; assets: string; logFile: string }
  /** 开机自启是否真的生效（打包版与开发版行为不同） */
  autoLaunchEffective: boolean
}

/** 保存时留空的字段表示"不修改" */
export interface SettingsPatch {
  llm?: { baseUrl?: string; model?: string; apiKey?: string; temperature?: number }
  tts?: {
    provider?: TtsConfig['provider']
    model?: string
    apiKey?: string
    /** 清掉已克隆的音色，下次朗读重新克隆 */
    clearVoice?: boolean
  }
  debug?: { perf?: boolean }
  behavior?: Partial<BehaviorConfig>
}

export interface LogTail {
  file: string
  lines: string[]
}

export interface MemorySnapshot {
  facts: string[]
  summary: string
  turns: number
}

export interface PreviewResult {
  ok: boolean
  message?: string
  mime?: string
  /** base64 */
  data?: string
}

export type LogLevel = 'info' | 'warn' | 'error'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** 清单里的一个模型，available 表示文件是否真的存在 */
export interface AssetModel {
  id: string
  name: string
  dir: string
  entry: string
  scale: number
  available: boolean
}

export interface AssetsInfo {
  root: string
  models: AssetModel[]
  /** 清单声明的默认 id */
  defaultId: string | null
  /** 实际会加载的 id（配置优先） */
  selectedId: string | null
  /** Cubism 4 运行时是否存在 */
  cubism4: boolean
  /** Cubism 2 运行时是否存在 */
  cubism2: boolean
}

/** 渲染进程通过 preload 暴露的 API，形状必须与 preload 完全一致 */
export interface AmadeusApi {
  /** 通知主进程是否让鼠标穿透到桌面 */
  setIgnoreMouse: (ignore: boolean) => void
  /** 拖拽：传入鼠标的屏幕坐标 */
  dragStart: (x: number, y: number) => void
  dragMove: (x: number, y: number) => void
  dragEnd: () => void
  /** 按模型实际尺寸调整窗口 */
  fitWindow: (size: { width: number; height: number }) => void
  /** 展开/收起聊天面板时给窗口加高 */
  setChatMode: (on: boolean) => void
  /** 手动调整面板高度（px），主进程会同步改窗口 */
  setChatHeight: (height: number) => void
  /** 背景框开关变化（托盘切换时推送） */
  onFrameChanged: (cb: (on: boolean) => void) => void
  getConfig: () => Promise<AppConfig>
  setConfig: (patch: Partial<AppConfig>) => Promise<AppConfig>
  /** 读取模型清单与运行时可用性 */
  getAssets: () => Promise<AssetsInfo>
  /** 主进程切换模型后通知渲染进程重新加载 */
  onModelChanged: (cb: (id: string | null) => void) => void
  log: (level: LogLevel, message: string) => void

  // ---- 对话 ----
  chatSend: (text: string) => void
  chatCancel: () => void
  chatHistory: () => Promise<ChatMessage[]>
  /** 流式增量 */
  onChatDelta: (cb: (text: string) => void) => void
  /** 一轮结束，返回完整文本 */
  onChatDone: (cb: (text: string) => void) => void
  onChatError: (cb: (message: string) => void) => void
  /** 本轮回答对应的表情名（模型自带 10 个之一） */
  onChatEmotion: (cb: (emotion: string) => void) => void

  // ---- 语音 ----
  /** 立即停止朗读（并丢弃排队中的合成结果） */
  speechStop: () => void
  onSpeechStart: (cb: (info: SpeechStartInfo) => void) => void
  onSpeechAudio: (cb: (chunk: SpeechAudioChunk) => void) => void
  onSpeechEnd: (cb: () => void) => void
  onSpeechError: (cb: (message: string) => void) => void

  // ---- 设置 ----
  settingsGet: () => Promise<SettingsView>
  settingsSave: (patch: SettingsPatch) => Promise<SettingsView>
  /** 用当前配置合成一句试听；音色还没克隆时会先克隆 */
  settingsPreview: () => Promise<PreviewResult>
  openDataDir: () => void
  openLogDir: () => void
  openLogsWindow: () => void

  // ---- 日志与数据 ----
  logsTail: (lines: number) => Promise<LogTail>
  memorySnapshot: () => Promise<MemorySnapshot>
  memoryClear: () => Promise<boolean>
  /** 导出对话到用户选择的文件；取消返回 null */
  exportChat: () => Promise<string | null>
}
