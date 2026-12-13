/** 主进程与渲染进程共享的类型契约（唯一事实来源） */

export interface AppConfig {
  version: number
  window: {
    x: number | null
    y: number | null
    width: number
    height: number
  }
  alwaysOnTop: boolean
}

export type LogLevel = 'info' | 'warn' | 'error'

/** 渲染进程通过 preload 暴露的 API，形状必须与 preload 完全一致 */
export interface AmadeusApi {
  /** 通知主进程是否让鼠标穿透到桌面 */
  setIgnoreMouse: (ignore: boolean) => void
  /** 拖拽：传入鼠标的屏幕坐标 */
  dragStart: (x: number, y: number) => void
  dragMove: (x: number, y: number) => void
  dragEnd: () => void
  getConfig: () => Promise<AppConfig>
  setConfig: (patch: Partial<AppConfig>) => Promise<AppConfig>
  log: (level: LogLevel, message: string) => void
}
