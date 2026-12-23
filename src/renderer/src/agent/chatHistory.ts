// 用途：对话记录操作：按用户消息删除整轮、回撤到指定用户消息之前，同步裁剪 UI 记录与 API 对话历史；持久化时按完整轮次裁剪并修复截断导致的历史残缺。
import type { AgentChatMessage } from './types'
import type { UiMsg } from './AgentTranscript'

/** 规范化读档的 UI 消息：清掉流式与运行中标记（旧版按条数截断的逻辑已移除） */
function normalizeUi(ui: UiMsg[]): UiMsg[] {
  return ui.map((m) => ({
    ...m,
    streaming: false,
    toolStatus: m.toolStatus === 'running' ? 'done' : m.toolStatus
  }))
}

/** 持久化最多保留的用户轮次数（按完整轮次裁剪，绝不从轮次中间切断用户消息与回复） */
export const MAX_UI_TURNS = 30
export const MAX_API_TURNS = 12

const SNAPSHOT_MARK = '\n\n【当前 PCB 快照'

/** 从 API user 消息内容里剥离每轮自动附带的 PCB 快照，还原用户原始输入 */
export function userTextFromApi(content: string | null | undefined): string {
  const raw = content ?? ''
  const i = raw.indexOf(SNAPSHOT_MARK)
  return i >= 0 ? raw.slice(0, i) : raw
}

/** 按完整用户轮次裁剪 UI 记录：从倒数第 maxTurns 条用户消息开始保留 */
export function trimUiByTurns(ui: UiMsg[], maxTurns = MAX_UI_TURNS): UiMsg[] {
  const starts: number[] = []
  ui.forEach((m, i) => {
    if (m.role === 'user') starts.push(i)
  })
  if (starts.length <= maxTurns) return ui
  return ui.slice(starts[starts.length - maxTurns])
}

/**
 * 清洗 API 对话历史，保证发给模型的消息序列合法：
 * - 只保留首条 system；
 * - 丢弃首个 user 之前的孤儿消息（旧版 slice 截断后残留的 tool/assistant）；
 * - assistant(tool_calls) 必须紧跟完整的 tool 结果，末尾半截调用整段丢弃。
 */
export function sanitizeApiHistory(api: AgentChatMessage[]): AgentChatMessage[] {
  const system = api.find((m) => m.role === 'system') ?? null
  let rest = api.filter((m) => m.role !== 'system')
  const firstUser = rest.findIndex((m) => m.role === 'user')
  if (firstUser < 0) return system ? [system] : []
  rest = rest.slice(firstUser)
  const out: AgentChatMessage[] = []
  for (let i = 0; i < rest.length; i++) {
    const m = rest[i]
    if (m.role === 'tool') continue
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      const ids = new Set(m.tool_calls.map((c) => c.id))
      const toolMsgs: AgentChatMessage[] = []
      let j = i + 1
      while (j < rest.length && rest[j].role === 'tool') {
        toolMsgs.push(rest[j])
        j++
      }
      const answered = new Set(toolMsgs.map((t) => t.tool_call_id).filter((id): id is string => !!id))
      const complete = ids.size > 0 && [...ids].every((id) => answered.has(id))
      if (!complete) break
      out.push(m, ...toolMsgs.filter((t) => !!t.tool_call_id && ids.has(t.tool_call_id)))
      i = j - 1
      continue
    }
    out.push(m)
  }
  return system ? [system, ...out] : out
}

/** 清洗并按完整用户轮次裁剪 API 历史（保留 system） */
export function trimApiHistory(api: AgentChatMessage[], maxTurns = MAX_API_TURNS): AgentChatMessage[] {
  const clean = sanitizeApiHistory(api)
  const system = clean.filter((m) => m.role === 'system')
  const rest = clean.filter((m) => m.role !== 'system')
  const starts: number[] = []
  rest.forEach((m, i) => {
    if (m.role === 'user') starts.push(i)
  })
  if (starts.length <= maxTurns) return clean
  return [...system, ...rest.slice(starts[starts.length - maxTurns])]
}

function findApiIndexOfUiMsg(m: UiMsg, api: AgentChatMessage[]): number {
  if (m.role === 'tool' && m.callId) {
    const idx = api.findIndex((a) => a.role === 'tool' && a.tool_call_id === m.callId)
    if (idx >= 0) return idx
  }
  if (m.role === 'assistant' && (m.text ?? '').trim()) {
    const snippet = (m.text ?? '').trim().slice(0, 40)
    const idx = api.findIndex((a) => a.role === 'assistant' && typeof a.content === 'string' && a.content.includes(snippet))
    if (idx >= 0) return idx
  }
  return -1
}

