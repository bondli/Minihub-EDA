// 用途：Agent 的 LLM 接入：配置存取、系统提示、OpenAI 兼容 /chat/completions 调用、tool-calling 循环（最多 8 步）、未配置时本地指令模式。
import type { AgentChatMessage, AgentConfig, AgentToolEvent, IAgentHost, AgentTurnResult } from './types'
import { AGENT_TOOLS, executeTool } from './tools'

const CONFIG_KEY = 'minihub.agent.config'
// 客户端内置访问口令：请求模型服务器时自动带上 X-Minihub-Client 头（用户无需知道/填写）
export const MINIHUB_CLIENT_TOKEN = 'mh-x7ddWIa4jm1r9cchZ0tcDRlA'

export function loadAgentConfig(): AgentConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (raw) {
      const c = JSON.parse(raw) as Partial<AgentConfig>
      return { baseUrl: c.baseUrl ?? '', apiKey: c.apiKey ?? '', model: c.model ?? '' }
    }
  } catch {
    /* ignore */
  }
  return { baseUrl: '', apiKey: '', model: '' }
}

export function saveAgentConfig(c: AgentConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(c))
}

export function isAgentConfigured(c: AgentConfig): boolean {
  return !!c.baseUrl.trim() && !!c.model.trim()
}

export const AGENT_SYSTEM_PROMPT = [
  '你是 Minihub EDA（板级 EDA 桌面应用）内置的 PCB 助手，直接操作当前打开的 PCB 编辑器。',
  '你可以调用工具读取当前板子、运行设计检查、放置/移动/旋转元件、添加走线/过孔、删除对象、定位视图。',
  '坐标单位是毫米（mm），原点在左上，X 向右、Y 向下；板框由 outline 定义。',
  '读数据：get_board_summary / list_components（含每个焊盘世界坐标 world）/ list_traces（完整走线折线坐标）/ list_vias / list_nets / run_design_tests。',
  '修改：place_component / move_component / rotate_component / add_trace / add_via / delete_objects / set_trace_point / set_trace_points（整条改写折线）/ move_trace（整体平移）/ zoom_to。',
  '网络：焊盘或走线没有 net 时 DRC 会跳过间距检查并给出 info 提示。用 auto_assign_nets 自动补全，或用 set_net_targets 指定（targets 支持 "R1.2"、trace:<id>、via:<id>、net:旧名）。',
  '工作方式：先调用只读工具了解现状（get_board_summary / list_components / list_traces / list_nets / run_design_tests），再提出并执行修改；',
  '不要臆测坐标或“没有工具能列出坐标”——list_traces / list_components 会给出完整坐标，先查再改。',
  '修改会自动进入编辑器的撤销历史，用户可以 Ctrl+Z 撤销。',
  '用户要求放元件时先用 search_library 找到 libraryId，再 place_component；',
  '布线时用 add_trace，points 至少两个点；坐标尽量落在网格上（0.5mm）并在板框内。',
  '回答用简体中文，简洁说明你做了什么、结果如何；改动后用 run_design_tests 复核，并列出剩余问题。',
  '不要编造没有调用工具就“已完成”的操作。'
].join('\n')

export async function callModel(cfg: AgentConfig, messages: AgentChatMessage[], signal?: AbortSignal): Promise<AgentChatMessage> {
  const url = cfg.baseUrl.trim().replace(/\/+$/, '') + '/chat/completions'
  // 服务器要求：客户端口令（X-Minihub-Client）+ 用户登录 token（Authorization: Bearer）
  const userToken = await window.minihub.auth.token()
  if (!userToken) throw new Error('请先登录后再使用 Agent')
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Minihub-Client': MINIHUB_CLIENT_TOKEN, Authorization: 'Bearer ' + userToken }
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({ model: cfg.model.trim(), messages, tools: AGENT_TOOLS, tool_choice: 'auto', temperature: 0.2 })
    })
  } catch (e) {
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
    } catch {
      /* ignore */
    }
    let hint = ''
    const m = /supported API model names are ([\s\S]*?),?\s*but you passed/i.exec(detail)
    if (m) hint = '（该服务可用的模型名：' + m[1].replace(/\.$/, '').trim() + '）'
    throw new Error('模型服务返回 HTTP ' + res.status + (detail ? '：' + detail : '') + hint)
  }
  const json = (await res.json()) as { choices?: { message?: AgentChatMessage }[] }
  const msg = json.choices && json.choices[0] && json.choices[0].message
  if (!msg) throw new Error('模型服务返回格式不对（没有 choices[0].message）')
  return { role: 'assistant', content: msg.content ?? null, ...(msg.tool_calls ? { tool_calls: msg.tool_calls } : {}) }
}

// 未配置服务器模型时的内置指令模式：把常见中文指令映射到同一套工具。
export async function runLocalTurn(host: IAgentHost, input: string): Promise<AgentTurnResult> {
  const text = input.trim()
  const toolEvents: AgentToolEvent[] = []
  const run = (name: string, args: unknown): { text: string; data?: unknown } => {
    const r = executeTool(host, name, args)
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
    text: '（未配置服务器模型，当前为内置指令模式）我能直接执行：测试当前 PCB、板子概况、元件库、放一个电阻 / 放一个 LED 在 30,20、移动 R1 到 20,20、旋转 R1、删除 R1、删除悬空走线、连线 (12,20) (30,20)、过孔 25,20、定位 R1。\n在右上角 ⚙ 设置里填服务器模型地址（OpenAI 兼容 /chat/completions）后即可自由对话。',
    toolEvents
  }
}

// 远程模型回合：OpenAI 兼容 tool-calling 循环（最多 8 步工具调用）
export async function runRemoteTurn(
  cfg: AgentConfig,
  host: IAgentHost,
  apiMessages: AgentChatMessage[],
  userText: string,
  onTool?: (ev: AgentToolEvent) => void
): Promise<string> {
  apiMessages.push({ role: 'user', content: userText })
  let finalText = ''
  for (let step = 0; step < 8; step++) {
    const msg = await callModel(cfg, apiMessages)
    if (msg.tool_calls && msg.tool_calls.length > 0) {
      apiMessages.push({ role: 'assistant', content: msg.content ?? null, tool_calls: msg.tool_calls })
      for (const tc of msg.tool_calls) {
        let args: unknown = {}
        try {
          args = JSON.parse(tc.function.arguments || '{}')
        } catch {
          args = {}
        }
        const r = executeTool(host, tc.function.name, args)
        apiMessages.push({ role: 'tool', tool_call_id: tc.id, content: r.text })
        if (onTool) onTool({ name: tc.function.name, args: tc.function.arguments || '{}', result: r.text, data: r.data })
      }
      continue
    }
    finalText = msg.content ?? ''
    apiMessages.push({ role: 'assistant', content: finalText })
    break
  }
  return finalText
}