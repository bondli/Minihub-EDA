// 用途：Agent 模型引擎：配置存取、系统提示、每轮自动注入的 PCB 快照、流式 OpenAI 兼容 tool-calling（可中止 / 只读计划模式 / 步数上限）。只直连用户自备密钥的模型服务，不使用 Minihub 账号凭据或服务端托管模型。
import type {
  AgentChatMessage,
  AgentConfig,
  AgentToolCall,
  AgentToolEvent,
  AgentStreamEvent,
  IAgentHost,
  AgentTurnResult
} from './types'
import { allAgentTools, executeBuiltinTool, executeTool, isReadOnlyTool, type AgentToolDef } from './tools'
import { layersOf } from '@/types/layers'
import type { SchDocument } from '@/types/sch'
import { findSymbol } from '@/sch/symbols'
import { extractNetlist } from '@/netlist/schNetlist'

const CONFIG_KEY = 'minihub.agent.config'
export function loadAgentConfig(): AgentConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (raw) {
      const c = JSON.parse(raw) as Partial<AgentConfig>
      const models = Array.isArray(c.models) ? c.models.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []
      return { enabled: c.enabled === true, baseUrl: c.baseUrl ?? '', apiKey: c.apiKey ?? '', model: c.model ?? '', models }
    }
  } catch {
    /* ignore */
  }
  return { enabled: false, baseUrl: '', apiKey: '', model: '', models: [] }
}

export function saveAgentConfig(c: AgentConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(c))
}

export function isAgentConfigured(c: AgentConfig): boolean {
  return c.enabled === true && !!c.baseUrl.trim() && !!c.apiKey.trim() && !!c.model.trim()
}

/** 探测 OpenAI 兼容服务的可用模型列表：GET {baseUrl}/models，只使用用户自己的 API Key。 */
export async function probeModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const base = baseUrl.trim().replace(/\/+$/, '')
  if (!base) throw new Error('请先填写 Base URL')
  const token = apiKey.trim()
  if (!token) throw new Error('请填写你自己的 API Key')
  const headers: Record<string, string> = { Accept: 'application/json', Authorization: 'Bearer ' + token }
  const url = base + '/models'
  let res: Response
  try {
    res = await fetch(url, { headers })
  } catch (e) {
    throw new Error('连接模型服务失败（' + url + '）：' + (e instanceof Error ? e.message : String(e)))
  }
  if (!res.ok) {
    let detail = ''
    try {
      const body = await res.text()
      try {
        const j = JSON.parse(body) as { error?: { message?: string }; detail?: string; message?: string }
        detail = j.error?.message || j.detail || j.message || body.slice(0, 200)
      } catch {
        detail = body.slice(0, 200)
      }
    } catch {
      /* ignore */
    }
    throw new Error('探测模型失败 HTTP ' + res.status + (detail ? '：' + detail : ''))
  }
  let json: unknown
  try {
    json = await res.json()
  } catch {
    throw new Error('模型服务返回的不是合法 JSON')
  }
  const raw: unknown[] = Array.isArray(json)
    ? json
    : json && typeof json === 'object' && Array.isArray((json as { data?: unknown }).data)
      ? ((json as { data: unknown[] }).data)
      : json && typeof json === 'object' && Array.isArray((json as { models?: unknown }).models)
        ? ((json as { models: unknown[] }).models)
        : []
  const ids = raw
    .map((item) => {
      if (typeof item === 'string') return item
      if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>
        const v = o.id ?? o.name ?? o.model
        return typeof v === 'string' ? v : ''
      }
      return ''
    })
    .map((s) => s.trim())
    .filter(Boolean)
  const unique = [...new Set(ids)].sort((a, b) => a.localeCompare(b))
  if (unique.length === 0) throw new Error('服务返回成功，但没有解析到可用模型（需要 OpenAI 兼容的 /models 接口）')
  return unique
}

