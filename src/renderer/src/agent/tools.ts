// 用途：Agent 的 18 个工具定义（OpenAI function schema）+ executeTool 执行器（摘要/元件/走线/网络/库搜索/放置/移动/删除/定位等）。
import type { PcbDocument, Point } from '@/types/pcb'
import type { IAgentHost, AgentAction, AgentTestReport } from './types'
import { padWorldPosition } from '@/editor/tools'
import { pointToSegDist } from '@/lib/geo'

export interface AgentToolDef {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
  }
}

export interface AgentToolResult {
  text: string
  data?: unknown
}

const num = (v: number): number => Math.round(v * 1000) / 1000

export const AGENT_TOOLS: AgentToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'get_board_summary',
      description: '读取当前 PCB 的概况：板名、元件/走线/过孔数量、板框尺寸、网络列表、规则、当前选中对象。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_components',
      description: '列出当前 PCB 上所有元件：位号 ref、值 value、库 id、坐标、旋转角度、每个焊盘的 id、编号、网络、世界坐标 world(x,y)、尺寸、孔径。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_traces',
      description: '列出所有走线：id、net、layer、width、完整折线坐标 points（mm）。查看/修改/删除走线前先用它拿 id 与坐标。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_vias',
      description: '列出所有过孔：id、net、x、y、drill、diameter。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_nets',
      description: '按网络汇总连接：每个 net 下的焊盘（位号.引脚）、走线 id、过孔 id，以及没标网络的焊盘/走线数量。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_net_targets',
      description: '给一批对象设置网络 net。targets 可写："R1.2"（位号.引脚）、"via:<id>"、"trace:<id>"、对象 id、或 "net:旧网络名"（把该网络下所有焊盘/走线/过孔改名）。',
      parameters: {
        type: 'object',
        properties: { targets: { type: 'array', items: { type: 'string' } }, net: { type: 'string' } },
        required: ['targets', 'net']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'auto_assign_nets',
      description: '自动补全网络：走线端点落在焊盘上时把走线的 net 写到焊盘；焊盘有 net 而走线没 net 且只接触一个 net 时写给走线；过孔落在走线上则跟随走线 net。修复“焊盘没有网络”的 DRC 误报/断连判断。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'move_trace',
      description: '整体平移一条走线：traceId + dx,dy（mm）。',
      parameters: {
        type: 'object',
        properties: { traceId: { type: 'string' }, dx: { type: 'number' }, dy: { type: 'number' } },
        required: ['traceId', 'dx', 'dy']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_trace_points',
      description: '整条改写一条走线的折线坐标（points 至少 2 个点，mm），用来改道/拉直/重新布线。',
      parameters: {
        type: 'object',
        properties: {
          traceId: { type: 'string' },
          points: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] } }
        },
        required: ['traceId', 'points']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_design_tests',
      description: '对当前 PCB 做设计检查（DRC 类测试）：板框缺失、元件/走线出板框、线宽、悬空走线端点、同层走线间距、走线与焊盘间距、有网络未布线的焊盘。返回 ok 与 findings（severity: info/warn/error, message, ids）。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_library',
      description: '按名字/类别/关键字搜索元件库，返回可用的 libraryId（放置元件时用）。',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: '关键字，如 电阻 / LED / SOIC / 排针' } },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'place_component',
      description: '在 PCB 上放置一个元件（封装）。坐标单位 mm，原点在板框左上、Y 轴向下。',
      parameters: {
        type: 'object',
        properties: {
          libraryId: { type: 'string', description: '元件库 id，例如 r-0603、c-0603、ic-soic8' },
          x: { type: 'number' },
          y: { type: 'number' },
          rotation: { type: 'number', description: '旋转角度（度），默认 0' },
          ref: { type: 'string', description: '可选，指定位号如 R5；不填自动编号' }
        },
        required: ['libraryId', 'x', 'y']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'move_component',
      description: '把指定元件（按位号 ref 或 id）移动到新坐标 (x, y) mm。',
      parameters: {
        type: 'object',
        properties: { ref: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } },
        required: ['ref', 'x', 'y']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'rotate_component',
      description: '把指定元件（位号 ref）旋转 delta 度。',
      parameters: {
        type: 'object',
        properties: { ref: { type: 'string' }, delta: { type: 'number', description: '默认 90' } },
        required: ['ref']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_trace',
      description: '添加一条走线（折线）。points 为坐标数组 mm（至少 2 个点），可带 net、layer(top/bottom)、width(mm)。',
      parameters: {
        type: 'object',
        properties: {
          net: { type: 'string' },
          layer: { type: 'string', description: '铜层：top / bottom / inner1 / inner2 ...（见 layersOf）' },
          width: { type: 'number' },
          points: {
            type: 'array',
            items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] }
          }
        },
        required: ['points']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_via',
      description: '在 (x, y) mm 处放过孔，可指定 net。',
      parameters: {
        type: 'object',
        properties: { x: { type: 'number' }, y: { type: 'number' }, net: { type: 'string' } },
        required: ['x', 'y']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_objects',
      description: '删除对象。targets 可写元件位号（如 R1）、走线 id、过孔 id、网络名、selected（当前选中）或 dangling-traces（所有悬空走线）。',
      parameters: {
        type: 'object',
        properties: { targets: { type: 'array', items: { type: 'string' } } },
        required: ['targets']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'zoom_to',
      description: '把编辑器视图定位到指定对象上：refs 列表（位号/走线 id）或 all=true 或 points 坐标。',
      parameters: {
        type: 'object',
        properties: {
          refs: { type: 'array', items: { type: 'string' } },
          all: { type: 'boolean' },
          points: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } } }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_trace_point',
      description: '把某条走线的第 index 个节点移动到 (x, y) mm（index 从 0 开始，0 是锁定的起点；先用 list_traces 看 points 数组）。',
      parameters: {
        type: 'object',
        properties: { traceId: { type: 'string' }, index: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' } },
        required: ['traceId', 'index', 'x', 'y']
      }
    }
  }
]

