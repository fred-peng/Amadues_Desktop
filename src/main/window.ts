import { app, BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { loadConfig, saveConfig } from './config'
import { log } from './logger'

let win: BrowserWindow | null = null
let ignoring = true
let quitting = false
let drag: { cx: number; cy: number; wx: number; wy: number } | null = null
/** 聊天面板展开时窗口额外增加的高度；0 表示收起 */
let chatExtra = 0
/** 面板展开时占的高度（可手动调整） */
let chatHeight = 132
/** 当前窗口应有的尺寸：所有 setBounds 都由它推导，绝不基于"当前高度"累加 */
let expected: { width: number; height: number } | null = null
/** 模型自身的尺寸，由渲染进程在加载完成后上报 */
let modelSize: { width: number; height: number } | null = null

export const CHAT_HEIGHT_MIN = 96
export const CHAT_HEIGHT_MAX = 440

/** 背景框给窗口留的边：左右各一份，顶部留给状态栏 + 遥测条 */
const FRAME_PAD_X = 12
const FRAME_PAD_TOP = 44
let frameOn = true

/** 开关背景框：关掉时窗口不再预留边距 */
export function setFrame(on: boolean): void {
  if (frameOn === on) return
  frameOn = on
  applyBounds()
  log('info', `背景框已${on ? '显示' : '隐藏'}`)
}

function clampChat(h: number): number {
  return Math.round(Math.min(CHAT_HEIGHT_MAX, Math.max(CHAT_HEIGHT_MIN, h)))
}

/** 启动时把上次保存的面板高度读进来 */
export function initChatHeight(height: number): void {
  chatHeight = clampChat(Number.isFinite(height) ? height : 132)
}

/** 关闭窗口时是否收进托盘（跟随配置，需要同步判断所以缓存一份） */
let closeToTray = true

export function setCloseToTray(value: boolean): void {
  closeToTray = value
}

export function getWin(): BrowserWindow | null {
  return win
}

/** 真正退出前置位，避免 close 被拦成 hide */
export function setQuitting(v: boolean): void {
  quitting = v
}

/** 窗口至少要有一个角落在某块屏幕的工作区内，否则算"跑到屏幕外了" */
function isVisibleAt(x: number, y: number, w: number, h: number): boolean {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea
    const overlapX = Math.min(x + w, a.x + a.width) - Math.max(x, a.x)
    const overlapY = Math.min(y + h, a.y + a.height) - Math.max(y, a.y)
    return overlapX >= 60 && overlapY >= 60
  })
}

function defaultPosition(w: number, h: number): { x: number; y: number } {
  const a = screen.getPrimaryDisplay().workArea
  return {
    x: Math.round(a.x + (a.width - w) / 2),
    y: Math.round(a.y + a.height - h - 24)
  }
}

