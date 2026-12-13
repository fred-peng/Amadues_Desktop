/**
 * 性能计时。
 *
 * 默认关闭：平时日志里不该出现这些数字，只有测试性能时（托盘开关或
 * AMADEUS_PERF=1）才输出，用来判断换模型/换音色后是否退步。
 */

import { log } from './logger'

let enabled = false

export function configurePerf(on: boolean): void {
  enabled = on
  log('info', `性能计时已${on ? '开启' : '关闭'}`)
}

export function perfEnabled(): boolean {
  return enabled
}

export function perfLog(name: string, data: Record<string, number>): void {
  if (!enabled) return
  const parts = Object.entries(data)
    .map(([k, v]) => `${k}=${Math.round(v)}ms`)
    .join(' ')
  log('info', `[perf] ${name} ${parts}`)
}