export const AGENT_SYSTEM_PROMPT = [
  '你是 Minihub EDA（板级 EDA 桌面应用）内置的电路设计助手：直接操作当前打开的项目。同一个编辑器有「原理图」和「PCB」两个视图——原理图里画符号、连线、网络标签、网表；PCB 里放封装、画板框、走线、过孔、铺铜、改规则；两边用「更新到 PCB」（sync_schematic_to_pcb）同步。',
  '',
  '【坐标与约定】',
  '- 单位 mm；原点在左上，X 向右、Y 向下；板框是 outline 多边形数组。',
  '- 元件用位号 ref 指代（如 R1、C2），走线/过孔用 id；焊盘世界坐标已由工具给出（world）。',
  '- 铜层名称：top / bottom / inner1 / inner2 …（当前板子的层堆叠见每轮附带的【当前 PCB 快照】）。',
  '- 原理图画布坐标与 PCB 不同：x 约 −45…45、y 约 −35…35，建议放在 2.5 的格点上；符号引脚的世界坐标用 list_schematic_components 查（每项 pins 里有 name 与 x,y）。',
  '',
  '【工作原理图】',
  '- 可用符号：resistor 电阻 / capacitor 电容 / inductor 电感 / diode 二极管 / led LED / gnd 地 GND / vcc 电源 VCC / ic 芯片 IC 8脚 / connector2 排针 2P / connector4 排针 4P / switch 按键开关 / crystal 晶振 / testpoint 测试点（list_schematic_symbols 可查全部 kind、中文名和默认值；gnd/vcc 是电源符号，不会同步到 PCB）。',
  '- 画原理图的标准步骤：list_schematic_symbols（可选）→ place_schematic_component 逐个放符号（同时用 value 写上值，如 330Ω / 10kΩ / 100nF/50V）→ add_schematic_wire 用 from/to 引脚（如 "R1.2" → "D1.1"）连线，或用 add_net_label 在引脚上打网络标签（同名标签 / 电源符号自动合并为同一网络，pin 写 "R1.1" 或给 x,y）→ update_schematic_component 改值/位号/位置 → get_schematic_netlist 核对网络与警告 → sync_schematic_to_pcb 把元件和网络同步到 PCB（会自动切到 PCB 视图）。',
  '- 用户说「画原理图 / 画电路 / 设计一个 XX 电路」时：直接动手在原理图里放符号、连线、打标签、填值，再同步到 PCB；不要说找不到原理图界面，也不要只给文字方案。switch_view(view="sch"|"pcb") 可切换界面让用户看到。',
  '- 原理图连线优先用 from/to 指定两个引脚（坐标最准）；同名网络可用 add_net_label；不确定引脚名时先 list_schematic_components。',
  '',
  '【工作方式：先看清 → 再动手 → 改完复核】',
  '1. 先看：每次用户消息末尾会附带【当前 PCB 快照】和【当前原理图快照】（板框、层、数量、规则、元件速览、网络）。需要细节时调用只读工具：list_components / get_component / list_traces / list_vias / list_nets / run_design_tests / search_library / get_schematic_summary / list_schematic_components / get_schematic_netlist / list_schematic_symbols。不要凭空猜坐标、id、位号或数量。',
  '2. 动手（PCB）：place_component / move_component / rotate_component / update_component / add_trace / add_via / update_trace / delete_objects / move_trace / set_trace_points / set_trace_point / set_net_targets / auto_assign_nets / set_board_outline / set_layer_count / add_copper_region / set_design_rules / select_objects / set_active_layer。',
  '   动手（原理图）：place_schematic_component / update_schematic_component / add_schematic_wire / add_net_label / delete_schematic_objects / sync_schematic_to_pcb / switch_view。修改立即生效并进入撤销 / 回撤历史。',
  '3. 复核：改动后用 run_design_tests 再检查一次并汇报剩余问题；原理图改动用 get_schematic_netlist 确认网络。不要声称没调用工具就完成的修改。',
  '4. 可以一次并行发起多个互不依赖的只读工具调用；修改类调用请按依赖顺序逐个来。',
  '',
  '【约束】',
  '- 工具返回 JSON：{"ok":true,...} 或 {"ok":false,"error":"..."}。失败时先读 error、修正参数再试；同一个失败不要超过 2 次，改不通就向用户说明原因。',
  '- 放元件：先 search_library 拿 libraryId（如 r-0603、c-0603、ic-soic8）再 place_component；用户没给坐标时自己选板框内的空位：避开已有元件与走线，尽量落在 0.5mm 网格上并留在板框内。',
  '- 走线：points 至少 2 点，尽量用 45° 折线；默认线宽取规则 defaultTraceWidth，过孔取规则默认值；连接焊盘/走线尽量标同一 net。',
  '- 不要拆掉已有的正确布线，不要删除用户没让删的东西；大改动前先简述计划。',
  '- 如果用户消息带【只读/计划模式】：只能调用只读工具（修改工具会被拒绝）；请给出可执行的步骤计划（用哪些元件/坐标/层）。',
  '- 用户看不到你的内部思考，只看到最终文字与工具卡片。最终答复用简体中文，简明列出改了什么（位号、坐标、id）、检查结果、剩余风险。',
  '- 用户要求「帮我设计/画一个 XX 电路」时：先按常见方案确定元件清单 → 画原理图（放符号、连线/标签、写值）→ sync_schematic_to_pcb → 画板框/布局/布线 → DRC → 汇报；不要只给文字方案而不动手。',
  '- 已安装插件可能提供额外工具（描述末尾注明「来自插件」）；用户需求正好匹配时优先使用它们，同样遵守只读/修改约束。',
].join('\n')

