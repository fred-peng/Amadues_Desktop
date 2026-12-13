import type { BrowserWindow } from 'electron'
import type { AppConfig } from '../shared/api'
import { saveConfig } from './config'
import { cloneSiliconflowVoice, synthesize, ttsSettings } from './tts'
import { matchClip, randomClip, readClip, type Clip } from './clips'
import { normalizeSpeech, splitSentences } from './format'
import { perfLog } from './perf'
import { log } from './logger'

/**
 * 把一段回复切句、逐句合成、推给渲染进程播放。
 *
 * 为什么逐句而不是整段：首句能在 1 秒内出声，整段要等好几秒。
 * 取消通过递增 sessionId 实现——旧 session 的合成结果直接丢弃。
 */

let session = 0
let running = false


export function stopSpeaking(): void {
  session += 1
  running = false
}

export async function speak(
  win: BrowserWindow,
  text: string,
  config: AppConfig,
  /** 本轮对话开始的时刻，用于算首段音频延迟 */
  t0 = performance.now()
): Promise<void> {
  const settings = ttsSettings(config)
  if (settings.provider === 'none') {
    log('info', 'TTS 已禁用（provider=none）')
    return
  }

  const sentences = splitSentences(text)
  if (sentences.length === 0) return

  stopSpeaking()
  const mySession = session
  running = true

  const send = (channel: string, payload: unknown): void => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }

  // 硅基流动必须先上传参考音频拿到音色 uri；只做一次，之后缓存在配置里
  let voice = settings.provider === 'siliconflow' ? settings.sfVoice : ''
  if (settings.provider === 'siliconflow' && voice.length === 0) {
    log('info', '首次朗读：正在克隆音色（上传参考音频）…')
    try {
      voice = await cloneSiliconflowVoice(settings)
      await saveConfig({ tts: { ...config.tts, siliconflowVoice: voice } })
      log('info', '音色克隆完成', { voice })
    } catch (e) {
      send('speech:error', e instanceof Error ? e.message : String(e))
      running = false
      return
    }
  }

  if (mySession !== session) return

  send('speech:start', { total: sentences.length, provider: settings.provider })
  log('info', '开始朗读', { sentences: sentences.length, provider: settings.provider })

  let firstAudioLogged = false
  const emit = (payload: unknown): void => {
    send('speech:audio', payload)
    if (!firstAudioLogged) {
      firstAudioLogged = true
      perfLog('首段音频', { sinceSend: performance.now() - t0 })
    }
  }

  for (let i = 0; i < sentences.length; i++) {
    if (mySession !== session) return
    const sentence = sentences[i]

    // 招牌台词优先用原声：克隆音色读固定台词始终差一口气
    const clip = matchClip(sentence)
    if (clip) {
      const buf = readClip(clip)
      if (buf) {
        emit({
          seq: i,
          total: sentences.length,
          mime: 'audio/wav',
          data: buf.toString('base64')
        })
        log('info', '使用原声台词', { id: clip.id, text: clip.text })
        continue
      }
    }

    try {
      // 命中不了原声才走合成，此时才做假名规范化（汉字名会被读错）
      const ttsText = normalizeSpeech(sentence)
      if (ttsText.length === 0) continue
      const audio = await synthesize(ttsText, settings, voice)
      if (mySession !== session) return
      if (!audio) continue
      emit({
        seq: i,
        total: sentences.length,
        mime: audio.mime,
        data: audio.data.toString('base64')
      })
    } catch (e) {
      if (mySession !== session) return
      send('speech:error', e instanceof Error ? e.message : String(e))
      running = false
      return
    }
  }

  if (mySession === session) {
    send('speech:end', { total: sentences.length })
    running = false
    log('info', '朗读完成', { sentences: sentences.length })
    perfLog('朗读总耗时', { total: performance.now() - t0 })
  }
}

export function isSpeaking(): boolean {
  return running
}

/** 手动播放一段原声台词（托盘菜单用） */
export function playClip(win: BrowserWindow, clip: Clip): void {
  const buf = readClip(clip)
  if (!buf) return
  stopSpeaking()
  running = false
  if (!win.isDestroyed()) {
    win.webContents.send('speech:audio', {
      seq: 0,
      total: 1,
      mime: 'audio/wav',
      data: buf.toString('base64')
    })
  }
  log('info', '手动播放台词', { id: clip.id, text: clip.text })
}

export function playRandomClip(win: BrowserWindow): void {
  const clip = randomClip()
  if (!clip) {
    log('warn', '台词库为空，无法播放')
    return
  }
  playClip(win, clip)
}
