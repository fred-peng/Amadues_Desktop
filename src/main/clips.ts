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

/** 匹配时要忽略的字符（标点、空白、装饰符） */
const IGNORABLE = '\\s。、，．！？!?…‥「」『』・\\-—―~〜♪★☆'

function escapeRegex(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 把一句台词变成"允许字符间夹任意标点"的正则，用来在原句里定位它 */
function phrasePattern(phrase: string): RegExp {
  const chars = [...phrase].filter((ch) => !new RegExp(`[${IGNORABLE}]`).test(ch))
  const body = chars.map(escapeRegex).join(`[${IGNORABLE}]*`)
  // 尾部的标点一并吃掉，避免在原声后面剩一个孤零零的「！」
  return new RegExp(`${body}[${IGNORABLE}]*`, 'g')
}

/** 去掉标点空白后还有实际内容吗 */
function meaningful(text: string): boolean {
  return text.replace(new RegExp(`[${IGNORABLE}]`, 'g'), '').length > 0
}

export type ClipPiece = { kind: 'text'; value: string } | { kind: 'clip'; clip: Clip }

/**
 * 把一段日语拆成「普通文本」与「台词片段」。
 *
 * 必须在切句之前做：否则「助手じゃない！ 牧瀬紅莉栖！」会被「！」拆成两句，
 * 整句就再也匹配不到原声了。
 */
export function tokenizeWithClips(text: string): ClipPiece[] {
  const clips = loadClips()
  if (clips.length === 0) return [{ kind: 'text', value: text }]

  const hits: Array<{ start: number; end: number; clip: Clip }> = []
  for (const clip of clips) {
    for (const candidate of [clip.text, ...(clip.aliases ?? [])]) {
      if (candidate.trim().length === 0) continue
      const re = phrasePattern(candidate)
      let m: RegExpExecArray | null = re.exec(text)
      while (m !== null) {
        if (m[0].length > 0) {
          hits.push({ start: m.index, end: m.index + m[0].length, clip })
        }
        if (m.index === re.lastIndex) re.lastIndex += 1
        m = re.exec(text)
      }
    }
  }

  if (hits.length === 0) return [{ kind: 'text', value: text }]

  // 起点靠前优先，同起点取更长的，重叠的丢弃
  hits.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start))
  const picked: typeof hits = []
  let cursor = 0
  for (const hit of hits) {
    if (hit.start < cursor) continue
    picked.push(hit)
    cursor = hit.end
  }

  const pieces: ClipPiece[] = []
  let pos = 0
  for (const hit of picked) {
    if (hit.start > pos) {
      const chunk = text.slice(pos, hit.start)
      if (meaningful(chunk)) pieces.push({ kind: 'text', value: chunk })
    }
    pieces.push({ kind: 'clip', clip: hit.clip })
    pos = hit.end
  }
  if (pos < text.length) {
    const tail = text.slice(pos)
    if (meaningful(tail)) pieces.push({ kind: 'text', value: tail })
  }
  return pieces
}
