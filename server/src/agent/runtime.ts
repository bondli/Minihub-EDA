// 用途：pi-agent-core 服务端 Agent 运行时：装配模型/工具/Hook，桥接 SSE 事件与积分扣费。
import { Agent, type AgentEvent, type AgentMessage } from '@earendil-works/pi-agent-core'
import type { AssistantMessage } from '@earendil-works/pi-ai'
import { config } from '../config/env.js'
import { chargeTokens } from '../services/pointsService.js'
import { getModel, agentStreamFn } from './provider.js'
import { buildTools, toolEntriesToAgentTools, type ToolEntry } from './tools.js'
import { buildSystemPrompt } from './prompt.js'
import { convertHistory, lastAssistantInfo } from './history.js'
import type { BoardSession } from './boardSession.js'

export interface AgentUsageSummary {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  points: number
  balanceAfter: number | null
}

export interface RunAgentInput {
  uid: number
  runId: string
  mode: 'execute' | 'plan'
  session: BoardSession
  message: string
  history?: unknown
  forcedSkill?: string
  signal: AbortSignal
  send: (event: string, data: unknown) => void
}

export interface RunAgentResult {
  finalText: string
  usage: AgentUsageSummary
  error?: { code: string; message: string; retryable?: boolean }
  aborted: boolean
  abortedReason?: string
  stopReason: string
  boardChanged: boolean
}

function truncate(s: string, max: number): string {
  const arr = [...s]
  return arr.length > max ? arr.slice(0, max).join('') + '...' : s
}

function pruneMessages(messages: AgentMessage[]): AgentMessage[] {
  const sys = messages.filter((m) => (m as { role?: string }).role === 'system')
  const rest = messages.filter((m) => (m as { role?: string }).role !== 'system')
  const MAX = 36
  if (rest.length <= MAX) return messages
  // 以 user 消息为边界分组，保留最近的若干完整轮次
  const groups: AgentMessage[][] = []
  let cur: AgentMessage[] = []
  for (const m of rest) {
    const role = (m as { role?: string }).role
    if (role === 'user' && cur.length) {
      groups.push(cur)
      cur = []
    }
    cur.push(m)
  }
  if (cur.length) groups.push(cur)
  const kept: AgentMessage[][] = []
  let count = 0
  for (let i = groups.length - 1; i >= 0; i--) {
    if (kept.length > 0 && count + groups[i].length > MAX) break
    kept.unshift(groups[i])
    count += groups[i].length
  }
  return [...sys, ...kept.flat()]
}

