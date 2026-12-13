import type { BrowserWindow } from 'electron'
import { llmSettings, loadConfig } from './config'
import { streamChat } from './llm'
import { PERSONA_BASE } from './persona'
import { appendTurn, buildMessages, consolidate, recentMessages } from './memory'
import { speak, stopSpeaking } from './speech'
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
  let full = ''

  try {
    full = await streamChat({
      baseUrl: llm.baseUrl,
      apiKey: llm.apiKey,
      model: llm.model,
      temperature: llm.temperature,
      maxTokens: llm.maxTokens,
      messages,
      signal: controller.signal,
      onDelta: (chunk) => send('chat:delta', chunk)
    })

    const answer = full.trim()
    if (answer.length === 0) {
      send('chat:error', '模型没有返回内容')
      return
    }

    await appendTurn('assistant', answer)
    send('chat:done', answer)
    log('info', '对话完成', { chars: answer.length })

    // 说完再朗读；TTS 失败只影响声音，不影响文字
    void speak(win, answer, config)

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
