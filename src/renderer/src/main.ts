import type { AssetsInfo } from '../../shared/api'
import logoUrl from './assets/amadeus-logo.webp'
import {
  destroyLive2D,
  hitTest as hitModel,
  isMounted,
  layout as live2dLayout,
  mountLive2D,
  setExpression
} from './live2d'
import { enqueue as enqueueSpeech, getLevel, isPlaying as isSpeaking, stop as stopSpeech } from './player'

const api = window.amadeus

const CHAT_MIN = 96
const CHAT_MAX = 440

const stage = document.getElementById('stage') as HTMLDivElement
const card = document.getElementById('character') as HTMLDivElement
const cardName = document.getElementById('card-name') as HTMLDivElement
const cardSub = document.getElementById('card-sub') as HTMLDivElement
const hud = document.getElementById('hud') as HTMLDivElement

const chat = document.getElementById('chat') as HTMLDivElement
const chatLog = document.getElementById('chat-log') as HTMLDivElement
const chatInput = document.getElementById('chat-input') as HTMLInputElement
const chatSend = document.getElementById('chat-send') as HTMLButtonElement
const chatResize = document.getElementById('chat-resize') as HTMLDivElement
const frameLogo = document.getElementById('frame-logo') as HTMLImageElement
const waveEl = document.getElementById('frame-wave') as HTMLDivElement

frameLogo.src = logoUrl

// ---------------- 背景波形 ----------------

const BAR_COUNT = 44
const bars: HTMLDivElement[] = []
const barHeights = new Array<number>(BAR_COUNT).fill(0)
const levels = new Array<number>(BAR_COUNT).fill(0)

for (let i = 0; i < BAR_COUNT; i++) {
  const bar = document.createElement('i')
  waveEl.appendChild(bar)
  bars.push(bar as HTMLDivElement)
}

let waveAt = 0

/** 把真实音频电平推成一条向左流动的波形；没声音时自然衰减成一条细线 */
function tickWave(now: number): void {
  requestAnimationFrame(tickWave)
  if (now - waveAt < 33) return
  waveAt = now

  const level = getLevel()
  levels.shift()
  levels.push(level)

  for (let i = 0; i < BAR_COUNT; i++) {
    // 两端低、中间高，看起来更像一条完整的电平带
    const shape = 0.45 + 0.55 * Math.sin((i / (BAR_COUNT - 1)) * Math.PI)
    const target = 2 + levels[i] * shape * 40
    const prev = barHeights[i]
    const next = prev + (target - prev) * 0.45
    if (Math.abs(next - prev) < 0.4) continue
    barHeights[i] = next
    bars[i].style.height = `${next.toFixed(1)}px`
  }
}

// ---------------- 遥测条 ----------------

function setMeter(id: 'voice' | 'mem' | 'turn', ratio: number, text: string): void {
  const fill = document.getElementById(`m-${id}`) as HTMLElement | null
  const value = document.getElementById(`v-${id}`) as HTMLElement | null
  if (fill) fill.style.width = `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`
  if (value) value.textContent = text
}

async function refreshTelemetry(): Promise<void> {
  const [cfg, mem] = await Promise.all([
    api.getConfig().catch(() => null),
    api.memorySnapshot().catch(() => null)
  ])
  const provider = cfg?.tts?.provider ?? 'none'
  const voiceOn =
    provider === 'fish' ||
    (provider === 'siliconflow' && (cfg?.tts?.siliconflowVoice ?? '').length > 0)
  setMeter('voice', voiceOn ? 1 : provider === 'none' ? 0 : 0.35, voiceOn ? 'OK' : 'RAW')

  const facts = mem?.facts?.length ?? 0
  setMeter('mem', facts / 12, String(facts))

  const turns = mem?.turns ?? 0
  setMeter('turn', turns / 60, String(turns))
}

let canvas = document.getElementById('stage-canvas') as HTMLCanvasElement

