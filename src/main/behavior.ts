import { app, globalShortcut } from 'electron'
import { loadConfig } from './config'
import { log } from './logger'

/**
 * 系统集成：开机自启与全局快捷键。
 *
 * 两个都是可开关项：
 * - 开机自启默认关闭，只有用户在设置里显式勾选才写入系统
 * - 快捷键留空即不注册
 */

export function applyAutoLaunch(enabled: boolean): boolean {
  try {
    if (!app.isPackaged) {
      // 开发模式下写入的是 electron.exe + 项目路径，意义不大但可用于验证
      log('warn', '开发模式设置开机自启，注册的是 electron.exe，仅用于验证')
    }
    app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true })
    const effective = app.getLoginItemSettings().openAtLogin
    log('info', '开机自启', { requested: enabled, effective })
    return effective
  } catch (e) {
    log('error', '设置开机自启失败', e instanceof Error ? e.message : e)
    return false
  }
}

export function autoLaunchEffective(): boolean {
  try {
    return app.getLoginItemSettings().openAtLogin
  } catch {
    return false
  }
}

let currentShortcut = ''

export function registerGlobalShortcut(accelerator: string): boolean {
  if (currentShortcut.length > 0) {
    try {
      globalShortcut.unregister(currentShortcut)
    } catch {
      /* ignore */
    }
    currentShortcut = ''
  }

  const accel = accelerator.trim()
  if (accel.length === 0) {
    log('info', '全局快捷键已禁用')
    return true
  }

  try {
    const ok = globalShortcut.register(accel, () => {
      void toggleFromShortcut()
    })
    if (!ok) {
      log('warn', '全局快捷键冲突，未能注册', { accel })
      return false
    }
    currentShortcut = accel
    log('info', '全局快捷键已注册', { accel })
    return true
  } catch (e) {
    log('error', '注册全局快捷键出错', { accel, error: e instanceof Error ? e.message : e })
    return false
  }
}

/** 延迟引入，避免 index ↔ behavior ↔ window 的循环依赖 */
async function toggleFromShortcut(): Promise<void> {
  const { toggleVisible } = await import('./window')
  toggleVisible()
}

export async function applyBehaviorFromConfig(): Promise<void> {
  const config = await loadConfig()
  registerGlobalShortcut(config.behavior.globalShortcut)
}
