import { app } from 'electron'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AppConfig } from '../shared/api'

export type { AppConfig }

const DEFAULT_CONFIG: AppConfig = {
  version: 3,
  window: { x: null, y: null, width: 380, height: 560 },
  alwaysOnTop: true,
  modelId: null,
  llm: {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: '',
    temperature: 0.8,
    maxTokens: 400
  },
  tts: {
    provider: 'local',
    model: 'FunAudioLLM/CosyVoice2-0.5B',
    // wav 无损：mp3 走的是 ~94kbps 的低码率，长句上能听出压缩感
    format: 'wav',
    // 本地 GPT-SoVITS 侧车（第二轮微调权重），默认本地优先
    localServerUrl: 'http://127.0.0.1:9889',
    localHome: process.env['AMADEUS_TTS_HOME'] ?? join(homedir(), 'AmadeusTTS'),
    fishApiKey: '',
    // 社区里的红莉栖音色（fish.audio，国内连不上，留作备用）
    referenceId: 'b450b19370434173b121446057622e9b',
    siliconflowApiKey: '',
    siliconflowVoice: '',
    refAudioPath: '',
    refTextPath: ''
  },
  debug: {
    perf: false
  },
  behavior: {
    // 默认关闭：开机自启必须由用户显式打开
    autoLaunch: false,
    closeToTray: true,
    globalShortcut: 'CommandOrControl+Alt+A'
  },
  chat: {
    height: 132
  },
  ui: {
    frame: true
  }
}

let cache: AppConfig | null = null

function configPath(): string {
  return join(app.getPath('userData'), 'config.json')
}

export async function loadConfig(): Promise<AppConfig> {
  if (cache) return cache
  try {
    const raw = await fs.readFile(configPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<AppConfig>
    cache = {
      ...DEFAULT_CONFIG,
      ...parsed,
      window: { ...DEFAULT_CONFIG.window, ...(parsed.window ?? {}) },
      llm: { ...DEFAULT_CONFIG.llm, ...(parsed.llm ?? {}) },
      tts: { ...DEFAULT_CONFIG.tts, ...(parsed.tts ?? {}) },
      debug: { ...DEFAULT_CONFIG.debug, ...(parsed.debug ?? {}) },
      behavior: { ...DEFAULT_CONFIG.behavior, ...(parsed.behavior ?? {}) },
      chat: { ...DEFAULT_CONFIG.chat, ...(parsed.chat ?? {}) },
      ui: { ...DEFAULT_CONFIG.ui, ...(parsed.ui ?? {}) }
    }

    // 迁移：早期版本默认用 mp3（~94kbps），长句能听出压缩感，改为无损 wav
    if ((parsed.version ?? 1) < 2) {
      cache.version = 2
      if (cache.tts.format === 'mp3') cache.tts.format = 'wav'
    }

    // 迁移到 v3：本地微调模型可用，默认改用本地（云端仍可在设置里切回）
    if ((parsed.version ?? 1) < 3) {
      cache.version = 3
      if (cache.tts.provider === 'siliconflow') cache.tts.provider = 'local'
    }
  } catch {
    // 首次启动或文件损坏：回落到默认值
    cache = structuredClone(DEFAULT_CONFIG)
  }
  return cache
}

/** 原子写：先写 .tmp 再 rename，避免半截文件 */
export async function saveConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const cur = await loadConfig()
  const next: AppConfig = {
    ...cur,
    ...patch,
    window: { ...cur.window, ...(patch.window ?? {}) },
    llm: { ...cur.llm, ...(patch.llm ?? {}) },
    tts: { ...cur.tts, ...(patch.tts ?? {}) },
    debug: { ...cur.debug, ...(patch.debug ?? {}) },
    behavior: { ...cur.behavior, ...(patch.behavior ?? {}) },
    chat: { ...cur.chat, ...(patch.chat ?? {}) },
    ui: { ...cur.ui, ...(patch.ui ?? {}) }
  }
  cache = next
  const p = configPath()
  const tmp = p + '.tmp'
  await fs.mkdir(dirname(p), { recursive: true })
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8')
  await fs.rename(tmp, p)
  return next
}

/** 下发到渲染进程前抹掉密钥 */
export function redactConfig(config: AppConfig): AppConfig {
  return {
    ...config,
    llm: { ...config.llm, apiKey: '' },
    tts: { ...config.tts, fishApiKey: '' }
  }
}

export interface LlmSettings {
  baseUrl: string
  model: string
  apiKey: string
  temperature: number
  maxTokens: number
}

export function llmApiKey(config: AppConfig): string {
  const fromEnv = process.env['AMADEUS_LLM_API_KEY']
  if (fromEnv && fromEnv.trim().length > 0) return fromEnv.trim()
  return config.llm.apiKey
}

/** 环境变量优先于配置文件，方便临时换接口/换模型 */
export function llmSettings(config: AppConfig): LlmSettings {
  const envBase = process.env['AMADEUS_LLM_BASE_URL']
  const envModel = process.env['AMADEUS_LLM_MODEL']
  return {
    baseUrl: envBase && envBase.trim().length > 0 ? envBase.trim() : config.llm.baseUrl,
    model: envModel && envModel.trim().length > 0 ? envModel.trim() : config.llm.model,
    apiKey: llmApiKey(config),
    temperature: config.llm.temperature,
    maxTokens: config.llm.maxTokens
  }
}