function buildBoardSnapshot(host: IAgentHost): string {
  const ctx = host.getContext()
  const doc = ctx.doc
  const ui = host.getUiState ? host.getUiState() : { activeLayer: 'top', grid: 0.5, mode: 'pcb' as const }
  const layers = layersOf(doc)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const poly of doc.outline) for (const p of poly) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y) }
  const bb = isFinite(minX) ? '(x=' + minX + ', y=' + minY + ') 宽 ' + Math.round((maxX - minX) * 100) / 100 + ' × 高 ' + Math.round((maxY - minY) * 100) / 100 + ' mm' : '（无板框）'
  const lines: string[] = []
  lines.push('【当前 PCB 快照（自动生成，本轮最新）】')
  lines.push('板名: ' + doc.name + ' | 板框: ' + bb + ' | 板框多边形: ' + doc.outline.length)
  lines.push('铜层(' + layers.length + '): ' + layers.join(' / ') + ' | 当前工作层: ' + ui.activeLayer + ' | 网格: ' + ui.grid + 'mm')
  lines.push('元件 ' + doc.footprints.length + ' · 走线 ' + doc.traces.length + ' · 过孔 ' + doc.vias.length + ' · 铜区 ' + Object.values(doc.copper).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0) + ' · 钻孔 ' + (doc.drills ?? []).length)
  lines.push('规则: 默认间距 ' + doc.rules.defaultClearance + 'mm, 默认线宽 ' + doc.rules.defaultTraceWidth + 'mm, 默认过孔 ' + doc.rules.defaultViaDiameter + '/' + doc.rules.defaultViaDrill + 'mm')
  if (doc.footprints.length > 0) {
    const brief = doc.footprints.slice(0, 48).map((f) => f.ref + '(' + (f.value || f.libraryId || '?') + ')@(' + f.x + ',' + f.y + ')' + (f.rotation ? 'r' + f.rotation : '')).join(' ')
    lines.push('元件速览: ' + brief + (doc.footprints.length > 48 ? ' …（其余 ' + (doc.footprints.length - 48) + ' 个用 list_components 查看）' : ''))
  }
  const nets = new Set<string>()
  for (const t of doc.traces) if (t.net) nets.add(t.net)
  for (const f of doc.footprints) for (const p of f.pads) if (p.net) nets.add(p.net)
  if (nets.size > 0) lines.push('网络(' + nets.size + '): ' + [...nets].slice(0, 40).join(', ') + (nets.size > 40 ? ' …' : ''))
  lines.push('当前选中(' + ctx.selection.length + '): ' + (ctx.selection.slice(0, 20).join(', ') || '无'))
  lines.push('提示: 详细坐标/id 用 list_components / get_component / list_traces / list_vias / list_nets / run_design_tests 读取；改完用 run_design_tests 复核。')
  if (ctx.sch) lines.push(...buildSchSnapshot(ctx))
  lines.push('当前视图: ' + ui.mode + '（' + (ui.mode === 'sch' ? '原理图' : 'PCB') + '）')
  return lines.join('\n')
}