function boardBBox(doc: PcbDocument): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const poly of doc.outline) {
    for (const p of poly) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
    }
  }
  return isFinite(minX) ? { minX, minY, maxX, maxY } : null
}

export function buildSummary(host: IAgentHost): Record<string, unknown> {
  const ctx = host.getContext()
  const doc = ctx.doc
  const bbox = boardBBox(doc)
  const nets = new Set<string>()
  for (const t of doc.traces) if (t.net) nets.add(t.net)
  for (const f of doc.footprints) for (const p of f.pads) if (p.net) nets.add(p.net)
  for (const v of doc.vias) if (v.net) nets.add(v.net)
  return {
    name: doc.name,
    counts: {
      footprints: doc.footprints.length,
      traces: doc.traces.length,
      vias: doc.vias.length,
      copperRegions: Object.values(doc.copper).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0),
      outlinePolygons: doc.outline.length
    },
    board: bbox ? { width: num(bbox.maxX - bbox.minX), height: num(bbox.maxY - bbox.minY), x: num(bbox.minX), y: num(bbox.minY) } : null,
    nets: [...nets],
    rules: doc.rules,
    selection: ctx.selection
  }
}

function nextRef(host: IAgentHost, prefix: string): string {
  const doc = host.getContext().doc
  let max = 0
  for (const fp of doc.footprints) {
    const m = /^([A-Za-z]+)(\d+)$/.exec(fp.ref)
    if (m && m[1].toUpperCase() === prefix.toUpperCase()) max = Math.max(max, parseInt(m[2], 10))
  }
  return prefix + (max + 1)
}

function findFootprintByRef(host: IAgentHost, ref: string): { id: string; ref: string } | null {
  const doc = host.getContext().doc
  const q = ref.trim().toLowerCase()
  const fp = doc.footprints.find((f) => f.ref.toLowerCase() === q) ?? doc.footprints.find((f) => f.id === ref.trim())
  return fp ? { id: fp.id, ref: fp.ref } : null
}

