// 用途：根据最近一轮 Agent 运行结果（工具调用 / DRC 报告 / 回答内容 / 板子状态）动态生成快捷提示词。
import type { UiMsg } from './AgentTranscript'
import type { IAgentHost } from './types'
import { isReadOnlyTool } from './tools'

const MAX_SUGGESTIONS = 3

interface TurnSnapshot {
  userText: string
  tools: UiMsg[]
  reports: NonNullable<UiMsg['report']>[]
  answers: UiMsg[]
  failed: boolean
  paused: boolean
  changed: boolean
}

function lastUserIndex(msgs: UiMsg[], limit: number): number {
  for (let i = limit - 1; i >= 0; i--) {
    if (msgs[i].role === 'user') return i
  }
  return -1
}

function latestFinishedTurn(msgs: UiMsg[], busy: boolean): TurnSnapshot | null {
  const limit = busy ? lastUserIndex(msgs, msgs.length) : msgs.length
  if (limit <= 0) return null
  const userIdx = lastUserIndex(msgs, limit)
  const items = userIdx >= 0 ? msgs.slice(userIdx + 1, limit) : msgs.slice(0, limit)
  const tools = items.filter((m) => m.role === 'tool')
  const reports = items
    .filter((m) => m.role === 'report' && !!m.report)
    .map((m) => m.report as NonNullable<UiMsg['report']>)
  const answers = items.filter((m) => m.role === 'assistant' && (m.text ?? '').trim())
  if (tools.length === 0 && reports.length === 0 && answers.length === 0) return null
  return {
    userText: userIdx >= 0 ? (msgs[userIdx].text ?? '').trim() : '',
    tools,
    reports,
    answers,
    failed: answers.some((a) => a.error),
    paused: answers.some((a) => a.paused),
    changed: tools.some((t) => t.toolStatus === 'done' && !isReadOnlyTool(t.toolName ?? ''))
  }
}

function initialSuggestions(host: IAgentHost): string[] {
  try {
    const ctx = host.getContext()
    const doc = ctx.doc
    const sch = ctx.sch
    const ui = host.getUiState ? host.getUiState() : { mode: 'pcb' as const }
    const schComps = sch ? sch.components.length : 0
    if (ui.mode === 'sch') {
      if (schComps === 0) return ['画一个 LED 限流指示电路原理图', '放一个电阻 R1 在 (-20, -20)', '原理图概况']
      return ['把原理图更新到 PCB', '检查一下原理图网表', '给每个元件写上值（如 330Ω）']
    }
    const hasOutline = doc.outline.some((p) => p.length >= 3)
    if (doc.footprints.length === 0 && schComps === 0) return ['画一个 LED 闪烁电路原理图', '放一个电阻', '板子概况']
    if (doc.footprints.length === 0 && schComps > 0) return ['把原理图更新到 PCB', '切换到原理图', '原理图概况']
    if (!hasOutline) return ['测试当前 PCB', '板子概况', '把元件整理到合适位置']
    return ['测试当前 PCB', '板子概况', '把板框外的元件移进来']
  } catch {
    return ['测试当前 PCB', '板子概况', '放一个电阻']
  }
}

function tryParseJson(raw?: string): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function reportIssueSuggestions(reports: NonNullable<UiMsg['report']>[]): string[] {
  const latest = reports[reports.length - 1]
  const out: string[] = []
  const messages = latest.findings.map((f) => f.message).join('\n')
  if (latest.ok) {
    out.push('帮我优化元件布局')
    out.push('检查走线是否还有优化空间')
    out.push('汇总当前设计状态')
    return out
  }
  if (/板框外/.test(messages)) out.push('把板框外的元件移进来')
  if (/悬空|断头/.test(messages)) out.push('删除悬空走线')
  if (/间距|过近|重叠|碰撞/.test(messages)) out.push('帮我检查并修复间距问题')
  if (/线宽|宽度/.test(messages) && out.length < MAX_SUGGESTIONS) out.push('把过细走线加宽')
  if (/没有板框|板框为空|outline/.test(messages)) out.push('帮我规划板框尺寸和布局')
  if (out.length === 0) out.push('帮我修复设计检查中的问题')
  out.push('测试当前 PCB')
  return out
}

export function suggestPrompts(msgs: UiMsg[], opts: { busy: boolean; canRollback: boolean; host: IAgentHost }): string[] {
  const out: string[] = []
  const add = (p: string): void => {
    const t = p.trim()
    if (!t || out.includes(t) || out.length >= MAX_SUGGESTIONS) return
    out.push(t)
  }

  const turn = latestFinishedTurn(msgs, opts.busy)
  if (!turn) return initialSuggestions(opts.host)

  // 1. 失败 / 中止：优先重试或继续
  if (turn.failed) {
    add(turn.userText && turn.userText.length <= 24 ? turn.userText : '测试当前 PCB')
    add('测试当前 PCB')
    add('板子概况')
    add('列出当前元件')
    return out
  }
  if (turn.paused) {
    add(turn.userText && turn.userText.length <= 24 ? turn.userText : '测试当前 PCB')
    add('板子概况')
    add('列出当前元件')
    return out
  }

  // 2. 设计检查报告：按具体问题推荐修复或优化
  if (turn.reports.length > 0) {
    for (const s of reportIssueSuggestions(turn.reports)) add(s)
  }

  // 3. 元件库查询结果：直接推荐放置查到的元件
  const libTool = [...turn.tools].reverse().find((t) => t.toolName === 'search_library')
  if (libTool) {
    const parsed = tryParseJson(libTool.toolResult)
    if (Array.isArray(parsed) && parsed.length > 0) {
      const first = parsed[0] as { name?: string; libraryId?: string }
      const name = (first.name || first.libraryId || '').trim()
      if (name) add('放一个 ' + name + ' 在板子中央')
    }
  }

  // 3.5 刚改过原理图：推荐查看或同步到 PCB
  const schTool = turn.tools.some((t) => /^(place_schematic_component|update_schematic_component|add_schematic_wire|add_net_label|delete_schematic_objects)$/.test(t.toolName ?? ''))
  if (schTool) {
    add('把原理图更新到 PCB')
    add('切换到原理图看看')
  }

  // 4. 最近改动过板子：推荐复核与继续优化
  if (turn.changed || opts.canRollback) {
    add('测试当前 PCB')
    add('继续优化当前布线')
  }

  // 5. 回答内容线索：模型给出方案征询、提及板框或剩余项
  const answerText = [...turn.answers]
    .reverse()
    .find((a) => !a.error && !a.paused)?.text ?? ''
  if (/要不要|是否需要|要我|需要我|是否可以|按.{0,12}方案/.test(answerText)) {
    add('按你的建议方案执行')
  }
  if (/没有板框|缺少板框|板框为空/.test(answerText)) {
    add('帮我规划板框尺寸和布局')
  }
  if (/剩余风险|下一步|建议下一步/.test(answerText)) {
    add('继续处理剩余问题')
  }

  // 6. 兜底：结合当前板子状态给基础建议
  for (const s of initialSuggestions(opts.host)) add(s)
  return out
}