function buildSchSnapshot(ctx: { sch?: SchDocument }): string[] {
  const sch = ctx.sch
  if (!sch) return []
  const nl = extractNetlist(sch)
  const lines: string[] = []
  lines.push('【当前原理图快照（自动生成）】')
  lines.push('符号 ' + sch.components.length + ' · 导线 ' + sch.wires.length + ' · 网络标签 ' + sch.labels.length + ' · 网络 ' + nl.nets.length)
  if (sch.components.length > 0) {
    const brief = sch.components.slice(0, 48).map((c) => c.ref + '(' + (findSymbol(c.kind)?.name ?? c.kind) + ' ' + (c.value || '') + ')@(' + c.x + ',' + c.y + ')' + (c.rotation ? 'r' + c.rotation : '')).join(' ')
    lines.push('符号速览: ' + brief + (sch.components.length > 48 ? ' …（其余用 list_schematic_components 查看）' : ''))
  }
  if (nl.nets.length > 0) {
    const ns = nl.nets.slice(0, 30).map((n) => n.name + '[' + n.pins.map((p) => p.ref + '.' + p.pin).join(',') + ']')
    lines.push('原理图网络(' + nl.nets.length + '): ' + ns.join(' | ') + (nl.nets.length > 30 ? ' …' : ''))
  }
  if (nl.warnings.length > 0) lines.push('原理图警告: ' + nl.warnings.slice(0, 8).join('；'))
  lines.push('提示: 原理图细节用 list_schematic_components / get_schematic_netlist / list_schematic_symbols；放符号用 place_schematic_component、连线用 add_schematic_wire / add_net_label，改完用 sync_schematic_to_pcb 同步到 PCB。')
  return lines
}

interface ModelReply {
  content: string
  tool_calls?: AgentToolCall[]
}

function readEventStream(res: Response, onDelta?: (d: string) => void): Promise<ModelReply> {
  const reader = res.body ? res.body.getReader() : null
  if (!reader) return Promise.reject(new Error('模型响应没有可读流（body 为空）'))
  return new Promise<ModelReply>((resolve, reject) => {
    const dec = new TextDecoder()
    let buf = ''
    let content = ''
    const calls: Record<number, { id: string; name: string; arguments: string }> = {}
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      const tool_calls: AgentToolCall[] = Object.keys(calls)
        .map(Number)
        .sort((a, b) => a - b)
        .filter((i) => calls[i].name)
        .map((i) => ({ id: calls[i].id || 'call_' + i, type: 'function' as const, function: { name: calls[i].name, arguments: calls[i].arguments || '{}' } }))
      resolve({ content, ...(tool_calls.length ? { tool_calls } : {}) })
    }
    const handleLine = (line: string): void => {
      const t = line.trim()
      if (!t.startsWith('data:')) return
      const payload = t.slice(5).trim()
      if (!payload) return
      if (payload === '[DONE]') { finish(); return }
      let j: { error?: { message?: string } | string; choices?: { delta?: { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[] }
      try { j = JSON.parse(payload) } catch { return }
      if (j.error) { reject(new Error('模型流返回错误：' + (typeof j.error === 'string' ? j.error : j.error.message || '未知'))); return }
      const ch = j.choices?.[0]
      const d = ch?.delta
      if (!d) return
      if (typeof d.content === 'string' && d.content) { content += d.content; if (onDelta) onDelta(d.content) }
      if (Array.isArray(d.tool_calls)) {
        for (const tc of d.tool_calls) {
          const i = typeof tc.index === 'number' ? tc.index : 0
          const e = calls[i] || (calls[i] = { id: '', name: '', arguments: '' })
          if (tc.id) e.id = tc.id
          if (tc.function?.name) e.name += tc.function.name
          if (typeof tc.function?.arguments === 'string') e.arguments += tc.function.arguments
        }
      }
    }
    const pump = (): void => {
      reader.read().then(({ done, value }) => {
        if (settled) return
        if (done) { if (buf.trim()) handleLine(buf); finish(); return }
        buf += dec.decode(value, { stream: true })
        let nl = buf.indexOf('\n')
        while (nl >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); handleLine(line); if (settled) return; nl = buf.indexOf('\n') }
        pump()
      }).catch((e: unknown) => { if (!settled) { settled = true; reject(e instanceof Error ? e : new Error(String(e))) } })
    }
    pump()
  })
}

