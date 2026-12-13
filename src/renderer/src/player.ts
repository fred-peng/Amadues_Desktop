import { isMounted, setMouthOpen } from './live2d'

/**
 * 语音播放与口型驱动。
 *
 * 用 Web Audio 而不是 <audio>：需要 AnalyserNode 取实时振幅来驱动嘴型，
 * 也方便随时打断、做段间淡入淡出。
 *
 * 每句是独立的 TTS 请求，直接首尾相接会有明显的"换人"感和爆音，
 * 所以这里做三件事：裁静音、统一响度、相邻段重叠 40ms。
 */

/** 相邻段重叠时长（秒）：抹掉接缝处的顿挫 */
const OVERLAP = 0.04
/** 段首尾淡入淡出（秒）：避免波形突变产生的爆音 */
const FADE = 0.008
/** 低于这个振幅视为静音 */
const SILENCE_THRESHOLD = 0.006
/** 每段统一到这个 RMS，避免音量忽大忽小 */
const TARGET_RMS = 0.08

let ctx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let queue: Array<{ mime: string; data: string }> = []
let raf = 0
let playing = false
/** 下一段应该开始的时间点（audioCtx 时间轴） */
let playhead = 0
const active = new Set<AudioBufferSourceNode>()
let chain: Promise<void> = Promise.resolve()

function ensureContext(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext()
    analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    analyser.smoothingTimeConstant = 0.6
    analyser.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

function rms(): number {
  if (!analyser) return 0
  const buf = new Uint8Array(analyser.fftSize)
  analyser.getByteTimeDomainData(buf)
  let sum = 0
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128
    sum += v * v
  }
  return Math.sqrt(sum / buf.length)
}

/** 当前口型/音量电平（0~1），背景波形也读它 */
let level = 0

export function getLevel(): number {
  return level
}

function startLipSync(): void {
  if (raf !== 0) return
  let smooth = 0
  const loop = (): void => {
    if (!playing) {
      setMouthOpen(0)
      level = 0
      raf = 0
      return
    }
    // 语音 RMS 大约 0.02~0.25，放大后做一点非线性，让嘴型更明显
    const raw = Math.min(1, rms() * 6.5)
    smooth = smooth * 0.65 + raw * 0.35
    level = smooth
    if (isMounted()) setMouthOpen(smooth)
    raf = requestAnimationFrame(loop)
  }
  raf = requestAnimationFrame(loop)
}

/**
 * 裁静音 + 响度归一 + 首尾淡入淡出。
 *
 * 拼接口型时最刺耳的是"句尾拖半秒静音 + 下一句突然起音"，
 * 裁掉静音后再叠 40ms，听感上就接近一口气说完。
 */
function prepareChunk(buffer: AudioBuffer): AudioBuffer {
  const audioCtx = ensureContext()
  const channels = buffer.numberOfChannels
  const total = buffer.length
  if (total === 0) return buffer

  const data: Float32Array[] = []
  for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c))

  // 找到第一个/最后一个有效采样
  let start = -1
  let end = -1
  for (let i = 0; i < total; i++) {
    let loud = false
    for (let c = 0; c < channels; c++) {
      if (Math.abs(data[c][i]) > SILENCE_THRESHOLD) {
        loud = true
        break
      }
    }
    if (loud) {
      if (start < 0) start = i
      end = i
    }
  }
  if (start < 0) return buffer

  const margin = Math.round(buffer.sampleRate * 0.015)
  start = Math.max(0, start - margin)
  end = Math.min(total - 1, end + margin)

  const frames = end - start + 1
  const out = audioCtx.createBuffer(channels, frames, buffer.sampleRate)

  // 归一化增益
  let sumSq = 0
  let count = 0
  for (let c = 0; c < channels; c++) {
    for (let i = start; i <= end; i++) {
      const v = data[c][i]
      sumSq += v * v
      count++
    }
  }
  const rmsValue = count > 0 ? Math.sqrt(sumSq / count) : 0
  const gain = rmsValue > 0.0005 ? Math.min(3, Math.max(0.5, TARGET_RMS / rmsValue)) : 1

  const fadeFrames = Math.max(1, Math.round(buffer.sampleRate * FADE))
  for (let c = 0; c < channels; c++) {
    const src = data[c]
    const dst = out.getChannelData(c)
    for (let i = 0; i < frames; i++) {
      let v = src[start + i] * gain
      if (i < fadeFrames) v *= i / fadeFrames
      const fromEnd = frames - 1 - i
      if (fromEnd < fadeFrames) v *= fromEnd / fadeFrames
      dst[i] = v
    }
  }

  return out
}

function schedule(buffer: AudioBuffer): void {
  const audioCtx = ensureContext()
  const src = audioCtx.createBufferSource()
  src.buffer = buffer
  src.connect(analyser as AnalyserNode)

  // 正常情况与上一段重叠 OVERLAP 秒；落后太多（解码慢）就从当前时间开始
  const startAt = Math.max(audioCtx.currentTime + 0.02, playhead - OVERLAP)
  src.start(startAt)
  playhead = startAt + buffer.duration

  active.add(src)
  src.onended = (): void => {
    active.delete(src)
    if (active.size === 0 && queue.length === 0) {
      playing = false
      setMouthOpen(0)
      level = 0
    }
  }
}

async function drainOne(): Promise<void> {
  const item = queue.shift()
  if (!item) return

  const audioCtx = ensureContext()
  let buffer: AudioBuffer
  try {
    buffer = await audioCtx.decodeAudioData(base64ToArrayBuffer(item.data))
  } catch (e) {
    console.warn('音频解码失败', e)
    return
  }

  if (!playing) {
    playing = true
    playhead = 0
    startLipSync()
  }
  schedule(prepareChunk(buffer))
}

export function enqueue(mime: string, data: string): void {
  queue.push({ mime, data })
  // 串行解码，保证播放顺序与到达顺序一致；单段出错不影响后续
  chain = chain.then(() => drainOne()).catch((e) => {
    console.warn('播放队列出错', e)
  })
}

export function stop(): void {
  queue = []
  playing = false
  playhead = 0
  for (const src of active) {
    try {
      src.onended = null
      src.stop()
    } catch {
      /* 已结束 */
    }
  }
  active.clear()
  setMouthOpen(0)
  level = 0
}

export function isPlaying(): boolean {
  return playing || queue.length > 0
}
