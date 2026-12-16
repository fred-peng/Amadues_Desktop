import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import type { AppConfig } from '../shared/api'
import { assetsRoot } from './protocol'
import { log } from './logger'
import { localTts } from './local-tts'

export interface TtsAudio {
  data: Buffer
  mime: string
}

export type TtsProviderId = 'local' | 'siliconflow' | 'fish' | 'mock' | 'none'

export interface TtsSettings {
  provider: TtsProviderId
  model: string
  format: 'mp3' | 'wav'
  fishApiKey: string
  referenceId: string
  sfApiKey: string
  sfBase: string
  sfVoice: string
  refAudioPath: string
  refText: string
  localUrl: string
  localHome: string
}

function env(key: string): string {
  const v = process.env[key]
  return v && v.trim().length > 0 ? v.trim() : ''
}

function defaultVoiceDir(): string {
  return join(assetsRoot(), 'voice')
}

export function ttsSettings(config: AppConfig): TtsSettings {
  const provider = (env('AMADEUS_TTS_PROVIDER') || config.tts.provider) as TtsProviderId
  const valid: TtsProviderId[] = ['local', 'siliconflow', 'fish', 'mock', 'none']

  const refAudioPath = config.tts.refAudioPath || join(defaultVoiceDir(), 'kurisu-ja.wav')
  const refTextPath = config.tts.refTextPath || join(defaultVoiceDir(), 'kurisu-ja.txt')

  let refText = ''
  try {
    refText = readFileSync(refTextPath, 'utf8').trim()
  } catch {
    log('warn', '读不到参考音频的转写文本，音色克隆可能失败', { refTextPath })
  }

  return {
    provider: valid.includes(provider) ? provider : 'siliconflow',
    model: env('AMADEUS_TTS_MODEL') || config.tts.model,
    format: config.tts.format,
    fishApiKey: env('AMADEUS_FISH_API_KEY') || config.tts.fishApiKey,
    referenceId: env('AMADEUS_TTS_REFERENCE_ID') || config.tts.referenceId,
    sfApiKey: env('AMADEUS_SILICONFLOW_API_KEY') || config.tts.siliconflowApiKey,
    sfBase: env('AMADEUS_SILICONFLOW_BASE') || 'https://api.siliconflow.cn/v1',
    sfVoice: config.tts.siliconflowVoice,
    refAudioPath,
    refText,
    localUrl: env('AMADEUS_LOCAL_TTS_URL') || config.tts.localServerUrl || 'http://127.0.0.1:9889',
    localHome: env('AMADEUS_TTS_HOME') || config.tts.localHome || join(homedir(), 'AmadeusTTS')
  }
}

function mimeFor(format: string): string {
  return format === 'wav' ? 'audio/wav' : 'audio/mpeg'
}

// ---------------- 硅基流动 ----------------

/** 上传参考音频做零样本克隆，返回可复用的 voice uri */
export async function cloneSiliconflowVoice(s: TtsSettings): Promise<string> {
  if (s.sfApiKey.length === 0) {
    throw new Error('缺少 SiliconFlow API Key（AMADEUS_SILICONFLOW_API_KEY）')
  }
  if (s.refText.length === 0) {
    throw new Error('缺少参考音频的转写文本（assets/voice/kurisu-ja.txt）')
  }

  const audio = readFileSync(s.refAudioPath)
  const form = new FormData()
  form.append('file', new Blob([audio], { type: 'audio/wav' }), basename(s.refAudioPath))
  form.append('model', s.model)
  form.append('customName', 'amadeus-kurisu-ja')
  form.append('text', s.refText)

  const res = await fetch(`${s.sfBase}/uploads/audio/voice`, {
    method: 'POST',
    headers: { authorization: `Bearer ${s.sfApiKey}` },
    body: form
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`音色克隆失败 HTTP ${res.status}${detail ? '：' + detail.slice(0, 200) : ''}`)
  }

  const json = (await res.json()) as { uri?: string }
  if (!json.uri) throw new Error('音色克隆没有返回 uri')
  return json.uri
}

async function siliconflowTts(text: string, s: TtsSettings, voice: string): Promise<TtsAudio> {
  if (s.sfApiKey.length === 0) {
    throw new Error('缺少 SiliconFlow API Key（AMADEUS_SILICONFLOW_API_KEY）')
  }
  if (voice.length === 0) {
    throw new Error('没有可用的克隆音色 uri')
  }

  const res = await fetch(`${s.sfBase}/audio/speech`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${s.sfApiKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: s.model,
      input: text,
      voice,
      response_format: s.format
    })
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`TTS HTTP ${res.status}${detail ? '：' + detail.slice(0, 200) : ''}`)
  }

  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length < 512) throw new Error('TTS 返回的音频过短')
  return { data: buf, mime: mimeFor(s.format) }
}

// ---------------- Fish（备用，国内不可达） ----------------

async function fishTts(text: string, s: TtsSettings): Promise<TtsAudio | null> {
  if (s.fishApiKey.length === 0) {
    throw new Error('缺少 Fish Audio API Key（AMADEUS_FISH_API_KEY）')
  }

  const res = await fetch('https://api.fish.audio/v1/tts', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${s.fishApiKey}`,
      'content-type': 'application/json',
      model: s.model
    },
    body: JSON.stringify({
      text,
      reference_id: s.referenceId,
      format: s.format,
      ...(s.format === 'mp3' ? { mp3_bitrate: 64 } : {}),
      latency: 'balanced'
    })
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`Fish TTS HTTP ${res.status}${detail ? '：' + detail.slice(0, 200) : ''}`)
  }

  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length < 512) throw new Error('Fish TTS 返回的音频过短')
  return { data: buf, mime: mimeFor(s.format) }
}

// ---------------- mock ----------------

/** 没有 Key 时用来验证播放/口型链路：一段带包络的正弦波 */
function mockTts(text: string): TtsAudio {
  const sampleRate = 24000
  const seconds = Math.min(2.4, Math.max(0.6, text.length * 0.09))
  const total = Math.floor(sampleRate * seconds)
  const buffer = Buffer.alloc(44 + total * 2)

  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + total * 2, 4)
  buffer.write('WAVE', 8, 'ascii')
  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(total * 2, 40)

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    const envelope = Math.max(0, Math.sin(Math.PI * 3.5 * t)) ** 0.6
    const freq = 180 + 40 * Math.sin(2 * Math.PI * 0.7 * t)
    const sample = Math.sin(2 * Math.PI * freq * t) * envelope * 0.28
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2)
  }

  return { data: buffer, mime: 'audio/wav' }
}

// ---------------- 统一入口 ----------------

export async function synthesize(
  text: string,
  s: TtsSettings,
  voice = ''
): Promise<TtsAudio | null> {
  const trimmed = text.trim()
  if (trimmed.length === 0) return null

  if (s.provider === 'none') return null
  if (s.provider === 'mock') return mockTts(trimmed)
  if (s.provider === 'local') {
    return localTts(trimmed, { localHome: s.localHome, localUrl: s.localUrl })
  }
  if (s.provider === 'siliconflow') return siliconflowTts(trimmed, s, voice)

  try {
    return await fishTts(trimmed, s)
  } catch (e) {
    log('error', 'TTS 合成失败', e instanceof Error ? e.message : e)
    throw e
  }
}
