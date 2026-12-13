/**
 * 双轨输出的解析。
 *
 * 约定模型输出：
 *   <zh>中文回答</zh><speech>日语口语</speech>
 *
 * 流式时只能先把 <zh> 的内容吐给界面；<speech> 收完整再交给 TTS。
 * 模型偶尔不按格式来，所以这里所有解析都必须能优雅退化。
 */

export interface Reply {
  display: string
  speech: string
  /** 表情名，来自模型自带的 10 个表情；空字符串表示没给 */
  emotion: string
}

/** 与 kurisu-new 模型的表情名一一对应 */
export const EMOTIONS = [
  'anger',
  'joy',
  'neutral',
  'sadness',
  'shy',
  'shy2',
  'smile1',
  'smile2',
  'surprise',
  'unhappy'
] as const

const ZH_OPEN = '<zh>'
const ZH_CLOSE = '</zh>'
const SP_OPEN = '<speech>'

/** 大小写不敏感地找子串（标签可能被模型写成大写） */
function indexOfCI(hay: string, needle: string, from = 0): number {
  const i = hay.toLowerCase().indexOf(needle.toLowerCase(), from)
  return i
}

function sliceTag(raw: string, open: string, close: string): string {
  const start = indexOfCI(raw, open)
  if (start < 0) return ''
  const from = start + open.length
  const end = indexOfCI(raw, close, from)
  return end < 0 ? raw.slice(from) : raw.slice(from, end)
}

/**
 * 流式阶段：当前已经可以展示的中文部分。
 * 一旦发现模型压根没按格式输出（没有标签），就整段直出，避免界面长时间空白。
 */
export function streamDisplay(raw: string): string {
  const start = indexOfCI(raw, ZH_OPEN)
  if (start < 0) {
    // 第一个非空白字符就不是 '<'：说明模型压根没打算用标签，直接当纯文本直出
    const head = raw.trimStart()
    if (head.length > 0 && !head.startsWith('<')) return raw
    return ''
  }

  const from = start + ZH_OPEN.length
  const closed = indexOfCI(raw, ZH_CLOSE, from)
  if (closed >= 0) return raw.slice(from, closed)

  const speechAt = indexOfCI(raw, SP_OPEN, from)
  if (speechAt >= 0) return raw.slice(from, speechAt)

  return raw.slice(from)
}

/** 收尾解析：拿最终的中文、日语与表情 */
export function parseReply(raw: string): Reply {
  const display = sliceTag(raw, ZH_OPEN, ZH_CLOSE).trim()
  const speech = sliceTag(raw, SP_OPEN, '</speech>').trim()

  const rawEmotion = sliceTag(raw, '<emotion>', '</emotion>').trim().toLowerCase()
  const emotion = (EMOTIONS as readonly string[]).includes(rawEmotion) ? rawEmotion : ''

  if (display.length === 0) {
    // 没有按格式输出：整段当显示文本，语音留空（调用方会回退）
    const plain = raw
      .replace(/<\/?[a-zA-Z]+>/g, '')
      .trim()
    return { display: plain, speech: '', emotion }
  }

  return { display, speech, emotion }
}

/**
 * 朗读文本规范化。
 *
 * 生造词/片假名连读是 TTS 最容易翻车的地方，这里做最小替换，
 * 不追求通用规则——改错一句的代价比不改更大。
 */
const SPEECH_FIXES: Array<[RegExp, string]> = [
  // 「エル・プサイ・コングルゥ」：去掉中点，模型才不会读成三段
  [/エル[\s・･]*プサイ[\s・･]*コングルゥ[ー]*/g, 'エルプサイコングルゥ'],
  // 其它常见的中点连写人名，保持可读性但去掉停顿
  [/シュタインズ[・･]ゲート/g, 'シュタインズゲート'],

  // 汉字人名会被合成器按音读念错（紅莉栖 → こうりせい）。长词优先替换。
  [/牧瀬\s*紅莉栖/g, 'まきせクリス'],
  [/牧瀬/g, 'まきせ'],
  [/紅莉栖/g, 'クリス'],
  [/岡部\s*倫太郎/g, 'おかべりんたろう'],
  [/岡部/g, 'おかべ'],
  [/椎名\s*まゆり/g, 'しいなまゆり'],
  [/椎名/g, 'しいな'],
  [/橋田\s*至/g, 'はしだいたる'],
  [/橋田/g, 'はしだ'],
  [/鳳凰院\s*凶真/g, 'ほうおういんきょうま'],
  [/凶真/g, 'きょうま'],
  [/阿万音\s*鈴羽/g, 'あまねすずは'],
  [/鈴羽/g, 'すずは'],
  [/漆原\s*るか/g, 'うるしばらるか'],
  [/漆原/g, 'うるしばら'],
  [/比屋定\s*真帆/g, 'ひやじょうまほ'],
  [/真帆/g, 'まほ'],
  [/秋葉原/g, 'あきはばら'],

  // 拉丁字母会被念成英文
  [/Amadeus/gi, 'アマデウス']
]

export function normalizeSpeech(text: string): string {
  let out = text
  for (const [pattern, replacement] of SPEECH_FIXES) {
    out = out.replace(pattern, replacement)
  }
  // 去掉 markdown 残留和多余空白
  out = out.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim()
  return out
}

/**
 * 切句。
 *
 * 故意不把「…」当句末：它多半是句中停顿，
 * 按它切会把「エルプサイコングルゥ……」拆成两段读。
 * 过短或被逗号/省略号截断的片段会并回上一句。
 */
export function splitSentences(text: string, maxLen = 48, minLen = 6): string[] {
  const normalized = text.replace(/\r/g, '').trim()
  if (normalized.length === 0) return []

  const rough = normalized
    .split(/(?<=[。！？!?；;\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

  const merged: string[] = []
  for (const part of rough) {
    const prev = merged[merged.length - 1]
    const tooShort = part.length < minLen
    const prevDangling = prev !== undefined && /[、，,…]$/.test(prev)
    if (prev !== undefined && (tooShort || prevDangling)) {
      merged[merged.length - 1] = prev + part
    } else {
      merged.push(part)
    }
  }

  const out: string[] = []
  for (const part of merged) {
    if (part.length <= maxLen) {
      out.push(part)
      continue
    }
    let rest = part
    while (rest.length > maxLen) {
      let cut = -1
      for (const sep of ['，', ',', '、', ' ']) {
        const idx = rest.lastIndexOf(sep, maxLen)
        if (idx > cut) cut = idx
      }
      if (cut <= 0) cut = maxLen
      out.push(rest.slice(0, cut + 1).trim())
      rest = rest.slice(cut + 1).trim()
    }
    if (rest.length > 0) out.push(rest)
  }
  return out
}