let ignoring = true
let dragging = false
let dragMoved = false
let debug = false
let chatOpen = false
let streaming = false
let streamingEl: HTMLDivElement | null = null
let perfOn = false
/** 面板高度（px），与主进程的窗口尺寸保持一致 */
let chatHeight = 132

let lastX = 0
let lastY = 0
const dragStartScreen = { x: 0, y: 0 }

let frames = 0
let lastFpsAt = performance.now()
let fps = 0

// ---------------- 命中测试 ----------------

function elementAt(x: number, y: number): Element | null {
  return document.elementFromPoint(x, y)
}

function isOverChat(x: number, y: number): boolean {
  const el = elementAt(x, y)
  return el !== null && el.closest('#chat') !== null
}

function domHit(x: number, y: number): boolean {
  const el = elementAt(x, y)
  return el !== null && el.closest('#character') !== null
}

function hitAt(x: number, y: number): boolean {
  if (isOverChat(x, y)) return true
  return isMounted() ? hitModel(x, y) : domHit(x, y)
}

function setIgnore(next: boolean): void {
  if (next === ignoring) return
  ignoring = next
  api.setIgnoreMouse(next)
  renderHud()
}

window.addEventListener('mousemove', (e) => {
  lastX = e.clientX
  lastY = e.clientY
  if (dragging) return
  setIgnore(!hitAt(e.clientX, e.clientY))
})

window.addEventListener('mouseout', (e) => {
  if (dragging) return
  if (e.relatedTarget === null) setIgnore(true)
})

// ---------------- 拖拽 / 单击 ----------------

stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  if (isOverChat(e.clientX, e.clientY)) return
  if (!hitAt(e.clientX, e.clientY)) return

  dragging = true
  dragMoved = false
  dragStartScreen.x = e.screenX
  dragStartScreen.y = e.screenY
  card.classList.add('dragging')
  stage.setPointerCapture(e.pointerId)
  api.dragStart(e.screenX, e.screenY)
  e.preventDefault()
})

stage.addEventListener('pointermove', (e) => {
  if (!dragging) return
  if (
    Math.abs(e.screenX - dragStartScreen.x) > 3 ||
    Math.abs(e.screenY - dragStartScreen.y) > 3
  ) {
    dragMoved = true
  }
  api.dragMove(e.screenX, e.screenY)
})

function endDrag(e: PointerEvent): void {
  if (!dragging) return
  dragging = false
  card.classList.remove('dragging')
  try {
    stage.releasePointerCapture(e.pointerId)
  } catch {
    /* 指针已释放 */
  }
  api.dragEnd()
  if (!dragMoved) openChat()
}

stage.addEventListener('pointerup', endDrag)
stage.addEventListener('pointercancel', endDrag)

// ---------------- 对话 ----------------

function openChat(): void {
  // 正在说话时，点一下是"打断"，不是"打开对话"
  if (isSpeaking()) {
    stopSpeechNow('click')
    return
  }
  if (chatOpen) return
  chatOpen = true
  chat.hidden = false
  chat.style.height = `${chatHeight}px`
  api.setChatMode(true)
  relayout()
  chatInput.focus()
  renderHud()
}

/** 按当前状态重新摆放模型（面板展开时把角色抬到面板之上） */
function relayout(): void {
  const inset = chatOpen ? chatHeight : 0
  live2dLayout(inset)
  document.documentElement.style.setProperty('--panel-h', `${inset}px`)
}

/** 打断并记录本地耗时（只有开了性能计时才写日志） */
function stopSpeechNow(reason: string): void {
  const t = performance.now()
  stopSpeech()
  api.speechStop()
  if (perfOn) api.log('info', `[perf] 打断(${reason}) ${Math.round(performance.now() - t)}ms`)
}

function closeChat(): void {
  if (!chatOpen) return
  chatOpen = false
  chat.hidden = true
  api.setChatMode(false)
  relayout()
  chatInput.blur()
  renderHud()
}

// ---------------- 面板高度调整 ----------------

let resizingChat = false
let resizeStartY = 0
let resizeStartH = 0