/** 旧版按原始消息数截断会丢掉用户消息：若 UI 开头是孤立的回复/工具消息，尝试从 API 历史里恢复对应的用户输入气泡 */
export function recoverMissingUserBubble(ui: UiMsg[], api: AgentChatMessage[]): UiMsg[] {
  if (ui.length === 0 || ui[0].role === 'user') return ui
  const apiUsers: { index: number; text: string }[] = []
  api.forEach((m, index) => {
    if (m.role === 'user') apiUsers.push({ index, text: userTextFromApi(m.content) })
  })
  if (apiUsers.length === 0) return ui
  let firstMatch = -1
  for (const m of ui) {
    if (m.role === 'user') break
    const idx = findApiIndexOfUiMsg(m, api)
    if (idx >= 0) {
      firstMatch = idx
      break
    }
  }
  const pick = firstMatch >= 0 ? apiUsers.filter((u) => u.index < firstMatch).pop() : apiUsers[apiUsers.length - 1]
  if (!pick || !pick.text.trim()) return ui
  return [
    { id: 'm-recovered-' + pick.index + '-' + Date.now().toString(36), role: 'user', text: pick.text, createdAt: ui[0].createdAt },
    ...ui
  ]
}

/** 读取存档时统一恢复：规范化 UI、清洗 API、恢复丢失的用户气泡、按完整轮次裁剪 */
export function restoreChat(
  savedUi: UiMsg[] | undefined,
  savedApi: AgentChatMessage[] | undefined,
  systemPrompt: string
): { ui: UiMsg[]; api: AgentChatMessage[] } {
  const rawUi = Array.isArray(savedUi) ? savedUi : []
  const rawApi = Array.isArray(savedApi) ? savedApi : []
  let api = sanitizeApiHistory(rawApi)
  if (api.length > 0 && api[0].role !== 'system') api = [{ role: 'system', content: systemPrompt }, ...api]
  let ui = recoverMissingUserBubble(normalizeUi(rawUi), api)
  ui = trimUiByTurns(ui)
  api = trimApiHistory(api)
  return { ui, api }
}

/** 把 UI 中的每条 user 消息按顺序匹配到 API 历史里的 user 消息下标（匹配不到为 null） */
function matchApiUsers(msgs: UiMsg[], api: AgentChatMessage[]): Array<number | null> {
  const result: Array<number | null> = []
  let cursor = 0
  for (const m of msgs) {
    if (m.role !== 'user') continue
    const text = m.text ?? ''
    let found: number | null = null
    for (let i = cursor; i < api.length; i++) {
      const a = api[i]
      if (a.role === 'user' && typeof a.content === 'string' && a.content.startsWith(text)) {
        found = i
        break
      }
    }
    result.push(found)
    if (found !== null) cursor = found + 1
  }
  return result
}

function userOrdinal(msgs: UiMsg[], msgIndex: number): number {
  let n = 0
  for (let i = 0; i <= msgIndex && i < msgs.length; i++) {
    if (msgs[i].role === 'user') n++
  }
  return n - 1
}

/** 删除指定用户消息所在整轮（用户消息 + 对应助手/工具/报告），同步移除 API 历史中该轮 */
export function removeUserTurn(
  msgs: UiMsg[],
  api: AgentChatMessage[],
  msgId: string
): { ui: UiMsg[]; api: AgentChatMessage[] } {
  const idx = msgs.findIndex((m) => m.role === 'user' && m.id === msgId)
  if (idx < 0) return { ui: msgs, api }
  let end = msgs.length
  for (let i = idx + 1; i < msgs.length; i++) {
    if (msgs[i].role === 'user') {
      end = i
      break
    }
  }
  const nextUi = [...msgs.slice(0, idx), ...msgs.slice(end)]

  const starts = matchApiUsers(msgs, api)
  const ordinal = userOrdinal(msgs, idx)
  const start = starts[ordinal] ?? null
  if (start === null) return { ui: nextUi, api }
  let apiEnd = api.length
  for (let j = ordinal + 1; j < starts.length; j++) {
    if (starts[j] !== null) {
      apiEnd = starts[j] as number
      break
    }
  }
  return { ui: nextUi, api: [...api.slice(0, start), ...api.slice(apiEnd)] }
}

/** 回撤到指定用户消息之前：移除该消息及之后全部会话，裁剪 API 历史到该轮开始前 */
export function truncateBeforeUser(
  msgs: UiMsg[],
  api: AgentChatMessage[],
  msgId: string
): { ui: UiMsg[]; api: AgentChatMessage[] } {
  const idx = msgs.findIndex((m) => m.role === 'user' && m.id === msgId)
  if (idx < 0) return { ui: msgs, api }
  const starts = matchApiUsers(msgs, api)
  const ordinal = userOrdinal(msgs, idx)
  let cut: number
  const ownStart = starts[ordinal] ?? null
  if (ownStart !== null) {
    cut = ownStart
  } else {
    let nextStart: number | null = null
    for (let j = ordinal + 1; j < starts.length; j++) {
      if (starts[j] !== null) {
        nextStart = starts[j] as number
        break
      }
    }
    cut = nextStart ?? api.length
  }
  return { ui: msgs.slice(0, idx), api: api.slice(0, cut) }
}
