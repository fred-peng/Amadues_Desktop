import type { AssetsInfo } from '../../shared/api'
import { destroyLive2D, hitTest as hitModel, isMounted, layout, mountLive2D } from './live2d'

const api = window.amadeus

const stage = document.getElementById('stage') as HTMLDivElement
const card = document.getElementById('character') as HTMLDivElement
const cardName = document.getElementById('card-name') as HTMLDivElement
const cardSub = document.getElementById('card-sub') as HTMLDivElement
const hud = document.getElementById('hud') as HTMLDivElement
const bubble = document.getElementById('bubble') as HTMLDivElement

let canvas = document.getElementById('stage-canvas') as HTMLCanvasElement

let ignoring = true
let dragging = false
let debug = false
let bubbleTimer: number | undefined
let lastX = 0
let lastY = 0

let frames = 0
let lastFpsAt = performance.now()
let fps = 0

// ---------------- 命中测试 ----------------

function domHit(x: number, y: number): boolean {
  const el = document.elementFromPoint(x, y)
  return el !== null && el.closest('#character') !== null
}

function hitAt(x: number, y: number): boolean {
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

// ---------------- 拖拽 ----------------

stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  if (!hitAt(e.clientX, e.clientY)) return

  dragging = true
  card.classList.add('dragging')
  stage.setPointerCapture(e.pointerId)
  api.dragStart(e.screenX, e.screenY)
  e.preventDefault()
})

stage.addEventListener('pointermove', (e) => {
  if (!dragging) return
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
}

stage.addEventListener('pointerup', endDrag)
stage.addEventListener('pointercancel', endDrag)

// ---------------- 说话（占位） ----------------

const LINES = [
  '哼，这种事不用你说我也知道。',
  '别用那种眼神看着我，我又不是实验品。',
  'El Psy Kongroo——记下来了吗？',
  '你刚才是不是走神了？',
  '这个世界的分歧率，还不到 1%。'
]

stage.addEventListener('dblclick', (e) => {
  if (!hitAt(e.clientX, e.clientY)) return
  const line = LINES[Math.floor(Math.random() * LINES.length)]
  bubble.textContent = line
  bubble.hidden = false
  api.log('info', `占位台词：${line}`)
  window.clearTimeout(bubbleTimer)
  bubbleTimer = window.setTimeout(() => {
    bubble.hidden = true
  }, 4200)
})

// ---------------- 调试面板 ----------------

window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'd') {
    debug = !debug
    renderHud()
  }
})

function renderHud(): void {
  hud.hidden = !debug
  if (!debug) return
  hud.textContent = [
    `穿透  : ${ignoring ? 'ON  (鼠标交还给桌面)' : 'OFF (窗口接管事件)'}`,
    `模型  : ${isMounted() ? '已加载' : '占位卡片'}`,
    `拖拽  : ${dragging ? '进行中' : '—'}`,
    `FPS   : ${fps.toFixed(0)}`,
    `视口  : ${window.innerWidth} × ${window.innerHeight}`,
    `光标  : ${hitAt(lastX, lastY) ? '角色上' : '空白处'}`,
    '',
    'D 关闭面板 · 双击角色说话'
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
    layout()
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
}

api.onModelChanged((id) => {
  api.log('info', `收到模型切换通知：${id ?? '(默认)'}`)
  void api.getAssets().then((info) => loadModel(info, id))
})

window.addEventListener('resize', () => {
  layout()
  renderHud()
})

requestAnimationFrame(tick)
void boot()