chatResize.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  e.stopPropagation()
  resizingChat = true
  resizeStartY = e.screenY
  resizeStartH = chatHeight
  chatResize.setPointerCapture(e.pointerId)
  chat.classList.add('resizing')
})

chatResize.addEventListener('pointermove', (e) => {
  if (!resizingChat) return
  e.stopPropagation()
  // 往上拖 = 变高
  const next = Math.round(
    Math.min(CHAT_MAX, Math.max(CHAT_MIN, resizeStartH - (e.screenY - resizeStartY)))
  )
  if (next === chatHeight) return
  chatHeight = next
  chat.style.height = `${chatHeight}px`
  api.setChatHeight(chatHeight)
  relayout()
})

function endResize(e: PointerEvent): void {
  if (!resizingChat) return
  resizingChat = false
  chatResize.releasePointerCapture?.(e.pointerId)
  chat.classList.remove('resizing')
  void api.setConfig({ chat: { height: chatHeight } })
  api.log('info', `面板高度已保存：${chatHeight}px`)
}

chatResize.addEventListener('pointerup', endResize)
chatResize.addEventListener('pointercancel', endResize)

function addLine(kind: 'user' | 'assistant' | 'error', text: string): HTMLDivElement {
  const el = document.createElement('div')
  el.className = `chat-line ${kind}`
  el.textContent = text
  chatLog.appendChild(el)
  chatLog.scrollTop = chatLog.scrollHeight
  return el
}

function setStreaming(on: boolean): void {
  streaming = on
  chatSend.disabled = on
}

function sendText(): void {
  const text = chatInput.value.trim()
  if (text.length === 0 || streaming) return
  chatInput.value = ''
  setExpression('neutral')
  addLine('user', text)
  streamingEl = addLine('assistant', '')
  streamingEl.classList.add('pending')
  setStreaming(true)
  api.chatSend(text)
}

chatSend.addEventListener('click', () => sendText())

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    sendText()
  }
})

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (streaming) {
      api.chatCancel()
    } else if (isSpeaking()) {
      stopSpeechNow('esc')
    } else {
      closeChat()
    }
    return
  }
  if (e.key.toLowerCase() === 'd' && !chatOpen) {
    debug = !debug
    renderHud()
  }
})

api.onChatDelta((chunk) => {
  if (!streamingEl) return
  streamingEl.classList.remove('pending')
  streamingEl.textContent += chunk
  chatLog.scrollTop = chatLog.scrollHeight
})

api.onChatDone((full) => {
  if (streamingEl) {
    streamingEl.textContent = full
    streamingEl.classList.remove('pending')
    streamingEl = null
  }
  setStreaming(false)
  chatLog.scrollTop = chatLog.scrollHeight
  void refreshTelemetry()
})

api.onChatError((message) => {
  streamingEl?.remove()
  streamingEl = null
  addLine('error', message)
  setStreaming(false)
  api.log('error', `对话错误：${message}`)
})

api.onChatEmotion((emotion) => {
  if (emotion.length === 0) return
  if (setExpression(emotion)) api.log('info', `表情切换：${emotion}`)
})

api.onFrameChanged((on) => {
  document.body.classList.toggle('no-frame', !on)
  api.log('info', `背景框：${on ? '显示' : '隐藏'}`)
})

// ---------------- 语音 ----------------

api.onSpeechStart((info) => {
  api.log('info', `开始朗读：${info.total} 句（${info.provider}）`)
})

api.onSpeechAudio((chunk) => {
  enqueueSpeech(chunk.mime, chunk.data)
})

api.onSpeechError((message) => {
  if (chatOpen) addLine('error', `语音：${message}`)
  api.log('error', `语音错误：${message}`)
})

// ---------------- 调试面板 ----------------