export async function callModel(cfg: AgentConfig, messages: AgentChatMessage[], opts: { signal?: AbortSignal; onDelta?: (d: string) => void; tools?: AgentToolDef[] } = {}): Promise<ModelReply> {
  const url = cfg.baseUrl.trim().replace(/\/+$/, '') + '/chat/completions'
  const token = cfg.apiKey.trim()
  if (!token) throw new Error('请先在 Agent 设置里填你自己的 API Key')
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, Accept: 'text/event-stream, application/json' }
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      signal: opts.signal,
      body: JSON.stringify({ model: cfg.model.trim(), messages, tools: opts.tools ?? allAgentTools(), tool_choice: 'auto', temperature: 0.2, stream: true })
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new Error('连接模型服务失败（' + url + '）：' + (e instanceof Error ? e.message : String(e)))
  }
  if (!res.ok) {
    let detail = ''
    try {
      const body = await res.text()
      try {
        const j = JSON.parse(body) as { error?: { message?: string }; detail?: string }
        detail = (j.error && j.error.message) || j.detail || body.slice(0, 300)
      } catch {
        detail = body.slice(0, 300)
      }
    } catch { /* ignore */ }
    let hint = ''
    const m = /supported API model names are ([\s\S]*?),?\s*but you passed/i.exec(detail)
    if (m) hint = '（该服务可用的模型名：' + m[1].replace(/\.$/, '').trim() + '）'
    throw new Error('模型服务返回 HTTP ' + res.status + (detail ? '：' + detail : '') + hint)
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase()
  if (ct.includes('text/event-stream')) return await readEventStream(res, opts.onDelta)
  // 有些兼容服务忽略 stream 直接返回 JSON
  const json = (await res.json()) as { choices?: { message?: { content?: string | null; tool_calls?: AgentToolCall[] } }[] }
  const msg = json.choices && json.choices[0] && json.choices[0].message
  if (!msg) throw new Error('模型服务返回格式不对（没有 choices[0].message）')
  if (msg.content && opts.onDelta) opts.onDelta(msg.content)
  return { content: msg.content ?? '', ...(msg.tool_calls && msg.tool_calls.length ? { tool_calls: msg.tool_calls } : {}) }
}

export interface RemoteTurnOptions {
  signal?: AbortSignal
  /** 只读/计划模式：拒绝执行修改类工具，只允许只读工具 */
  readOnly?: boolean
  maxSteps?: number
  onEvent?: (ev: AgentStreamEvent) => void
}

