// 用途：把客户端会话历史（OpenAI 风格）转换为 pi-ai AgentMessage 列表，并提取最终回复文本。
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, ToolResultMessage, UserMessage } from '@earendil-works/pi-ai'

const MAX_HISTORY = 80
const MAX_TEXT = 16_000

function cut(s: string): string {
  const arr = [...s]
  return arr.length > MAX_TEXT ? arr.slice(0, MAX_TEXT).join('') + '...(已截断)' : s
}

function zeroUsage(): AssistantMessage['usage'] {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
  }
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((c) => {
        if (typeof c === 'string') return c
        if (c && typeof c === 'object' && (c as { type?: string }).type === 'text') return String((c as { text?: string }).text || '')
        return ''
      })
      .join('\n')
  }
  if (content && typeof content === 'object') {
    try {
      return JSON.stringify(content)
    } catch {
      return ''
    }
  }
  return ''
}

export function convertHistory(
  rawHistory: unknown,
  model: { id: string; api: string; provider: string }
): AgentMessage[] {
  if (!Array.isArray(rawHistory)) return []
  const list = rawHistory.slice(-MAX_HISTORY)
  const out: AgentMessage[] = []
  const now = Date.now()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const m = item as Record<string, any>
    const role = String(m.role || '')
    const ts = typeof m.timestamp === 'number' ? m.timestamp : now
    if (role === 'user') {
      const text = cut(contentText(m.content))
      if (!text.trim()) continue
      const msg: UserMessage = { role: 'user', content: text, timestamp: ts }
      out.push(msg as unknown as AgentMessage)
    } else if (role === 'assistant') {
      const blocks: AssistantMessage['content'] = []
      const text = cut(contentText(m.content))
      if (text) blocks.push({ type: 'text', text })
      const calls = Array.isArray(m.toolCalls) ? m.toolCalls : Array.isArray(m.tool_calls) ? m.tool_calls : []
      for (const c of calls) {
        if (!c || typeof c !== 'object') continue
        const call = c as Record<string, any>
        const fn = (call.function || {}) as Record<string, unknown>
        const name = String(call.name || fn.name || '')
        if (!name) continue
        let args: Record<string, unknown> = {}
        const rawArgs = call.arguments ?? fn.arguments
        if (rawArgs && typeof rawArgs === 'object') args = rawArgs as Record<string, unknown>
        else if (typeof rawArgs === 'string' && rawArgs.trim()) {
          try {
            const parsed = JSON.parse(rawArgs)
            if (parsed && typeof parsed === 'object') args = parsed as Record<string, unknown>
          } catch {
            args = {}
          }
        }
        blocks.push({ type: 'toolCall', id: String(call.id || 'call_' + Math.random().toString(36).slice(2)), name, arguments: args as any })
      }
      if (!blocks.length) continue
      const msg: AssistantMessage = {
        role: 'assistant',
        content: blocks,
        api: model.api as AssistantMessage['api'],
        provider: model.provider as AssistantMessage['provider'],
        model: model.id,
        usage: zeroUsage(),
        stopReason: (blocks.some((b) => b.type === 'toolCall') ? 'toolUse' : 'stop') as AssistantMessage['stopReason'],
        timestamp: ts
      }
      out.push(msg as unknown as AgentMessage)
    } else if (role === 'tool' || role === 'toolResult') {
      const toolCallId = String(m.tool_call_id || m.toolCallId || '')
      const toolName = String(m.name || m.toolName || '')
      if (!toolCallId || !toolName) continue
      const msg: ToolResultMessage = {
        role: 'toolResult',
        toolCallId,
        toolName,
        content: [{ type: 'text', text: cut(contentText(m.content)) }],
        isError: false,
        timestamp: ts
      }
      out.push(msg as unknown as AgentMessage)
    }
  }
  return out
}

export function extractAssistantText(messages: AgentMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as unknown as Record<string, any>
    if (m.role !== 'assistant' || !Array.isArray(m.content)) continue
    const text = m.content
      .filter((c: any) => c && c.type === 'text' && typeof c.text === 'string')
      .map((c: any) => c.text)
      .join('')
    if (text.trim()) return text.trim()
  }
  return ''
}

export function lastAssistantInfo(messages: AgentMessage[]): { text: string; stopReason: string; errorMessage?: string } {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as unknown as Record<string, any>
    if (m.role !== 'assistant') continue
    const text = Array.isArray(m.content)
      ? m.content.filter((c: any) => c?.type === 'text' && typeof c.text === 'string').map((c: any) => c.text).join('').trim()
      : ''
    return { text, stopReason: String(m.stopReason || ''), errorMessage: m.errorMessage ? String(m.errorMessage) : undefined }
  }
  return { text: '', stopReason: '', errorMessage: undefined }
}
