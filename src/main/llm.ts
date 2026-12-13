import type { ChatMessage } from '../shared/api'

export interface StreamOptions {
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  maxTokens: number
  messages: ChatMessage[]
  signal: AbortSignal
  onDelta: (chunk: string) => void
}

export interface CompleteOptions {
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  maxTokens: number
  messages: ChatMessage[]
}

function endpoint(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '') + '/chat/completions'
}

function headers(apiKey: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${apiKey}`
  }
}

async function errorText(res: Response): Promise<string> {
  try {
    const text = await res.text()
    return text.length > 0 ? `：${text.slice(0, 300)}` : ''
  } catch {
    return ''
  }
}

/** 流式对话：逐块回调，返回完整文本 */
export async function streamChat(o: StreamOptions): Promise<string> {
  const res = await fetch(endpoint(o.baseUrl), {
    method: 'POST',
    headers: headers(o.apiKey),
    body: JSON.stringify({
      model: o.model,
      messages: o.messages,
      stream: true,
      temperature: o.temperature,
      max_tokens: o.maxTokens
    }),
    signal: o.signal
  })

  if (!res.ok) {
    throw new Error(`LLM 请求失败 HTTP ${res.status}${await errorText(res)}`)
  }
  if (!res.body) throw new Error('LLM 没有返回数据流')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let idx: number
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (payload === '[DONE]' || payload.length === 0) continue
      try {
        const json = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>
        }
        const delta = json.choices?.[0]?.delta?.content
        if (typeof delta === 'string' && delta.length > 0) {
          full += delta
          o.onDelta(delta)
        }
      } catch {
        // 半行/心跳，忽略
      }
    }
  }

  return full
}

/** 非流式补全：给记忆整理这类后台任务用 */
export async function complete(o: CompleteOptions): Promise<string> {
  const res = await fetch(endpoint(o.baseUrl), {
    method: 'POST',
    headers: headers(o.apiKey),
    body: JSON.stringify({
      model: o.model,
      messages: o.messages,
      temperature: o.temperature,
      max_tokens: o.maxTokens
    })
  })

  if (!res.ok) {
    throw new Error(`LLM 请求失败 HTTP ${res.status}${await errorText(res)}`)
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  return json.choices?.[0]?.message?.content ?? ''
}