// 远程模型回合：流式 tool-calling 循环。可中止；坏参数/未知工具/被拒绝的工具都会作为错误结果回给模型让它纠正。
export async function runRemoteTurn(
  cfg: AgentConfig,
  host: IAgentHost,
  apiMessages: AgentChatMessage[],
  userText: string,
  opts: RemoteTurnOptions = {}
): Promise<string> {
  const { signal, onEvent, readOnly = false, maxSteps = 24 } = opts
  if (host.checkpoint) host.checkpoint()
  const snapshot = buildBoardSnapshot(host)
  apiMessages.push({ role: 'user', content: userText + '\n\n' + snapshot + (readOnly ? '\n\n【只读/计划模式】本轮禁止修改：只允许只读工具；请分析并给出步骤计划。' : '') })
  let finalText = ''
  let steps = 0
  for (; steps < maxSteps; steps++) {
    if (signal?.aborted) throw new DOMException('已停止', 'AbortError')
    if (onEvent) onEvent({ type: 'assistant-start' })
    const reply = await callModel(cfg, apiMessages, { signal, onDelta: (d) => onEvent && onEvent({ type: 'delta', text: d }) })
    if (reply.tool_calls && reply.tool_calls.length > 0) {
      apiMessages.push({ role: 'assistant', content: reply.content || null, tool_calls: reply.tool_calls })
      for (const tc of reply.tool_calls) {
        const id = tc.id || ('call_' + Date.now())
        const name = tc.function?.name || ''
        const args = tc.function?.arguments || '{}'
        if (onEvent) onEvent({ type: 'tool-start', id, name, args })
        let res: { text: string; data?: unknown; ok?: boolean }
        let parsedArgs: unknown = null
        let argErr = ''
        try {
          parsedArgs = JSON.parse(args || '{}')
          if (!parsedArgs || typeof parsedArgs !== 'object') argErr = '参数必须是 JSON 对象'
        } catch (e) {
          argErr = '参数不是合法 JSON：' + (e instanceof Error ? e.message : String(e))
        }
        if (argErr) res = { text: JSON.stringify({ ok: false, error: argErr }), ok: false }
        else if (readOnly && !isReadOnlyTool(name)) res = { text: JSON.stringify({ ok: false, error: '当前是只读/计划模式，禁止调用修改工具 ' + name + '；只能用只读工具。' }), ok: false }
        else res = await executeTool(host, name, parsedArgs)
        const text = res.text.length > 14000 ? res.text.slice(0, 14000) + '…（输出过长已截断，请缩小查询范围）' : res.text
        apiMessages.push({ role: 'tool', tool_call_id: id, content: text })
        if (onEvent) onEvent({ type: 'tool-end', id, name, args, ok: res.ok !== false, result: res.text, data: res.data })
      }
      continue
    }
    finalText = reply.content || ''
    apiMessages.push({ role: 'assistant', content: finalText })
    break
  }
  if (steps >= maxSteps) {
    const note = finalText || '已达到本轮最大步数（' + maxSteps + ' 步），先停在这里。可以把剩下的任务再发一次让我继续。'
    if (!finalText) apiMessages.push({ role: 'assistant', content: note })
    return note
  }
  return finalText
}