export async function runAgent(input: RunAgentInput): Promise<RunAgentResult> {
  const { uid, runId, mode, session, signal, send } = input
  const model = getModel()
  const entries: ToolEntry[] = buildTools(session)
  const entryMap = new Map(entries.map((e) => [e.name, e]))
  const systemPrompt = buildSystemPrompt(mode, input.forcedSkill)
  const historyMessages = convertHistory(input.history, model)

  let turnIndex = 0
  let assistantTurns = 0
  let toolCalls = 0
  let stopAfterTurn = false
  let balanceAfter: number | null = null
  let insuffFired = false
  const usage: AgentUsageSummary = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, points: 0, balanceAfter: null }
  let lastStopError: string | undefined
  let abortedByExternal = false
  let timeoutReason = ''

  const agent = new Agent({
    initialState: {
      systemPrompt,
      model,
      tools: toolEntriesToAgentTools(entries),
      ...(historyMessages.length ? { messages: historyMessages } : {})
    },
    streamFn: agentStreamFn as any,
    toolExecution: 'sequential',
    transformContext: async (messages: AgentMessage[]) => pruneMessages(messages),
    prepareRequest: async ({ context }: any) => {
      // 每轮模型请求前把最新 PCB 快照注入系统提示（不修改持久 transcript）
      const snapshot = session.snapshotText()
      const SNAP_MARK = '\n\n【当前 PCB 快照】'
      let injected = false
      const messages = (context.messages as any[]).map((m) => {
        if (!injected && m.role === 'system' && typeof m.content === 'string') {
          injected = true
          // 去掉上一轮注入的快照，再追加最新快照，避免多轮重复累积
          const idx = m.content.indexOf(SNAP_MARK)
          const base = idx >= 0 ? m.content.slice(0, idx) : m.content
          return { ...m, content: base + SNAP_MARK + snapshot.slice('【当前 PCB 快照】'.length) }
        }
        return m
      })
      if (!injected) {
        messages.unshift({ role: 'system', content: systemPrompt + '\n\n' + snapshot, timestamp: Date.now() })
      }
      return { context: { ...context, messages } }
    },
    getApiKey: async () => config.upstreamKey || undefined,
    beforeToolCall: async ({ toolCall }: any) => {
      const entry = entryMap.get(toolCall.name)
      if (!entry) return { block: true, reason: `未知工具：${toolCall.name}` }
      if (signal.aborted) return { block: true, reason: signal.reason === 'timeout' ? '运行超时' : '用户已取消', terminate: true }
      if (mode === 'plan' && entry.write) {
        return { block: true, reason: '计划模式（plan）禁止修改板子，请只输出设计方案' }
      }
      if (toolCalls >= config.agentMaxToolCalls) {
        return { block: true, reason: '工具调用次数达到上限，请基于已有信息直接回复用户', terminate: true }
      }
      if (!entry.uiOnly) toolCalls++
      return undefined
    },
    afterToolCall: async ({ result }: any) => {
      try {
        const content = Array.isArray(result?.content) ? result.content : []
        const next = content.map((c: any) => (c && c.type === 'text' && typeof c.text === 'string' ? { ...c, text: truncate(c.text, 14_000) } : c))
        return { content: next }
      } catch {
        return undefined
      }
    },
    finishTurn: async () => {
      if (assistantTurns >= config.agentMaxTurns) {
        stopAfterTurn = true
        return { action: 'end' }
      }
      if (balanceAfter !== null && balanceAfter <= 0) {
        stopAfterTurn = true
        send('error', {
          code: 'INSUFFICIENT_POINTS',
          message: '积分不足：本轮已停止，下次调用前请先每日签到或使用兑换码充值',
          retryable: false
        })
        return { action: 'end' }
      }
      return undefined
    }
  })

  const unsubscribe = agent.subscribe(async (event: AgentEvent) => {
    try {
      if (event.type === 'message_update') {
        const ev = event.assistantMessageEvent as any
        if (ev?.type === 'text_delta' && typeof ev.delta === 'string' && ev.delta) {
          send('text_delta', { delta: ev.delta })
        } else if (ev?.type === 'thinking_delta' && typeof ev.delta === 'string' && ev.delta) {
          send('thinking_delta', { delta: ev.delta })
        }
      } else if (event.type === 'message_end') {
        const msg = event.message as unknown as AssistantMessage
        if (msg && msg.role === 'assistant') {
          assistantTurns++
          const u = msg.usage
          if (u && (u.input > 0 || u.output > 0)) {
            const idx = turnIndex++
            const promptTokens = Math.max(0, Math.trunc(u.input || 0))
            const completionTokens = Math.max(0, Math.trunc(u.output || 0))
            try {
              const charged = await chargeTokens({
                uid,
                model: String(msg.model || config.upstreamModel),
                promptTokens,
                completionTokens,
                runId,
                turnIndex: idx,
                cacheReadTokens: Math.max(0, Math.trunc(u.cacheRead || 0)),
                cacheWriteTokens: Math.max(0, Math.trunc(u.cacheWrite || 0)),
                costUsd: Number(u.cost?.total || 0)
              })
              usage.input += promptTokens
              usage.output += completionTokens
              usage.cacheRead += Math.max(0, Math.trunc(u.cacheRead || 0))
              usage.cacheWrite += Math.max(0, Math.trunc(u.cacheWrite || 0))
              usage.points += charged.cost
              balanceAfter = charged.balanceAfter
              usage.balanceAfter = balanceAfter
              send('usage', {
                turn: idx,
                model: String(msg.model || config.upstreamModel),
                input: promptTokens,
                output: completionTokens,
                points: charged.cost,
                charged: charged.charged,
                balanceAfter: charged.balanceAfter
              })
              if (charged.balanceAfter <= 0 && !insuffFired) {
                insuffFired = true
              }
            } catch (e) {
              // 计费失败不应中断回答，但要上报日志与错误事件
              console.error('[agent:billing]', runId, e)
            }
          }
          if ((msg as any).stopReason === 'error' || (msg as any).stopReason === 'aborted') {
            lastStopError = String((msg as any).errorMessage || '上游模型调用失败')
          }
        }
      } else if (event.type === 'tool_execution_start') {
        send('tool_start', { toolCallId: event.toolCallId, name: event.toolName, args: event.args })
      } else if (event.type === 'tool_execution_update') {
        const partial = event.partialResult as any
        const txt = partial?.content?.[0]?.text
        send('tool_update', { toolCallId: event.toolCallId, name: event.toolName, partial: typeof txt === 'string' ? truncate(txt, 500) : '' })
      } else if (event.type === 'tool_execution_end') {
        const result = event.result as any
        const text = result?.content?.[0]?.text || ''
        let summary = typeof text === 'string' ? text : ''
        try {
          const parsed = JSON.parse(summary)
          if (parsed && typeof parsed === 'object') {
            if (parsed.error) summary = String(parsed.error)
            else if (parsed.message) summary = String(parsed.message)
            else summary = truncate(JSON.stringify(parsed), 400)
          }
        } catch {
          summary = truncate(summary, 400)
        }
        send('tool_end', {
          toolCallId: event.toolCallId,
          name: event.toolName,
          ok: !event.isError,
          summary: truncate(summary, 400),
          durationMs: event.durationMs
        })
      }
    } catch (e) {
      console.error('[agent:event]', runId, e)
    }
  })

  // 外部取消（客户端断开/主动取消）或超时：立即中止 pi-agent-core 当前运行
  const onAbort = (): void => {
    abortedByExternal = true
    timeoutReason = String(signal.reason || 'cancelled')
    try {
      agent.abort()
    } catch {
      /* ignore */
    }
  }
  if (signal.aborted) onAbort()
  else signal.addEventListener('abort', onAbort, { once: true })

  let finalText = ''
  let stopReason = ''
  let error: RunAgentResult['error']

  try {
    if (signal.aborted) {
      abortedByExternal = true
    } else {
      const userContent = input.message.trim()
      await agent.prompt(userContent)
    }
    const info = lastAssistantInfo(agent.state.messages as AgentMessage[])
    finalText = info.text
    stopReason = info.stopReason
    const reason = timeoutReason || String(signal.reason || '')
    if (abortedByExternal) {
      if (reason === 'timeout') error = { code: 'TIMEOUT', message: '模型响应超时，已停止本次运行', retryable: true }
      else if (!reason.includes('client')) error = { code: 'ABORTED', message: '本次运行已取消', retryable: false }
    } else if (info.stopReason === 'error') {
      error = { code: 'UPSTREAM_ERROR', message: info.errorMessage || lastStopError || '上游模型调用失败', retryable: true }
    } else if (info.stopReason === 'aborted') {
      error = { code: 'ABORTED', message: '本次运行已取消', retryable: false }
    }
    if (stopAfterTurn && !finalText && !error) {
      finalText = '已达到本次运行上限，已停止。'
    }
  } catch (e) {
    error = { code: 'AGENT_ERROR', message: e instanceof Error ? e.message : String(e), retryable: true }
  } finally {
    signal.removeEventListener('abort', onAbort)
    unsubscribe()
  }

  return {
    finalText,
    usage,
    error,
    aborted: abortedByExternal,
    abortedReason: timeoutReason || undefined,
    stopReason,
    boardChanged: session.boardChanged
  }
}

/** 供外部在 signal abort 时主动停止 agent 的辅助包装（目前由 route 调用 agent.abort） */
export { type AssistantMessage }
