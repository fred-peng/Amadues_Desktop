import type { AssetModel, AssetsInfo } from '../../shared/api'

/**
 * Live2D 加载与驱动。
 *
 * 设计要点：
 * - Cubism 运行时是专有文件，不能打进 bundle，运行时从 amadeus:// 协议加载
 * - Cubism 4（.model3.json）与 Cubism 2（.model.json）共用同一套加载路径
 * - 命中测试用 alpha 采样，而不是 DOM —— 画布会覆盖整窗，DOM 判定会永远命中
 */

type PixiApp = {
  stage: unknown
  renderer: { resize(w: number, h: number): void; gl?: WebGLRenderingContext }
  destroy(removeView?: boolean): void
}

type L2DModel = {
  x: number
  y: number
  width: number
  height: number
  anchor: { set(x: number, y: number): void }
  scale: { set(v: number): void }
  destroy(): void
}

let app: PixiApp | null = null
let model: L2DModel | null = null
let canvasEl: HTMLCanvasElement | null = null

const scriptCache = new Map<string, Promise<void>>()

function loadScript(src: string): Promise<void> {
  const cached = scriptCache.get(src)
  if (cached) return cached

  const promise = new Promise<void>((resolve, reject) => {
    const el = document.createElement('script')
    el.src = src
    el.onload = () => resolve()
    el.onerror = () => reject(new Error(`运行时加载失败：${src}`))
    document.head.appendChild(el)
  })
  scriptCache.set(src, promise)
  return promise
}

function isCubism4(entry: string): boolean {
  return entry.toLowerCase().endsWith('.model3.json')
}

export function isMounted(): boolean {
  return model !== null
}

/** 把模型钉在窗口底部居中 */
/**
 * 重新布局：模型以「底边中点」贴合窗口，bottomInset 用来把角色抬到聊天面板之上。
 */
export function layout(bottomInset = 0): void {
  if (!app || !model) return
  const w = window.innerWidth
  const h = window.innerHeight
  app.renderer.resize(w, h)
  model.x = w / 2
  model.y = h - bottomInset
}

export async function mountLive2D(
  canvas: HTMLCanvasElement,
  info: AssetsInfo,
  asset: AssetModel
): Promise<{ width: number; height: number }> {
  const cubism4 = isCubism4(asset.entry)

  if (cubism4 && !info.cubism4) {
    throw new Error('缺少 Cubism 4 运行时：assets/runtime/live2dcubismcore.min.js')
  }
  if (!cubism4 && !info.cubism2) {
    throw new Error('缺少 Cubism 2 运行时：assets/runtime/live2d.cubism2.min.js')
  }

  await loadScript(
    `amadeus://assets/runtime/${cubism4 ? 'live2dcubismcore.min.js' : 'live2d.cubism2.min.js'}`
  )

  // 运行时脚本必须在 window 上注册全局对象，缺了就是脚本没生效
  const g = window as unknown as Record<string, unknown>
  if (cubism4 && g['Live2DCubismCore'] === undefined) {
    throw new Error('Cubism Core 未注册：脚本已加载但 window.Live2DCubismCore 不存在')
  }
  if (!cubism4 && g['Live2D'] === undefined) {
    throw new Error('Cubism 2 运行时未注册：脚本已加载但 window.Live2D 不存在')
  }

  const PIXI = await import('pixi.js')
  // pixi-live2d-display 的某些构建会读取全局 PIXI
  ;(window as unknown as { PIXI: unknown }).PIXI = PIXI

  // 必须用专用入口：总入口会同时注册两套运行时，
  // 加载 .model3.json 时会误走 Cubism 2 分支并报“找不到 Cubism 2 运行时”。
  const pld = (cubism4
    ? await import('pixi-live2d-display/cubism4')
    : await import('pixi-live2d-display/cubism2')) as unknown as {
    Live2DModel: { from(src: string, opts?: Record<string, unknown>): Promise<L2DModel> }
  }

  canvasEl = canvas
  app = new PIXI.Application({
    view: canvas,
    width: window.innerWidth,
    height: window.innerHeight,
    transparent: true,
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    preserveDrawingBuffer: true,
    resolution: window.devicePixelRatio || 1
  }) as unknown as PixiApp

  const url = `amadeus://assets/live2d/${asset.dir}/${asset.entry}`
  model = await pld.Live2DModel.from(url, { autoInteract: false })

  model.anchor.set(0.5, 1)
  model.scale.set(asset.scale)
  ;(app.stage as { addChild(child: unknown): void }).addChild(model)

  // 模型原始尺寸可能非常大（上千像素），按屏幕高度收一下
  const maxHeight = Math.round((window.screen.availHeight || 1080) * 0.7)
  let currentScale = asset.scale
  if (model.height > maxHeight) {
    currentScale = currentScale * (maxHeight / model.height)
    model.scale.set(currentScale)
  }

  const width = Math.ceil(model.width)
  const height = Math.ceil(model.height)
  return { width, height }
}

/** 读取光标处像素的 alpha，决定是否接管鼠标 */
export function hitTest(clientX: number, clientY: number): boolean {  if (!app || !model || !canvasEl) return false

  const rect = canvasEl.getBoundingClientRect()
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return false
  }

  const gl = app.renderer.gl
  if (!gl) return true

  const px = Math.floor(((clientX - rect.left) / rect.width) * gl.drawingBufferWidth)
  const py = Math.floor((1 - (clientY - rect.top) / rect.height) * gl.drawingBufferHeight)

  const buf = new Uint8Array(4)
  try {
    gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf)
  } catch {
    return true
  }
  return buf[3] > 32
}

/** 切换表情（模型自带的 10 个之一）；返回是否成功 */
export function setExpression(name: string): boolean {
  if (!model || name.length === 0) return false
  const m = model as unknown as { expression?: (id?: string | number) => void }
  if (typeof m.expression !== 'function') return false
  try {
    m.expression(name)
    return true
  } catch {
    return false
  }
}

/** 口型：0~1。Cubism 4 用 ParamMouthOpenY，Cubism 2 用 PARAM_MOUTH_OPEN_Y */
export function setMouthOpen(value: number): void {
  if (!model) return
  const v = Math.max(0, Math.min(1, value))
  const core = (
    model as unknown as {
      internalModel?: { coreModel?: { setParameterValueById?: (id: string, val: number) => void } }
    }
  ).internalModel?.coreModel
  if (!core || typeof core.setParameterValueById !== 'function') return

  try {
    core.setParameterValueById('ParamMouthOpenY', v)
  } catch {
    /* Cubism 2 用另一套 id，忽略 */
  }
  try {
    core.setParameterValueById('PARAM_MOUTH_OPEN_Y', v)
  } catch {
    /* Cubism 4 没有这个 id，忽略 */
  }
}

export function destroyLive2D(): void {
  try {
    model?.destroy()
  } catch {
    /* ignore */
  }
  try {
    app?.destroy(false)
  } catch {
    /* ignore */
  }
  model = null
  app = null
}
