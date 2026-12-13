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

/** 清单里的一个模型，available 表示文件是否真的存在 */
export interface AssetModel {
  id: string
  name: string
  dir: string
  entry: string
  scale: number
  available: boolean
}

export interface AssetsInfo {
  root: string
  models: AssetModel[]
  defaultId: string | null
  /** Cubism 4 运行时是否存在 */
  cubism4: boolean
  /** Cubism 2 运行时是否存在 */
  cubism2: boolean
}

/** 渲染进程通过 preload 暴露的 API，形状必须与 preload 完全一致 */
export interface AmadeusApi {
  /** 通知主进程是否让鼠标穿透到桌面 */
  setIgnoreMouse: (ignore: boolean) => void
  /** 拖拽：传入鼠标的屏幕坐标 */
  dragStart: (x: number, y: number) => void
  dragMove: (x: number, y: number) => void
  dragEnd: () => void
  /** 按模型实际尺寸调整窗口 */
  fitWindow: (size: { width: number; height: number }) => void
  getConfig: () => Promise<AppConfig>
  setConfig: (patch: Partial<AppConfig>) => Promise<AppConfig>
  /** 读取模型清单与运行时可用性 */
  getAssets: () => Promise<AssetsInfo>
  log: (level: LogLevel, message: string) => void
}