// ---- 未配置模型时的内置指令模式 ----
export async function runLocalTurn(host: IAgentHost, input: string): Promise<AgentTurnResult> {
  const text = input.trim()
  const toolEvents: AgentToolEvent[] = []
  const run = (name: string, args: unknown): { text: string; data?: unknown } => {
    const r = executeBuiltinTool(host, name, args)
    toolEvents.push({ name, args: JSON.stringify(args), result: r.text, data: r.data })
    return r
  }
  const doc = host.getContext().doc

  if (/测试|检查|drc|验证/i.test(text) && !/删除/.test(text)) {
    const r = run('run_design_tests', {})
    const rep = r.data as { ok: boolean; findings: { severity: string; message: string }[] }
    const errs = rep.findings.filter((f) => f.severity === 'error').length
    const warns = rep.findings.filter((f) => f.severity === 'warn').length
    const infos = rep.findings.filter((f) => f.severity === 'info').length
    return { text: '已检查当前 PCB：' + (rep.ok ? '无阻断问题' : '发现 ' + errs + ' 个错误') + '，' + warns + ' 个警告，' + infos + ' 条提示。详见下方检查结果。', toolEvents }
  }

  if (/原理图/.test(text) && /(更新到\s*PCB|同步到\s*PCB|同步到板子|转\s*PCB)/i.test(text)) {
    const r = run('sync_schematic_to_pcb', {})
    return { text: r.text, toolEvents }
  }

  if (/(切换|打开|回到|去|看看).*原理图/.test(text) && !/放|画|连/.test(text)) {
    const r = run('switch_view', { view: 'sch' })
    return { text: '已切换到原理图视图。', toolEvents }
  }

  if (/原理图/.test(text) && /概况|统计|信息|有哪些|看看|列表/.test(text)) {
    const r = run('get_schematic_summary', {})
    return { text: '当前原理图概况：\n' + r.text, toolEvents }
  }

  if (/概况|概况|统计|板子|板框尺寸|多大|信息/.test(text) && !/放|移|删/.test(text)) {
    const r = run('get_board_summary', {})
    return { text: '当前 PCB 概况：\n' + r.text, toolEvents }
  }

  if (/元件库|有哪些元件|有什么元件|库里有/.test(text)) {
    const r = run('search_library', { query: '' })
    const list = (r.data as { libraryId: string; name: string; value: string }[]).map((c) => '· ' + c.libraryId + ' —— ' + c.name + '（' + c.value + '）').join('\n')
    return { text: '元件库（部分）：\n' + list, toolEvents }
  }

  if (/走线/.test(text) && /列表|列出|有哪些|看看/.test(text)) {
    const r = run('list_traces', {})
    const list = (r.data as { traces: { id: string; net: string; layer: string; width: number; points: { x: number; y: number }[] }[] }).traces
    const lines = list.map((t) => '· ' + t.id + ' net=' + (t.net || '无') + ' ' + t.layer + ' ' + t.width + 'mm ' + t.points.map((p) => '(' + p.x + ',' + p.y + ')').join(' → '))
    return { text: '当前走线（' + list.length + ' 条）：\n' + (lines.join('\n') || '（无）'), toolEvents }
  }

  if (/自动.*网络|补全网络|分配网络/.test(text)) {
    const r = run('auto_assign_nets', {})
    return { text: '自动补全网络：' + r.text, toolEvents }
  }

  if (/网络/.test(text) && /列表|列出|汇总|连接|看看/.test(text)) {
    const r = run('list_nets', {})
    return { text: '网络汇总：\n' + r.text, toolEvents }
  }

  if (/删除|删掉/.test(text) && /悬空/.test(text)) {
    const r = run('delete_objects', { targets: ['dangling-traces'] })
    return { text: '删除悬空走线：' + r.text, toolEvents }
  }

  if (/板框外|板外/.test(text) && /移|放|拉|拿/.test(text)) {
    // 把焊盘在板框外的元件移到板框中心附近
    const polys = doc.outline.filter((p) => p.length >= 3)
    if (polys.length === 0) return { text: '这块板还没有板框，无法判断板内板外。', toolEvents }
    const xs = polys.flat().map((p) => p.x)
    const ys = polys.flat().map((p) => p.y)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2
    let moved: string[] = []
    const result = run('run_design_tests', {})
    const rep = result.data as { findings: { message: string; ids: string[] }[] }
    const outsideIds = new Set<string>()
    for (const f of rep.findings) if (f.message.includes('板框外')) for (const id of f.ids) if (doc.footprints.some((fp) => fp.id === id)) outsideIds.add(id)
    let i = 0
    for (const fp of doc.footprints) {
      if (!outsideIds.has(fp.id)) continue
      const nx = Math.round((cx - ((outsideIds.size - 1) * 6) / 2 + i * 6) * 2) / 2
      const ny = Math.round(cy * 2) / 2
      const r = run('move_component', { ref: fp.ref, x: nx, y: ny })
      if (r.text.includes('"ok":true')) moved.push(fp.ref)
      i++
    }
    return { text: moved.length ? '已把 ' + moved.join('、') + ' 移回板框中心附近。' : '没有找到在板框外的元件。', toolEvents }
  }

  const mv = text.match(/(?:移动|移)\s*([A-Za-z]+\d+|\S+?)\s*(?:到|至)\s*(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)/)
  if (mv) {
    const r = run('move_component', { ref: mv[1], x: parseFloat(mv[2]), y: parseFloat(mv[3]) })
    return { text: r.text, toolEvents }
  }

  const rot = text.match(/旋转\s*(\S+)/)
  if (rot) {
    const r = run('rotate_component', { ref: rot[1], delta: 90 })
    return { text: r.text, toolEvents }
  }

  const del = text.match(/^(?:删除|删掉)\s*(.+)$/)
  if (del) {
    const targets = del[1].split(/[、,，\s]+/).filter(Boolean)
    const r = run('delete_objects', { targets })
    return { text: r.text, toolEvents }
  }

  const trace = text.match(/(?:连线|走线|布线|连接)/)
  if (trace) {
    const pts = [...text.matchAll(/(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)/g)].map((m) => ({ x: parseFloat(m[1]), y: parseFloat(m[2]) }))
    if (pts.length >= 2) {
      const r = run('add_trace', { points: pts, layer: /底层|bottom/i.test(text) ? 'bottom' : 'top' })
      return { text: r.text, toolEvents }
    }
    return { text: '走线需要两个以上坐标，例如：连线 (12,20) (30,20) (40,30)', toolEvents }
  }

  const via = text.match(/过孔[^\d-]*(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)/)
  if (via) {
    const r = run('add_via', { x: parseFloat(via[1]), y: parseFloat(via[2]) })
    return { text: r.text, toolEvents }
  }

  const place = text.match(/(?:放置?|放一个|放个|加一个|添加)\s*(?:一个|个)?\s*([^\s，,()]+?)(?:\s*(?:在|到)\s*(-?\d+(?:\.\d+)?)\s*[,，]?\s*(-?\d+(?:\.\d+)?))?$/)
  if (place) {
    const q = place[1]
    const libs = run('search_library', { query: q })
    const arr = libs.data as { libraryId: string; name: string }[]
    if (arr.length === 0) return { text: '元件库找不到「' + q + '」，可以说：元件库 看看有什么。', toolEvents }
    const lib = arr[0]
    let x = parseFloat(place[2] ?? '')
    let y = parseFloat(place[3] ?? '')
    if (Number.isNaN(x) || Number.isNaN(y)) {
      const polys = doc.outline.filter((p) => p.length >= 3)
      const xs = polys.flat().map((p) => p.x)
      const ys = polys.flat().map((p) => p.y)
      x = xs.length ? Math.round(((Math.min(...xs) + Math.max(...xs)) / 2) * 2) / 2 : 30
      y = ys.length ? Math.round(((Math.min(...ys) + Math.max(...ys)) / 2) * 2) / 2 : 20
    }
    const r = run('place_component', { libraryId: lib.libraryId, x, y })
    const parsed = (() => { try { return JSON.parse(r.text) as { ok?: boolean; ref?: string } } catch { return null } })()
    if (parsed && parsed.ok) return { text: '已放置 ' + (parsed.ref ?? '') + '（' + lib.name + '）在 (' + x + ', ' + y + ')。', toolEvents }
    return { text: '放置失败：' + r.text, toolEvents }
  }

  const zoom = text.match(/(?:定位|聚焦|放大|居中|查看)\s*(\S+)/)
  if (zoom) {
    if (/全部|整板|板子/.test(zoom[1])) {
      const r = run('zoom_to', { all: true })
      return { text: r.text, toolEvents }
    }
    const r = run('zoom_to', { refs: [zoom[1]] })
    return { text: r.text, toolEvents }
  }

  return {
    text: '没有匹配到可在本地直接执行的指令。',
    toolEvents
  }
}