export function searchLibrary(host: IAgentHost, query: string): Record<string, unknown>[] {
  const q = query.trim().toLowerCase()
  const all = host.listLibrary()
  const hits = all.filter((c) => {
    if (!q) return true
    return (
      c.id.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.value.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q) ||
      c.tags.some((t) => t.toLowerCase().includes(q))
    )
  })
  return hits.slice(0, 10).map((c) => ({
    libraryId: c.id,
    name: c.name,
    value: c.value,
    refPrefix: c.refPrefix,
    category: c.category,
    pads: c.footprint.pads.length
  }))
}

export function executeTool(host: IAgentHost, name: string, rawArgs: unknown): AgentToolResult {
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>
  const doc = host.getContext().doc
  switch (name) {
    case 'get_board_summary': {
      const s = buildSummary(host)
      return { text: JSON.stringify(s), data: s }
    }
    case 'list_components': {
      const list = doc.footprints.map((f) => ({
        id: f.id, ref: f.ref, value: f.value, libraryId: f.libraryId ?? null,
        x: f.x, y: f.y, rotation: f.rotation,
        pads: f.pads.map((p) => {
          const w = padWorldPosition(f, p)
          return { id: p.id, pin: p.pin ?? '', net: p.net ?? null, world: { x: num(w.x), y: num(w.y) }, w: p.w, h: p.h, drill: p.drill ?? null }
        })
      }))
      const out = { components: list }
      return { text: JSON.stringify(out), data: out }
    }
    case 'list_traces': {
      const list = doc.traces.map((t) => ({
        id: t.id, net: t.net, layer: t.layer, width: t.width,
        points: t.points.map((p) => ({ x: num(p.x), y: num(p.y) }))
      }))
      const out = { traces: list }
      return { text: JSON.stringify(out), data: out }
    }
    case 'list_vias': {
      const list = doc.vias.map((v) => ({ id: v.id, net: v.net, x: num(v.x), y: num(v.y), drill: v.drill, diameter: v.diameter }))
      const out = { vias: list }
      return { text: JSON.stringify(out), data: out }
    }
    case 'list_nets': {
      const map = new Map<string, { net: string; pads: string[]; traces: string[]; vias: string[] }>()
      const get = (n: string): { net: string; pads: string[]; traces: string[]; vias: string[] } => {
        let e = map.get(n)
        if (!e) { e = { net: n, pads: [], traces: [], vias: [] }; map.set(n, e) }
        return e
      }
      let padsNoNet = 0
      for (const f of doc.footprints) {
        f.pads.forEach((p, i) => {
          const label = f.ref + '.' + (p.pin ?? String(i + 1))
          if (p.net) get(p.net).pads.push(label + ' (' + p.id + ')')
          else padsNoNet++
        })
      }
      for (const t of doc.traces) { if (t.net) get(t.net).traces.push(t.id) }
      for (const v of doc.vias) { if (v.net) get(v.net).vias.push(v.id) }
      const out = { nets: [...map.values()], padsWithoutNet: padsNoNet, tracesWithoutNet: doc.traces.filter((t) => !t.net).length, viasWithoutNet: doc.vias.filter((v) => !v.net).length }
      return { text: JSON.stringify(out), data: out }
    }
    case 'set_net_targets': {
      const targets = Array.isArray(args.targets) ? (args.targets as string[]) : []
      const net = String(args.net ?? '')
      const actions: AgentAction[] = []
      const notes: string[] = []
      const add = (target: 'pad' | 'via' | 'trace' | 'copper', id: string): void => {
        if (!actions.some((a) => a.type === 'set-net' && a.id === id && a.target === target)) actions.push({ type: 'set-net', target, id, net })
      }
      for (const raw of targets) {
        const t = String(raw).trim()
        if (!t) continue
        if (t.startsWith('net:')) {
          const old = t.slice(4)
          for (const tr of doc.traces) if (tr.net === old) add('trace', tr.id)
          for (const v of doc.vias) if (v.net === old) add('via', v.id)
          for (const f of doc.footprints) for (const p of f.pads) if (p.net === old) add('pad', p.id)
          continue
        }
        if (t.startsWith('via:')) { add('via', t.slice(4)); continue }
        if (t.startsWith('trace:')) { add('trace', t.slice(4)); continue }
        if (t.startsWith('pad:')) { add('pad', t.slice(4)); continue }
        const m = /^([A-Za-z]+[A-Za-z0-9_-]*)\.(\w+)$/.exec(t)
        if (m) {
          const fp = doc.footprints.find((f) => f.ref.toLowerCase() === m[1].toLowerCase())
          if (fp) {
            const pad = fp.pads.find((p) => (p.pin ?? '') === m[2]) ?? fp.pads[parseInt(m[2], 10) - 1]
            if (pad) { add('pad', pad.id); continue }
          }
        }
        if (doc.traces.some((tr) => tr.id === t)) { add('trace', t); continue }
        if (doc.vias.some((v) => v.id === t)) { add('via', t); continue }
        if (doc.footprints.some((f) => f.pads.some((p) => p.id === t))) { add('pad', t); continue }
        if (Object.values(doc.copper).some((arr) => arr.some((r) => r.id === t))) { add('copper', t); continue }
        notes.push('找不到 ' + t)
      }
      if (actions.length === 0) return { text: JSON.stringify({ ok: false, applied: [], notes }), data: { ok: false, applied: [], notes } }
      const r = host.applyActions(actions)
      const out = { ok: r.errors.length === 0, applied: r.applied, errors: r.errors, notes, net, count: actions.length }
      return { text: JSON.stringify(out), data: out }
    }
    case 'auto_assign_nets': {
      const actions: AgentAction[] = []
      const padHasAction = new Set<string>()
      const traceNetOverride = new Map<string, string>()
      const conflicts: string[] = []
      const padInfo = doc.footprints.flatMap((f) =>
        f.pads.map((p, i) => ({ fp: f, pad: p, label: f.ref + '.' + (p.pin ?? String(i + 1)), wc: padWorldPosition(f, p) }))
      )
      for (const tr of doc.traces) {
        const touch: typeof padInfo = []
        for (const pi of padInfo) {
          for (const end of [tr.points[0], tr.points[tr.points.length - 1]]) {
            if (Math.abs(end.x - pi.wc.x) <= pi.pad.w / 2 + tr.width / 2 + 0.2 && Math.abs(end.y - pi.wc.y) <= pi.pad.h / 2 + tr.width / 2 + 0.2) {
              touch.push(pi)
              break
            }
          }
        }
        if (tr.net) {
          for (const pi of touch) {
            if (!pi.pad.net) {
              if (!padHasAction.has(pi.pad.id)) {
                padHasAction.add(pi.pad.id)
                actions.push({ type: 'set-net', target: 'pad', id: pi.pad.id, net: tr.net })
              }
            } else if (pi.pad.net !== tr.net) {
              conflicts.push(tr.id + ' (' + tr.net + ') 端点落在 ' + pi.label + '（net ' + pi.pad.net + '）上，未改动')
            }
          }
        } else {
          const nets = [...new Set(touch.filter((pi) => pi.pad.net && !padHasAction.has(pi.pad.id) || (pi.pad.net && padHasAction.has(pi.pad.id))).map((pi) => pi.pad.net as string))]
          const assigned = touch.map((pi) => padHasAction.has(pi.pad.id) ? (actions.find((a) => a.type === 'set-net' && a.id === pi.pad.id) as { net?: string } | undefined)?.net ?? pi.pad.net : pi.pad.net).filter(Boolean) as string[]
          const uniq = [...new Set(assigned.length ? assigned : nets)]
          if (uniq.length === 1) {
            actions.push({ type: 'set-net', target: 'trace', id: tr.id, net: uniq[0] })
            traceNetOverride.set(tr.id, uniq[0])
          }
        }
      }
      // vias follow trace net when sitting on a trace
      for (const v of doc.vias) {
        if (v.net) continue
        let found: string | null = null
        for (const tr of doc.traces) {
          const net = traceNetOverride.get(tr.id) ?? tr.net
          if (!net) continue
          let hit = false
          for (let i = 0; i < tr.points.length - 1; i++) {
            if (pointToSegDist({ x: v.x, y: v.y }, tr.points[i], tr.points[i + 1]) <= tr.width / 2 + v.diameter / 2) { hit = true; break }
          }
          if (hit) { found = net; break }
        }
        if (found) actions.push({ type: 'set-net', target: 'via', id: v.id, net: found })
      }
      if (actions.length === 0) {
        const out = { ok: true, applied: [], conflicts, note: '没有需要补全的网络' }
        return { text: JSON.stringify(out), data: out }
      }
      const r = host.applyActions(actions)
      const out = { ok: r.errors.length === 0, applied: r.applied, errors: r.errors, conflicts, count: actions.length }
      return { text: JSON.stringify(out), data: out }
    }
    case 'move_trace': {
      const tr = doc.traces.find((t) => t.id === String(args.traceId ?? ''))
      if (!tr) return { text: '找不到走线 ' + String(args.traceId ?? '') }
      const dx = Number(args.dx) || 0, dy = Number(args.dy) || 0
      const pts = tr.points.map((p) => ({ x: num(p.x + dx), y: num(p.y + dy) }))
      const r = host.applyActions([{ type: 'set-trace-points', id: tr.id, points: pts }])
      return { text: JSON.stringify({ ok: r.errors.length === 0, applied: r.applied, errors: r.errors }), data: r }
    }
    case 'set_trace_points': {
      const points = Array.isArray(args.points) ? (args.points as Point[]) : []
      const r = host.applyActions([{ type: 'set-trace-points', id: String(args.traceId ?? ''), points }])
      return { text: JSON.stringify({ ok: r.errors.length === 0, applied: r.applied, errors: r.errors }), data: r }
    }
    case 'run_design_tests': {
      const report = awaitTests(host)
      return { text: JSON.stringify(report), data: report }
    }
    case 'search_library': {
      const res = searchLibrary(host, String(args.query ?? ''))
      return { text: JSON.stringify({ results: res }), data: res }
    }
    case 'place_component': {
      const lib = host.listLibrary().find((c) => c.id === String(args.libraryId ?? ''))
      if (!lib) return { text: '放置失败：元件库没有 ' + String(args.libraryId ?? '') + '，请先用 search_library 查 libraryId' }
      const ref = args.ref && String(args.ref).trim() ? String(args.ref).trim() : nextRef(host, lib.refPrefix)
      const act: AgentAction = {
        type: 'place-footprint', libraryId: lib.id,
        x: Number(args.x) || 0, y: Number(args.y) || 0,
        rotation: typeof args.rotation === 'number' ? args.rotation : 0,
        ref
      }
      const r = host.applyActions([act])
      const out = { ok: r.errors.length === 0, ref, libraryId: lib.id, applied: r.applied, errors: r.errors }
      return { text: JSON.stringify(out), data: out }
    }
    case 'move_component': {
      const fp = findFootprintByRef(host, String(args.ref ?? ''))
      if (!fp) return { text: '移动失败：找不到元件 ' + String(args.ref ?? '') }
      const r = host.applyActions([{ type: 'move-footprint', id: fp.id, x: Number(args.x) || 0, y: Number(args.y) || 0 }])
      return { text: JSON.stringify({ ok: r.errors.length === 0, applied: r.applied, errors: r.errors }), data: r }
    }
    case 'rotate_component': {
      const fp = findFootprintByRef(host, String(args.ref ?? ''))
      if (!fp) return { text: '旋转失败：找不到元件 ' + String(args.ref ?? '') }
      const delta = typeof args.delta === 'number' ? args.delta : 90
      const r = host.applyActions([{ type: 'rotate-footprint', id: fp.id, delta }])
      return { text: JSON.stringify({ ok: r.errors.length === 0, applied: r.applied, errors: r.errors }), data: r }
    }
    case 'add_trace': {
      const points = Array.isArray(args.points) ? (args.points as Point[]) : []
      const r = host.applyActions([{
        type: 'add-trace',
        net: typeof args.net === 'string' ? args.net : undefined,
        layer: typeof args.layer === 'string' && args.layer.trim() ? args.layer.trim() : 'top',
        width: typeof args.width === 'number' ? args.width : undefined,
        points
      }])
      return { text: JSON.stringify({ ok: r.errors.length === 0, applied: r.applied, errors: r.errors }), data: r }
    }
    case 'add_via': {
      const r = host.applyActions([{ type: 'add-via', x: Number(args.x) || 0, y: Number(args.y) || 0, net: typeof args.net === 'string' ? args.net : undefined }])
      return { text: JSON.stringify({ ok: r.errors.length === 0, applied: r.applied, errors: r.errors }), data: r }
    }
    case 'delete_objects': {
      const targets = Array.isArray(args.targets) ? (args.targets as string[]) : []
      const ctx = host.getContext()
      const ids = new Set<string>()
      const notes: string[] = []
      for (const tRaw of targets) {
        const t = String(tRaw).trim()
        if (!t) continue
        if (t === 'selected') {
          for (const id of ctx.selection) ids.add(id)
          continue
        }
        if (t === 'dangling-traces') {
          const rep = awaitTests(host)
          for (const f of rep.findings) {
            if (f.message.includes('悬空')) {
              for (const id of f.ids) if (doc.traces.some((tr) => tr.id === id)) ids.add(id)
            }
          }
          continue
        }
        const fp = findFootprintByRef(host, t)
        if (fp) { ids.add(fp.id); continue }
        if (doc.traces.some((tr) => tr.id === t)) { ids.add(t); continue }
        if (doc.vias.some((v) => v.id === t)) { ids.add(t); continue }
        const byNet = doc.traces.filter((tr) => tr.net === t).map((tr) => tr.id)
        if (byNet.length > 0) { for (const id of byNet) ids.add(id); continue }
        notes.push('找不到对象 ' + t)
      }
      if (ids.size === 0) return { text: JSON.stringify({ ok: false, deleted: 0, notes }) }
      const r = host.applyActions([{ type: 'delete', ids: [...ids] }])
      const out = { ok: r.errors.length === 0, deleted: ids.size, applied: r.applied, errors: r.errors, notes }
      return { text: JSON.stringify(out), data: out }
    }
    case 'zoom_to': {
      const pts: Point[] = []
      const refs = Array.isArray(args.refs) ? (args.refs as string[]) : []
      for (const r of refs) {
        const fp = findFootprintByRef(host, r)
        if (fp) {
          const f = doc.footprints.find((x) => x.id === fp.id)
          if (f) {
            pts.push({ x: f.x, y: f.y })
            for (const p of f.pads) pts.push({ x: f.x + p.x, y: f.y + p.y })
          }
          continue
        }
        const tr = doc.traces.find((t) => t.id === r || t.net === r)
        if (tr) pts.push(...tr.points)
        const via = doc.vias.find((v) => v.id === r)
        if (via) pts.push({ x: via.x, y: via.y })
      }
      if (args.all) {
        for (const f of doc.footprints) pts.push({ x: f.x, y: f.y })
        for (const t of doc.traces) pts.push(...t.points)
        for (const v of doc.vias) pts.push({ x: v.x, y: v.y })
      }
      if (Array.isArray(args.points)) for (const p of args.points as Point[]) pts.push(p)
      if (pts.length === 0) return { text: '没有可定位的点' }
      host.zoomTo(pts)
      return { text: '已把视图定位到 ' + pts.length + ' 个点' }
    }
    case 'set_trace_point': {
      const r = host.applyActions([{
        type: 'set-trace-point', id: String(args.traceId ?? ''), index: Number(args.index) || 0,
        point: { x: Number(args.x) || 0, y: Number(args.y) || 0 }
      }])
      return { text: JSON.stringify({ ok: r.errors.length === 0, applied: r.applied, errors: r.errors }), data: r }
    }
    default:
      return { text: '未知工具 ' + name }
  }
}

// 同步获取测试报告（run_design_tests / delete dangling-traces 共用）：
// host.runTests 是 async，但 DRC 本身是同步纯函数，这里直接用 doc 计算。
import { runDrc } from './drc'
function awaitTests(host: IAgentHost): AgentTestReport {
  return runDrc(host.getContext().doc)
}