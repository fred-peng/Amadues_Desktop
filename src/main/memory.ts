import { app } from 'electron'
import { existsSync, promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ChatMessage } from '../shared/api'
import type { LlmSettings } from './config'
import { complete } from './llm'
import { MEMORY_SYSTEM } from './persona'
import { log } from './logger'

export interface MemoryTurn {
  role: 'user' | 'assistant'
  content: string
  ts: string
}

interface MemoryData {
  facts: string[]
  summary: string
  history: MemoryTurn[]
  updatedAt: string
  turnsSinceConsolidate: number
}

const MAX_TURNS = 60
const CONTEXT_TURNS = 20
const CONSOLIDATE_EVERY = 6

let data: MemoryData = {
  facts: [],
  summary: '',
  history: [],
  updatedAt: '',
  turnsSinceConsolidate: 0
}

let saveTimer: NodeJS.Timeout | null = null
let consolidating = false

function memoryPath(): string {
  return join(app.getPath('userData'), 'memory', 'amadeus-memory.json')
}

export async function loadMemory(): Promise<void> {
  const p = memoryPath()
  try {
    if (!existsSync(dirname(p))) await fs.mkdir(dirname(p), { recursive: true })
    const raw = await fs.readFile(p, 'utf8')
    const parsed = JSON.parse(raw) as Partial<MemoryData>
    data = {
      facts: Array.isArray(parsed.facts) ? parsed.facts.filter((f) => typeof f === 'string') : [],
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      history: Array.isArray(parsed.history)
        ? parsed.history.filter(
            (t): t is MemoryTurn =>
              !!t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string'
          )
        : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      turnsSinceConsolidate:
        typeof parsed.turnsSinceConsolidate === 'number' ? parsed.turnsSinceConsolidate : 0
    }
    log('info', '记忆已加载', { turns: data.history.length, facts: data.facts.length })
  } catch {
    log('info', '没有可用的历史记忆，从空开始')
  }
}

async function flush(): Promise<void> {
  const p = memoryPath()
  data.updatedAt = new Date().toISOString()
  const tmp = p + '.tmp'
  try {
    await fs.mkdir(dirname(p), { recursive: true })
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tmp, p)
  } catch (e) {
    log('error', '保存记忆失败', e instanceof Error ? e.message : e)
  }
}

function scheduleSave(): void {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    void flush()
  }, 800)
}

export async function appendTurn(role: MemoryTurn['role'], content: string): Promise<void> {
  data.history.push({ role, content, ts: new Date().toISOString() })
  if (data.history.length > MAX_TURNS) {
    data.history = data.history.slice(-MAX_TURNS)
  }
  if (role === 'user') data.turnsSinceConsolidate += 1
  scheduleSave()
}

export function buildMemoryPrompt(): string {
  const parts: string[] = []
  if (data.facts.length > 0) {
    parts.push('你记得关于对方的这些事：\n' + data.facts.map((f) => `- ${f}`).join('\n'))
  }
  if (data.summary) {
    parts.push('之前聊到过：' + data.summary)
  }
  return parts.join('\n\n')
}

export function buildMessages(persona: string): ChatMessage[] {
  const system = [persona, buildMemoryPrompt()].filter((s) => s.length > 0).join('\n\n')
  const messages: ChatMessage[] = [{ role: 'system', content: system }]
  for (const turn of data.history.slice(-CONTEXT_TURNS)) {
    messages.push({ role: turn.role, content: turn.content })
  }
  return messages
}

export function recentMessages(limit = CONTEXT_TURNS): ChatMessage[] {
  return data.history.slice(-limit).map((t) => ({ role: t.role, content: t.content }))
}

export function clearMemory(): Promise<void> {
  data = { facts: [], summary: '', history: [], updatedAt: '', turnsSinceConsolidate: 0 }
  return flush()
}

/** 设置窗口用的记忆快照 */
export function memorySnapshot(): { facts: string[]; summary: string; turns: number } {
  return { facts: [...data.facts], summary: data.summary, turns: data.history.length }
}

/** 导出成 markdown，供用户自己留存 */
export function exportTranscript(): string {
  const now = new Date().toLocaleString()
  const lines: string[] = ['# Amadeus 对话导出', '', `导出时间：${now}`, '']

  if (data.facts.length > 0) {
    lines.push('## 长期记忆', '')
    for (const fact of data.facts) lines.push(`- ${fact}`)
    if (data.summary.length > 0) lines.push('', `最近：${data.summary}`)
    lines.push('')
  }

  lines.push('## 对话', '')
  for (const turn of data.history) {
    lines.push(`${turn.role === 'user' ? '你' : '红莉栖'}：${turn.content}`)
    lines.push('')
  }

  return lines.join('\n')
}

/**
 * 后台整理记忆：提取稳定事实 + 一句话摘要。
 * 尽力而为，失败只记日志，绝不影响对话。
 */
export async function consolidate(llm: LlmSettings): Promise<void> {
  if (consolidating) return
  if (data.turnsSinceConsolidate < CONSOLIDATE_EVERY) return

  consolidating = true
  const turns = data.turnsSinceConsolidate
  data.turnsSinceConsolidate = 0
  try {
    const transcript = data.history
      .slice(-12)
      .map((t) => `${t.role === 'user' ? '用户' : '红莉栖'}：${t.content}`)
      .join('\n')

    const raw = await complete({
      baseUrl: llm.baseUrl,
      apiKey: llm.apiKey,
      model: llm.model,
      temperature: 0.2,
      maxTokens: 500,
      messages: [
        { role: 'system', content: MEMORY_SYSTEM },
        { role: 'user', content: transcript }
      ]
    })

    const jsonText = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
    const parsed = JSON.parse(jsonText) as { facts?: unknown; summary?: unknown }
    if (Array.isArray(parsed.facts)) {
      const facts = parsed.facts.filter((f): f is string => typeof f === 'string' && f.length > 0)
      if (facts.length > 0) data.facts = facts.slice(0, 12)
    }
    if (typeof parsed.summary === 'string' && parsed.summary.length > 0) {
      data.summary = parsed.summary.slice(0, 120)
    }
    await flush()
    log('info', '记忆已整理', { facts: data.facts.length, afterTurns: turns })
  } catch (e) {
    log('warn', '记忆整理失败（不影响对话）', e instanceof Error ? e.message : e)
  } finally {
    consolidating = false
  }
}
