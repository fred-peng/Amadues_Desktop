const api = window.amadeus

// 让本文件成为模块：否则顶层变量会挂到全局，`frames` 会撞上 window.frames
export {}

const character = document.getElementById('character') as HTMLDivElement
const hud = document.getElementById('hud') as HTMLDivElement
const bubble = document.getElementById('bubble') as HTMLDivElement

let ignoring = true
let dragging = false
let debug = false
let bubbleTimer: number | undefined

let frames = 0
let lastFpsAt = performance.now()
let fps = 0

// ---------------- 点击穿透命中测试 ----------------

function hitCharacter(x: number, y: number): boolean {
  const el = document.elementFromPoint(x, y)
  return el !== null && el.closest('#character') !== null
}

function setIgnore(next: boolean): void {
  if (next === ignoring) return
  ignoring = next
  api.setIgnoreMouse(next)
  renderHud()
}

window.addEventListener('mousemove', (e) => {
  if (dragging) return
  setIgnore(!hitCharacter(e.clientX, e.clientY))
})

// 鼠标离开窗口：必须恢复穿透，否则整块透明区域会挡住桌面点击
window.addEventListener('mouseout', (e) => {
  if (dragging) return
  if (e.relatedTarget === null) setIgnore(true)
})

// ---------------- 拖拽 ----------------

character.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  dragging = true
  character.classList.add('dragging')
  character.setPointerCapture(e.pointerId)
  api.dragStart(e.screenX, e.screenY)
  e.preventDefault()
})

character.addEventListener('pointermove', (e) => {
  if (!dragging) return
  api.dragMove(e.screenX, e.screenY)
})

function endDrag(e: PointerEvent): void {
  if (!dragging) return
  dragging = false
  character.classList.remove('dragging')
  try {
    character.releasePointerCapture(e.pointerId)
  } catch {
    // 指针已释放，忽略
  }
  api.dragEnd()
}

character.addEventListener('pointerup', endDrag)
character.addEventListener('pointercancel', endDrag)

// ---------------- 占位对话 ----------------

const LINES = [
  '哼，这种事不用你说我也知道。',
  '别用那种眼神看着我，我又不是实验品。',
  'El Psy Kongroo——记下来了吗？',
  '你刚才是不是走神了？',
  '这个世界的分歧率，还不到 1%。'
]

character.addEventListener('dblclick', () => {
  const line = LINES[Math.floor(Math.random() * LINES.length)]
  bubble.textContent = line
  bubble.hidden = false
  api.log('info', `占位台词：${line}`)
  window.clearTimeout(bubbleTimer)
  bubbleTimer = window.setTimeout(() => {
    bubble.hidden = true
  }, 4200)
})

// ---------------- 调试 HUD ----------------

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
    `拖拽  : ${dragging ? '进行中' : '—'}`,
    `FPS   : ${fps.toFixed(0)}`,
    `视口  : ${window.innerWidth} × ${window.innerHeight}`,
    `光标  : ${hitCharacter(lastX, lastY) ? '角色上' : '空白处'}`,
    '',
    'D 关闭面板 · 双击角色说话'
  ].join('\n')
}

let lastX = 0
let lastY = 0
window.addEventListener('mousemove', (e) => {
  lastX = e.clientX
  lastY = e.clientY
})

// ---------------- 主循环 ----------------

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

// ---------------- 启动 ----------------

api.setIgnoreMouse(true)
api
  .getConfig()
  .then((c) => api.log('info', `配置已加载：置顶=${c.alwaysOnTop} 窗口=${c.window.width}×${c.window.height}`))
  .catch((e) => api.log('error', `读取配置失败：${String(e)}`))

api.log('info', '渲染进程就绪')
requestAnimationFrame(tick)
