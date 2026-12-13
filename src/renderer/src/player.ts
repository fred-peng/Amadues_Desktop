import { isMounted, setMouthOpen } from './live2d'

/**
 * 语音播放与口型驱动。
 *
 * 用 Web Audio 而不是 <audio>：需要 AnalyserNode 取实时振幅来驱动嘴型，
 * 也方便随时打断。
 */

let ctx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let source: AudioBufferSourceNode | null = null
let queue: Array<{ mime: string; data: string }> = []
let raf = 0
let playing = false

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

async function playNext(): Promise<void> {
  if (playing) return
  const item = queue.shift()
  if (!item) return

  const audioCtx = ensureContext()
  let buffer: AudioBuffer
  try {
    buffer = await audioCtx.decodeAudioData(base64ToArrayBuffer(item.data))
  } catch (e) {
    console.warn('音频解码失败', e)
    void playNext()
    return
  }

  playing = true
  startLipSync()

  const src = audioCtx.createBufferSource()
  src.buffer = buffer
  src.connect(analyser as AnalyserNode)
  source = src
  src.onended = (): void => {
    if (source === src) source = null
    playing = false
    void playNext()
  }
  src.start()
}

export function enqueue(mime: string, data: string): void {
  queue.push({ mime, data })
  void playNext()
}

export function stop(): void {
  queue = []
  playing = false
  if (source) {
    try {
      source.onended = null
      source.stop()
    } catch {
      /* 已结束 */
    }
    source = null
  }
  setMouthOpen(0)
}

export function isPlaying(): boolean {
  return playing || queue.length > 0
}