export async function createMainWindow(): Promise<BrowserWindow> {
  const cfg = await loadConfig()
  const { width, height } = cfg.window

  let x = cfg.window.x
  let y = cfg.window.y
  if (x === null || y === null || !isVisibleAt(x, y, width, height)) {
    const p = defaultPosition(width, height)
    x = p.x
    y = p.y
    log('warn', '窗口位置无效（屏幕变化？），已回落到默认位置', { x, y })
  }

  win = new BrowserWindow({
    width,
    height,
    x,
    y,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: cfg.alwaysOnTop,
    focusable: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })

  // 'screen-saver' 层级高于普通置顶，但仍低于全屏独占应用
  win.setAlwaysOnTop(cfg.alwaysOnTop, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false })

  // 默认让鼠标穿透，桌面图标才能点；进入角色区域时由渲染进程通知关闭穿透
  win.setIgnoreMouseEvents(true, { forward: true })
  ignoring = true

  win.once('ready-to-show', () => {
    if (!win) return
    win.show()
    log('info', '窗口已显示', { x, y, width, height })
  })

  // 保险：透明窗口在某些显卡/驱动组合下不触发 ready-to-show，
  // 那样就成了"进程活着但看不见"，必须兜底并留下记录。
  setTimeout(() => {
    if (!win || win.isDestroyed()) return
    if (!win.isVisible()) {
      win.show()
      log('warn', 'ready-to-show 未触发，已强制显示窗口')
    }
  }, 2500)

  // Alt+F4 / 系统关闭：按配置决定收进托盘还是退出
  win.on('close', (e) => {
    if (quitting) return
    if (closeToTray) {
      e.preventDefault()
      win?.hide()
      log('info', '窗口已收进托盘')
      return
    }
    quitting = true
    log('info', '关闭窗口即退出（closeToTray=false）')
    app.quit()
  })

  win.on('closed', () => {
    win = null
  })

  // 窗口尺寸只允许由我们自己决定。拖动、系统吸附、DPI 切换都可能改尺寸，
  // 这里发现不符就立刻还原——否则会像之前那样越拖越高。
  win.on('resize', () => {
    if (!win || !expected) return
    const b = win.getBounds()
    if (b.width === expected.width && b.height === expected.height) return
    log('warn', '窗口被外部改变尺寸，已还原', {
      actual: `${b.width}x${b.height}`,
      expected: `${expected.width}x${expected.height}`
    })
    win.setBounds({
      x: b.x,
      y: b.y + b.height - expected.height,
      width: expected.width,
      height: expected.height
    })
  })

  win.webContents.on('render-process-gone', (_e, details) => {
    log('error', '渲染进程崩溃', details)
  })

  win.webContents.on('did-fail-load', (_e, code, desc) => {
    log('error', '页面加载失败', { code, desc })
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    await win.loadURL(devUrl)
  } else {
    await win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  screen.on('display-removed', () => {
    const w = win
    if (!w) return
    const [px, py] = w.getPosition()
    const [pw, ph] = w.getSize()
    if (!isVisibleAt(px, py, pw, ph)) {
      const p = defaultPosition(pw, ph)
      w.setPosition(p.x, p.y)
      log('warn', '显示器移除，窗口已移回主屏', p)
    }
  })

  return win
}

// ---------------- 点击穿透 ----------------

export function setIgnoreMouse(ignore: boolean): void {
  if (!win || ignoring === ignore) return
  ignoring = ignore
  // forward: true 是关键——穿透状态下仍把 mousemove 转发给页面，否则进得来出不去
  win.setIgnoreMouseEvents(ignore, { forward: true })
}

export function isIgnoringMouse(): boolean {
  return ignoring
}

// ---------------- 拖拽 ----------------

export function dragStart(x: number, y: number): void {
  if (!win) return
  const [wx, wy] = win.getPosition()
  drag = { cx: x, cy: y, wx, wy }
}

export function dragMove(x: number, y: number): void {
  if (!win || !drag) return
  win.setPosition(Math.round(drag.wx + x - drag.cx), Math.round(drag.wy + y - drag.cy))
}

export async function dragEnd(): Promise<void> {
  drag = null
  if (!win) return
  const [x, y] = win.getPosition()
  const cfg = await loadConfig()
  await saveConfig({ window: { ...cfg.window, x, y } })
  log('info', '窗口位置已保存', { x, y })
}

// ---------------- 其它操作 ----------------

export async function setAlwaysOnTop(v: boolean): Promise<void> {
  if (!win) return
  win.setAlwaysOnTop(v, 'screen-saver')
  await saveConfig({ alwaysOnTop: v })
  log('info', '置顶已切换', { alwaysOnTop: v })
}

export async function resetPosition(): Promise<void> {
  if (!win) return
  const [w, h] = win.getSize()
  const p = defaultPosition(w, h)
  win.setPosition(p.x, p.y)
  const cfg = await loadConfig()
  await saveConfig({ window: { ...cfg.window, x: p.x, y: p.y } })
  log('info', '窗口位置已重置', p)
}

export function toggleVisible(): void {
  if (!win) return
  if (win.isVisible()) win.hide()
  else win.show()
}

/** 通知渲染进程切换模型（主进程已经写好配置） */
export function notifyModelChanged(id: string | null): void {
  if (!win || win.isDestroyed()) return
  win.webContents.send('model:changed', id)
}

/** 按「模型尺寸 + 面板高度」重算窗口，并以底边为锚点，避免角色跳位 */
export function fitWindow(size: { width: number; height: number }): void {
  modelSize = {
    width: Math.max(120, Math.round(size.width)),
    height: Math.max(120, Math.round(size.height))
  }
  applyBounds()
  if (expected) {
    log('info', '窗口已按模型尺寸调整', { width: expected.width, height: expected.height })
  }
}

function applyBounds(): void {
  if (!win || !modelSize) return

  const padX = frameOn ? FRAME_PAD_X : 0
  const padTop = frameOn ? FRAME_PAD_TOP : 0
  const width = modelSize.width + padX * 2
  const height = modelSize.height + padTop + chatExtra
  expected = { width, height }

  const b = win.getBounds()
  const area = screen.getDisplayMatching(b).workArea
  const cx = b.x + b.width / 2
  const bottom = Math.min(b.y + b.height, area.y + area.height)

  let x = Math.round(cx - width / 2)
  let y = Math.round(bottom - height)
  // 至少留 100px 在屏幕内，避免整块跑到屏幕外拿不回来
  x = Math.min(Math.max(x, area.x - width + 100), area.x + area.width - 100)
  y = Math.min(Math.max(y, area.y), area.y + area.height - 100)

  win.setBounds({ x, y, width, height })
}

/** 展开/收起聊天面板：向上加高，底边保持不动 */
export function setChatMode(on: boolean): void {
  const target = on ? chatHeight : 0
  if (target === chatExtra) return
  chatExtra = target
  applyBounds()
  log('info', '聊天面板', { open: on, panelHeight: chatHeight, windowHeight: expected?.height })
}

/** 手动调整面板高度（渲染进程拖动分隔条时调用） */
export function setChatHeight(height: number): number {
  const next = clampChat(height)
  if (next === chatHeight) return chatHeight
  chatHeight = next
  if (chatExtra > 0) {
    chatExtra = next
    applyBounds()
  }
  return chatHeight
}

export function getChatHeight(): number {
  return chatHeight
}

export function showAndFocus(): void {
  if (!win) return
  win.show()
  win.focus()
}
