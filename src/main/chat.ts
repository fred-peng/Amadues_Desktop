import type { BrowserWindow } from 'electron'
import { llmSettings, loadConfig } from './config'
import { streamChat } from './llm'
import { PERSONA_BASE } from './persona'
import { appendTurn, buildMessages, consolidate, recentMessages } from './memory'
import { speak, stopSpeaking } from './speech'
import { parseReply, streamDisplay } from './format'
import { perfLog } from './perf'
import { log } from './logger'
import type { ChatMessage } from '../shared/api'

let active: AbortController | null = null

export function cancelChat(): void {
  stopSpeaking()
  if (!active) return
  active.abort()
  active = null
}

export function chatHistory(): ChatMessage[] {
  return recentMessages()
}

export async function sendUserMessage(win: BrowserWindow, raw: string): Promise<void> {
  const text = raw.trim()
  if (text.length === 0) return

  if (active) {
    log('warn', '上一轮还没结束，忽略本次发送')
    return
  }

  const config = await loadConfig()
  const llm = llmSettings(config)

  const send = (channel: string, payload: unknown): void => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }

  if (llm.apiKey.length === 0) {
    send(
      'chat:error',
      '还没有配置 API Key：把 AMADEUS_LLM_API_KEY 写进仓库根目录的 .env，或填到 .data/config.json 的 llm.apiKey'
    )
    return
  }

  await appendTurn('user', text)
  const messages = buildMessages(PERSONA_BASE)

  const controller = new AbortController()
  active = controller

  let rawReply = ''
  let sentChars = 0
  const t0 = performance.now()
  let firstTokenMs = 0

  try {
    await streamChat({
      baseUrl: llm.baseUrl,
      apiKey: llm.apiKey,
      model: llm.model,
      temperature: llm.temperature,
      maxTokens: llm.maxTokens,
      messages,
      signal: controller.signal,
      onDelta: (chunk) => {
        if (firstTokenMs === 0) firstTokenMs = performance.now() - t0
        rawReply += chunk
        // 只把 <zh> 的部分吐给界面，且只发新增的那一截
        const display = streamDisplay(rawReply)
        if (display.length > sentChars) {
          send('chat:delta', display.slice(sentChars))
          sentChars = display.length
        }
      }
    })

    const { display, speech, emotion } = parseReply(rawReply)
    const shown = display.trim()
    if (shown.length === 0) {
      send('chat:error', '模型没有返回内容')
      return
    }

    if (emotion.length > 0) send('chat:emotion', emotion)

    await appendTurn('assistant', shown)
    send('chat:done', shown)
    // 把实际要朗读的日语也记下来：出现读错音时可以据此定位是哪句
    log('info', '对话完成', {
      chars: shown.length,
      speechChars: speech.length,
      speech: speech.slice(0, 120),
      emotion
    })
    perfLog('对话', { firstToken: firstTokenMs, total: performance.now() - t0 })

    // 朗读文本保持原样传下去：招牌台词的匹配必须在规范化之前，
    // 否则「助手じゃない！ 牧瀬紅莉栖！」会被改写成假名而匹配不到原声。
    if (speech.length === 0) {
      log('warn', '模型没有按双轨格式输出，本轮不朗读')
    } else {
      void speak(win, speech, config, t0)
    }

    // 后台整理记忆，不阻塞这一轮
    void consolidate(llm)
  } catch (e) {
    const aborted = controller.signal.aborted
    if (aborted) {
      send('chat:error', '已取消')
      log('info', '对话已取消')
    } else {
      const msg = e instanceof Error ? e.message : String(e)
      send('chat:error', msg)
      log('error', '对话失败', msg)
    }
  } finally {
    if (active === controller) active = null
  }
}