function renderHud(): void {
  hud.hidden = !debug
  if (!debug) return
  hud.textContent = [
    `穿透  : ${ignoring ? 'ON  (鼠标交还给桌面)' : 'OFF (窗口接管事件)'}`,
    `模型  : ${isMounted() ? '已加载' : '占位卡片'}`,
    `对话  : ${chatOpen ? '已展开' : '收起'}${streaming ? ' · 生成中' : ''}`,
    `语音  : ${isSpeaking() ? '播放中' : '—'}`,
    `FPS   : ${fps.toFixed(0)}`,
    `视口  : ${window.innerWidth} × ${window.innerHeight}`,
    `光标  : ${hitAt(lastX, lastY) ? '角色上' : '空白处'}`,
    '',
    'D 关闭面板 · 单击角色说话'
  ].join('\n')
}

function tick(): void {
  frames += 1
  const now = performance.now()
  if (now - lastFpsAt >= 500) {
    fps = (frames * 1000) / (now - lastFpsAt)
    frames = 0
    lastFpsAt = now
    if (debug) renderHud()
  }
  requestAnimationFrame(tick)
}

// ---------------- 模型加载 / 切换 ----------------

function showCard(name: string, sub: string): void {
  card.hidden = false
  cardName.textContent = name
  cardSub.textContent = sub
  canvas.style.display = 'none'
}

/** 切换模型时换一块干净的 canvas，避免复用已销毁的 WebGL 上下文 */
function replaceCanvas(): HTMLCanvasElement {
  const next = document.createElement('canvas')
  next.id = 'stage-canvas'
  canvas.replaceWith(next)
  canvas = next
  return next
}

async function loadModel(info: AssetsInfo, wantedId: string | null): Promise<void> {
  const model =
    info.models.find((m) => m.id === wantedId && m.available) ??
    info.models.find((m) => m.id === info.selectedId && m.available) ??
    info.models.find((m) => m.available)

  if (!model) {
    showCard('未找到可用模型', '请按 assets/README.md 放置模型')
    api.log('warn', `清单里没有可用模型（资源根：${info.root}）`)
    return
  }

  showCard(model.name, '加载中…')
  destroyLive2D()
  const el = replaceCanvas()

  try {
    const size = await mountLive2D(el, info, model)
    el.style.display = 'block'
    card.hidden = true
    api.fitWindow(size)
    relayout()
    api.log('info', `模型已加载：${model.name} ${size.width}×${size.height}`)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    showCard('模型加载失败', msg)
    api.log('error', `模型加载失败（${model.name}）：${msg}`)
  }
}

// ---------------- 启动 ----------------

async function boot(): Promise<void> {
  api.setIgnoreMouse(true)

  const cfg = await api.getConfig().catch(() => null)
  perfOn = cfg?.debug?.perf === true
  if (cfg?.ui?.frame === false) document.body.classList.add('no-frame')
  if (cfg?.chat?.height) {
    chatHeight = Math.min(CHAT_MAX, Math.max(CHAT_MIN, cfg.chat.height))
    chat.style.height = `${chatHeight}px`
  }

  const info: AssetsInfo | null = await api.getAssets().catch((e: unknown) => {
    showCard('资源检查失败', String(e))
    api.log('error', `读取资源清单失败：${String(e)}`)
    return null
  })
  if (!info) return

  api.log(
    'info',
    `资源：${info.models.length} 个模型，可用 ${info.models.filter((m) => m.available).length} 个，当前 ${info.selectedId}`
  )

  await loadModel(info, info.selectedId)

  requestAnimationFrame(tickWave)
  void refreshTelemetry()

  const history = await api.chatHistory().catch(() => [])
  if (history.length > 0) {
    for (const turn of history.slice(-6)) {
      addLine(turn.role === 'user' ? 'user' : 'assistant', turn.content)
    }
    api.log('info', `回填了 ${Math.min(history.length, 6)} 条历史消息`)
  }
}

api.onModelChanged((id) => {
  api.log('info', `收到模型切换通知：${id ?? '(默认)'}`)
  void api.getAssets().then((info) => loadModel(info, id))
})

window.addEventListener('resize', () => {
  relayout()
  renderHud()
})

requestAnimationFrame(tick)
void boot()
