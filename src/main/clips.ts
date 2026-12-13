import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assetsRoot } from './protocol'
import { log } from './logger'

/**
 * 招牌台词（原声片段）。
 *
 * 零样本克隆读生造词/固定台词始终差一口气，最像的办法就是直接放原声。
 * 这里不做模糊匹配——只有「整句完全一致（忽略标点空格）」才用原声，
 * 否则会把她随口说的话替换成一句不相干的台词。
 */

export interface Clip {
  id: string
  file: string
  text: string
  /** 同一句的其它写法（例如假名版），只要整句相等也算命中 */
  aliases?: string[]
  duration: number | null
}

let cache: Clip[] | null = null

function clipsDir(): string {
  return join(assetsRoot(), 'clips')
}

export function loadClips(): Clip[] {
  if (cache) return cache
  try {
    const raw = readFileSync(join(clipsDir(), 'manifest.json'), 'utf8')
    const parsed = JSON.parse(raw) as { clips?: Clip[] }
    cache = (parsed.clips ?? []).filter(
      (c) => typeof c.file === 'string' && existsSync(join(clipsDir(), c.file))
    )
    log('info', '招牌台词库已加载', { total: cache.length })
  } catch (e) {
    cache = []
    log('warn', '没有可用的招牌台词库', e instanceof Error ? e.message : e)
  }
  return cache
}

/** 去掉标点、空白与装饰符号后再比较 */
function normalize(s: string): string {
  return s.replace(/[\s。、，．！？!?…‥「」『』・\-—―~〜♪★☆]/g, '')
}

export function matchClip(sentence: string): Clip | null {
  const target = normalize(sentence)
  if (target.length === 0) return null
  for (const clip of loadClips()) {
    for (const candidate of [clip.text, ...(clip.aliases ?? [])]) {
      const text = normalize(candidate)
      if (text.length > 0 && text === target) return clip
    }
  }
  return null
}

export function readClip(clip: Clip): Buffer | null {
  try {
    return readFileSync(join(clipsDir(), clip.file))
  } catch (e) {
    log('warn', '读取台词片段失败', { id: clip.id, error: e instanceof Error ? e.message : e })
    return null
  }
}

export function randomClip(): Clip | null {
  const list = loadClips()
  if (list.length === 0) return null
  return list[Math.floor(Math.random() * list.length)]
}
