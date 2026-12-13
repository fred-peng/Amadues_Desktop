import type { AppConfig } from '../shared/api'
import { log } from './logger'

export interface TtsAudio {
  data: Buffer
  mime: string
}

export type TtsProviderId = 'fish' | 'mock' | 'none'

export interface TtsSettings {
  provider: TtsProviderId
  apiKey: string
  referenceId: string
  model: string
  format: 'mp3' | 'wav'
}

function env(key: string): string {
  const v = process.env[key]
  return v && v.trim().length > 0 ? v.trim() : ''
}

export function ttsSettings(config: AppConfig): TtsSettings {
  const provider = (env('AMADEUS_TTS_PROVIDER') || config.tts.provider) as TtsProviderId
  return {
    provider: provider === 'mock' || provider === 'none' || provider === 'fish' ? provider : 'fish',
    apiKey: env('AMADEUS_FISH_API_KEY') || config.tts.fishApiKey,
    referenceId: env('AMADEUS_TTS_REFERENCE_ID') || config.tts.referenceId,
    model: env('AMADEUS_TTS_MODEL') || config.tts.model,
    format: config.tts.format
  }
}

/** Fish Audio：POST /v1/tts，model 走请求头，reference_id 放 body */
async function fishTts(text: string, s: TtsSettings): Promise<TtsAudio | null> {
  if (s.apiKey.length === 0) {
    throw new Error('缺少 Fish Audio API Key（AMADEUS_FISH_API_KEY 或 .data/config.json 的 tts.fishApiKey）')
  }

  const res = await fetch('https://api.fish.audio/v1/tts', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${s.apiKey}`,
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
  return { data: buf, mime: s.format === 'wav' ? 'audio/wav' : 'audio/mpeg' }
}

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
  buffer.writeUInt16LE(1, 20) // PCM
  buffer.writeUInt16LE(1, 22) // mono
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(total * 2, 40)

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate
    // 音节感：3.5Hz 的幅度包络 + 轻微频率滑动
    const env = Math.max(0, Math.sin(Math.PI * 3.5 * t)) ** 0.6
    const freq = 180 + 40 * Math.sin(2 * Math.PI * 0.7 * t)
    const sample = Math.sin(2 * Math.PI * freq * t) * env * 0.28
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2)
  }

  return { data: buffer, mime: 'audio/wav' }
}

export async function synthesize(text: string, s: TtsSettings): Promise<TtsAudio | null> {
  const trimmed = text.trim()
  if (trimmed.length === 0) return null

  if (s.provider === 'none') return null
  if (s.provider === 'mock') return mockTts(trimmed)

  try {
    return await fishTts(trimmed, s)
  } catch (e) {
    log('error', 'TTS 合成失败', e instanceof Error ? e.message : e)
    throw e
  }
}
