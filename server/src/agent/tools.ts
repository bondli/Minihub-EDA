// 用途：服务端 EDA/PCB 工具集（pi-agent-core AgentTool），所有工具在 BoardSession 工作副本上执行。
import type { AgentTool } from '@earendil-works/pi-agent-core'
import type { AgentTestReport, CopperRegion, LibraryComponent, LibraryPadSpec, Point } from '../domain/pcb/types.js'
import { layerLabel, layersOf, nextNet, num, padWorldPosition, stackOf, uid } from '../domain/pcb/geo.js'
import {
  addTrace,
  addVia,
  autoAssignNets,
  deleteIds,
  duplicateComponent,
  instantiateFootprint,
  moveTrace,
  nextRef,
  placeArray,
  setLayerStack,
  setNetTargets,
  setOutline,
  setRules,
  setTracePoint,
  setTracePoints
} from '../domain/pcb/actions.js'
import { runDrc } from '../domain/pcb/drc.js'
import { findSkill, skillsIndexText } from './skills.js'
import type { BoardSession } from './boardSession.js'

type Args = Record<string, any>
type Handler = (args: Args) => unknown | Promise<unknown>

export interface ToolEntry {
  name: string
  label: string
  write: boolean
  uiOnly: boolean
  tool: AgentTool<any>
}

const MAX_TEXT = 14_000

function str(v: unknown, name: string, required = false): string {
  if (v === undefined || v === null || v === '') {
    if (required) throw new Error(`缺少参数 ${name}`)
    return ''
  }
  if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`参数 ${name} 必须是字符串`)
  return String(v)
}

function numArg(v: unknown, name: string, required = false): number | undefined {
  if (v === undefined || v === null) {
    if (required) throw new Error(`缺少参数 ${name}`)
    return undefined
  }
  const n = Number(v)
  if (!Number.isFinite(n)) throw new Error(`参数 ${name} 必须是数字`)
  return n
}

function finitePoint(p: unknown, name: string): Point {
  if (!p || typeof p !== 'object') throw new Error(`${name} 必须是 {x, y}`)
  const o = p as Record<string, unknown>
  const x = Number(o.x)
  const y = Number(o.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`${name} 坐标必须是数字`)
  return { x, y }
}

function makeEntry(
  name: string,
  label: string,
  description: string,
  parameters: Record<string, unknown>,
  handler: Handler,
  opts: { write?: boolean; uiOnly?: boolean } = {}
): ToolEntry {
  const tool: AgentTool<any> = {
    name,
    label,
    description,
    parameters,
    executionMode: 'sequential',
    execute: async (_toolCallId, rawParams) => {
      try {
        const args = (rawParams && typeof rawParams === 'object' ? rawParams : {}) as Args
        const result = await handler(args)
        const text = JSON.stringify(result) ?? 'null'
        const ok = !(result && typeof result === 'object' && (result as { ok?: unknown }).ok === false)
        return {
          content: [{ type: 'text', text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + '...(已截断)' : text }],
          details: result as any,
          ...(ok ? {} : { isError: true })
        }
      } catch (e) {
        const err = { ok: false, error: e instanceof Error ? e.message : String(e) }
        return { content: [{ type: 'text', text: JSON.stringify(err) }], details: err, isError: true }
      }
    }
  }
  return { name, label, write: Boolean(opts.write), uiOnly: Boolean(opts.uiOnly), tool }
}

export function buildTools(session: BoardSession): ToolEntry[] {
  const entries: ToolEntry[] = []
  const add = (e: ToolEntry): void => {
    entries.push(e)
  }

  // ---------- 读取类 ----------
  add(
    makeEntry(
      'get_board_summary',
      '读取板概况',
      '读取当前 PCB 的板框、层栈、规则、元件/走线/过孔数量、网络列表与当前选中。修改前先调用。',
      { type: 'object', properties: {}, additionalProperties: false },
      () => ({ ok: true, ...session.summary() })
    )
  )

  add(
    makeEntry(
      'list_components',
      '列出元件',
      '列出 PCB 上的元件（位号、型号、坐标、旋转、焊盘及网络），可按位号/型号过滤并分页。',
      {
        type: 'object',
        properties: {
          query: { type: 'string', description: '按位号/型号/库ID模糊过滤' },
          limit: { type: 'number', description: '返回数量上限，默认 50，最大 200' },
          offset: { type: 'number', description: '偏移量，默认 0' }
        }
      },
      (a) => {
        const q = str(a.query, 'query').toLowerCase()
        const limit = Math.max(1, Math.min(200, Math.trunc(numArg(a.limit, 'limit') ?? 50)))
        const offset = Math.max(0, Math.trunc(numArg(a.offset, 'offset') ?? 0))
        const all = session.doc.footprints.filter((f) => {
          if (!q) return true
          return `${f.ref} ${f.value} ${f.libraryId || ''} ${f.id}`.toLowerCase().includes(q)
        })
        const items = all.slice(offset, offset + limit).map((f) => ({
          id: f.id,
          ref: f.ref,
          value: f.value,
          libraryId: f.libraryId,
          x: f.x,
          y: f.y,
          rotation: f.rotation,
          pads: f.pads.map((p) => {
            const wc = padWorldPosition(f, p)
            return { pin: p.pin, net: p.net || '', x: num(wc.x), y: num(wc.y), w: p.w, h: p.h }
          })
        }))
        return { ok: true, total: all.length, offset, limit, components: items }
      }
    )
  )

  add(
    makeEntry(
      'get_component',
      '读取元件详情',
      '按位号或 id 读取单个元件的完整信息（含焊盘引脚、网络、世界坐标、封装尺寸）。',
      { type: 'object', properties: { ref: { type: 'string', description: '位号（如 R1）或元件 id' } }, required: ['ref'] },
      (a) => {
        const key = str(a.ref, 'ref', true)
        const f = session.doc.footprints.find((fp) => fp.ref.toLowerCase() === key.toLowerCase() || fp.id === key)
        if (!f) return { ok: false, error: `找不到元件 ${key}` }
        return {
          ok: true,
          id: f.id,
          ref: f.ref,
          value: f.value,
          libraryId: f.libraryId,
          x: f.x,
          y: f.y,
          rotation: f.rotation,
          pads: f.pads.map((p) => {
            const wc = padWorldPosition(f, p)
            return { pin: p.pin, net: p.net || '', shape: p.shape, x: num(wc.x), y: num(wc.y), w: p.w, h: p.h, drill: p.drill }
          }),
          silkscreen: f.silkscreen
        }
      }
    )
  )

  add(
    makeEntry(
      'list_traces',
      '列出走线',
      '列出当前 PCB 的走线（含网络、层、线宽、路径点），可按网络/层过滤。',
      {
        type: 'object',
        properties: {
          net: { type: 'string', description: '按网络过滤' },
          layer: { type: 'string', description: '按层过滤（top/bottom/innerN）' },
          limit: { type: 'number', description: '上限，默认 80，最大 300' }
        }
      },
      (a) => {
        const net = str(a.net, 'net')
        const layer = str(a.layer, 'layer')
        const limit = Math.max(1, Math.min(300, Math.trunc(numArg(a.limit, 'limit') ?? 80)))
        const all = session.doc.traces.filter((t) => (!net || t.net === net) && (!layer || t.layer === layer))
        return {
          ok: true,
          total: all.length,
          traces: all.slice(0, limit).map((t) => ({ id: t.id, net: t.net, layer: t.layer, width: t.width, points: t.points.map((p) => ({ x: p.x, y: p.y })) }))
        }
      }
    )
  )

  add(
    makeEntry(
      'list_vias',
      '列出过孔',
      '列出所有过孔（id、网络、坐标、钻孔/外径），可按网络过滤。',
      { type: 'object', properties: { net: { type: 'string', description: '按网络过滤' } } },
      (a) => {
        const net = str(a.net, 'net')
        const all = session.doc.vias.filter((v) => !net || v.net === net)
        return { ok: true, total: all.length, vias: all.map((v) => ({ id: v.id, net: v.net, x: v.x, y: v.y, drill: v.drill, diameter: v.diameter })) }
      }
    )
  )

  add(
    makeEntry(
      'list_nets',
      '列出网络',
      '汇总所有网络及其焊盘、走线、过孔数量，用于检查连接关系。',
      { type: 'object', properties: {} },
      () => {
        const map = new Map<string, { pads: string[]; traces: string[]; vias: string[] }>()
        const get = (n: string): { pads: string[]; traces: string[]; vias: string[] } => {
          let e = map.get(n)
          if (!e) {
            e = { pads: [], traces: [], vias: [] }
            map.set(n, e)
          }
          return e
        }
        for (const f of session.doc.footprints) {
          for (const p of f.pads) if (p.net) get(p.net).pads.push(`${f.ref}.${p.pin ?? ''}`)
        }
        for (const t of session.doc.traces) if (t.net) get(t.net).traces.push(t.id)
        for (const v of session.doc.vias) if (v.net) get(v.net).vias.push(v.id)
        return {
          ok: true,
          nets: [...map.entries()].map(([net, v]) => ({ net, pads: v.pads.length, traces: v.traces.length, vias: v.vias.length, padList: v.pads.slice(0, 80) }))
        }
      }
    )
  )

  add(
    makeEntry(
      'run_design_tests',
      '运行 DRC 检查',
      '运行设计检查：板框缺失、焊盘/走线是否在板外、走线悬空、线宽、间距、未标网络等。返回 findings 列表。',
      { type: 'object', properties: {} },
      () => {
        const report: AgentTestReport = runDrc(session.doc)
        return {
          ok: true,
          passed: report.ok,
          findings: report.findings,
          counts: {
            error: report.findings.filter((f) => f.severity === 'error').length,
            warn: report.findings.filter((f) => f.severity === 'warn').length,
            info: report.findings.filter((f) => f.severity === 'info').length
          }
        }
      }
    )
  )

  add(
    makeEntry(
      'search_library',
      '搜索元件库',
      '搜索内置元件库与用户自定义元件。返回 id、名称、类别、默认值、封装焊盘数等。',
      {
        type: 'object',
        properties: {
          query: { type: 'string', description: '关键词（中文/英文/封装/参数）' },
          category: { type: 'string', description: '类别过滤' },
          limit: { type: 'number', description: '返回数量，默认 12，最大 50' }
        }
      },
      (a) => {
        const list = session.librarySearch(str(a.query, 'query'), str(a.category, 'category'), Math.trunc(numArg(a.limit, 'limit') ?? 12))
        return {
          ok: true,
          total: list.length,
          components: list.map((c) => ({
            id: c.id,
            name: c.name,
            category: c.category,
            value: c.value,
            refPrefix: c.refPrefix,
            footprint: c.footprint?.name,
            padCount: c.footprint?.pads?.length ?? 0,
            tags: c.tags,
            params: c.params
          }))
        }
      }
    )
  )

  add(
    makeEntry(
      'get_library_component',
      '读取库元件详情',
      '读取元件库中某个元件的完整封装焊盘定义，放置前确认引脚编号与尺寸。',
      { type: 'object', properties: { id: { type: 'string', description: '元件库 id' } }, required: ['id'] },
      (a) => {
        const c = session.libraryGet(str(a.id, 'id', true))
        if (!c) return { ok: false, error: `元件库中找不到 ${str(a.id, 'id')}` }
        return { ok: true, component: c }
      }
    )
  )

  add(
    makeEntry(
      'list_layers',
      '列出层栈',
      '列出当前层栈、各层走线与铜区数量，以及默认层宽规则。',
      { type: 'object', properties: {} },
      () => {
        const layers = layersOf(session.doc)
        return {
          ok: true,
          activeLayer: session.ui.activeLayer,
          layers: layers.map((id) => ({
            id,
            label: layerLabel(id),
            traces: session.doc.traces.filter((t) => t.layer === id).length,
            copperRegions: (session.doc.copper?.[id] || []).length
          }))
        }
      }
    )
  )

  add(
    makeEntry(
      'list_copper',
      '列出铺铜区',
      '列出铺铜区域（层、形状、网络、边界点）。',
      { type: 'object', properties: { layer: { type: 'string', description: '按层过滤' } } },
      (a) => {
        const layer = str(a.layer, 'layer')
        const out: Record<string, unknown>[] = []
        for (const [l, arr] of Object.entries(session.doc.copper || {})) {
          if (layer && l !== layer) continue
          for (const r of arr || []) out.push({ ...r, layer: l })
        }
        return { ok: true, total: out.length, regions: out }
      }
    )
  )

  add(
    makeEntry(
      'get_design_rules',
      '读取设计规则',
      '读取当前 PCB 的设计规则（默认线宽、间距、过孔钻孔/外径）。',
      { type: 'object', properties: {} },
      () => ({ ok: true, rules: session.doc.rules })
    )
  )

  add(
    makeEntry(
      'get_net_connectivity',
      '检查网络连通性',
      '查看某个网络的焊盘/走线/过孔数量，并粗略判断哪些焊盘尚无走线端点连接。',
      { type: 'object', properties: { net: { type: 'string', description: '网络名' } }, required: ['net'] },
      (a) => {
        const net = str(a.net, 'net', true)
        const pads: { ref: string; pin: string; x: number; y: number }[] = []
        for (const f of session.doc.footprints) {
          for (const p of f.pads) {
            if (p.net !== net) continue
            const wc = padWorldPosition(f, p)
            pads.push({ ref: f.ref, pin: String(p.pin ?? ''), x: num(wc.x), y: num(wc.y) })
          }
        }
        const traces = session.doc.traces.filter((t) => t.net === net)
        const vias = session.doc.vias.filter((v) => v.net === net)
        const endpoints: Point[] = []
        for (const t of traces) {
          if (t.points[0]) endpoints.push(t.points[0])
          if (t.points[t.points.length - 1]) endpoints.push(t.points[t.points.length - 1])
        }
        const unconnected = pads.filter((pad) => {
          const nearVia = vias.some((v) => Math.hypot(v.x - pad.x, v.y - pad.y) <= 1.2)
          const nearEnd = endpoints.some((e) => Math.abs(e.x - pad.x) <= 1.2 && Math.abs(e.y - pad.y) <= 1.2)
          return !nearVia && !nearEnd
        })
        return {
          ok: true,
          net,
          pads: pads.length,
          traces: traces.length,
          vias: vias.length,
          unconnectedPads: unconnected.slice(0, 80),
          note: '粗略检查：焊盘 1.2mm 内无走线端点或过孔即视为未连接，仅作参考'
        }
      }
    )
  )

  add(
    makeEntry(
      'list_skills',
      '列出可用 Skills',
      '列出服务端内置的 EDA Skills（名称与描述），可按需用 load_skill 获取完整流程。',
      { type: 'object', properties: {} },
      () => ({ ok: true, index: skillsIndexText() || '（无可用 skills）' })
    )
  )

  add(
    makeEntry(
      'load_skill',
      '加载 Skill 流程',
      '按名称加载某个 EDA Skill 的完整步骤/规范正文。',
      { type: 'object', properties: { name: { type: 'string', description: 'Skill 名称，如 new-board-bringup' } }, required: ['name'] },
      (a) => {
        const s = findSkill(str(a.name, 'name', true))
        if (!s) return { ok: false, error: `找不到 Skill ${str(a.name, 'name')}` }
        return { ok: true, name: s.name, description: s.description, body: s.body }
      }
    )
  )

  // ---------- 写操作 ----------
  add(
    makeEntry(
      'set_net_targets',
      '标注网络',
      '把若干目标（焊盘 R1.1、元件 R1、走线 trace:<id>、过孔 via:<id>、整网 net:<old>）统一改为某个网络名。',
      {
        type: 'object',
        properties: {
          targets: { type: 'array', items: { type: 'string' }, description: '目标列表，如 ["R1.1","C1.2"] 或 ["net:N1"]' },
          net: { type: 'string', description: '目标网络名，如 GND / VCC / N1' }
        },
        required: ['targets', 'net']
      },
      (a) => {
        const targets = Array.isArray(a.targets) ? a.targets.map((x: unknown) => String(x)).filter(Boolean) : []
        const net = str(a.net, 'net', true).trim()
        if (!targets.length) return { ok: false, error: 'targets 不能为空' }
        if (targets.length > 200) return { ok: false, error: '单次最多标注 200 个目标' }
        const r = setNetTargets(session.doc, targets, net)
        if (r.changed > 0) session.markChanged()
        return { ok: r.missing.length === targets.length ? false : true, changed: r.changed, missing: r.missing, net, error: r.changed === 0 ? '没有匹配到任何目标' : undefined }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'auto_assign_nets',
      '自动补全网络',
      '根据走线端点与焊盘/过孔的接触关系，自动把已标注的网络补齐到未标注的焊盘/走线/过孔。',
      { type: 'object', properties: {} },
      () => {
        const r = autoAssignNets(session.doc)
        if (r.changed > 0) session.markChanged()
        return { ok: true, changed: r.changed, details: r.details }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'add_trace',
      '添加走线',
      '添加一条走线（至少 2 个点）。可指定 net/layer/width，不指定 net 会自动分配新网络。',
      {
        type: 'object',
        properties: {
          points: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] }, description: '路径点数组 [{x,y},...]' },
          net: { type: 'string', description: '网络名' },
          layer: { type: 'string', description: '层：top/bottom/innerN，默认 top' },
          width: { type: 'number', description: '线宽 mm，默认取设计规则' }
        },
        required: ['points']
      },
      (a) => {
        if (!Array.isArray(a.points)) return { ok: false, error: 'points 必须是数组' }
        const pts = a.points.slice(0, 500).map((p: unknown, i: number) => finitePoint(p, `points[${i}]`))
        const r = addTrace(session.doc, pts, {
          net: str(a.net, 'net') || undefined,
          layer: str(a.layer, 'layer') || undefined,
          width: numArg(a.width, 'width')
        })
        if (r.ok) session.markChanged()
        return r.ok ? { ok: true, trace: r.trace } : r
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'add_via',
      '添加过孔',
      '在指定坐标添加过孔，可指定网络、钻孔与直径。',
      {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          net: { type: 'string' },
          drill: { type: 'number' },
          diameter: { type: 'number' }
        },
        required: ['x', 'y']
      },
      (a) => {
        const x = numArg(a.x, 'x', true) as number
        const y = numArg(a.y, 'y', true) as number
        const v = addVia(session.doc, x, y, {
          net: str(a.net, 'net') || undefined,
          drill: numArg(a.drill, 'drill'),
          diameter: numArg(a.diameter, 'diameter')
        })
        session.markChanged()
        return { ok: true, via: v }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'move_trace',
      '平移走线',
      '把一条走线的所有点整体平移 (dx, dy) mm。',
      { type: 'object', properties: { id: { type: 'string' }, dx: { type: 'number' }, dy: { type: 'number' } }, required: ['id', 'dx', 'dy'] },
      (a) => {
        const id = str(a.id, 'id', true)
        const ok = moveTrace(session.doc, id, numArg(a.dx, 'dx', true) as number, numArg(a.dy, 'dy', true) as number)
        if (!ok) return { ok: false, error: `找不到走线 ${id}` }
        session.markChanged()
        return { ok: true, moved: id }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'set_trace_points',
      '设置整条走线路径',
      '用新的路径点数组（至少 2 点）替换走线路径。',
      { type: 'object', properties: { id: { type: 'string' }, points: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } } } }, required: ['id', 'points'] },
      (a) => {
        const id = str(a.id, 'id', true)
        if (!Array.isArray(a.points) || a.points.length < 2) return { ok: false, error: 'points 至少需要 2 个点' }
        const pts = a.points.slice(0, 500).map((p: unknown, i: number) => finitePoint(p, `points[${i}]`))
        const ok = setTracePoints(session.doc, id, pts)
        if (!ok) return { ok: false, error: `找不到走线 ${id}` }
        session.markChanged()
        return { ok: true, id, points: pts.length }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'set_trace_point',
      '修改走线单个路径点',
      '修改走线路径中第 index 个点（index 从 1 开始，0 是起点不可改；终点可改）。',
      { type: 'object', properties: { id: { type: 'string' }, index: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['id', 'index', 'x', 'y'] },
      (a) => {
        const id = str(a.id, 'id', true)
        const index = Math.trunc(numArg(a.index, 'index', true) as number)
        const x = numArg(a.x, 'x', true) as number
        const y = numArg(a.y, 'y', true) as number
        const ok = setTracePoint(session.doc, id, index, { x, y })
        if (!ok) return { ok: false, error: `找不到走线 ${id} 或 index 越界` }
        session.markChanged()
        return { ok: true, id, index, x, y }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'place_component',
      '放置元件',
      '从元件库放置元件到指定坐标；ref 不填则自动递增位号，rotation 为角度（默认 0）。',
      {
        type: 'object',
        properties: {
          lib: { type: 'string', description: '元件库 id' },
          x: { type: 'number' },
          y: { type: 'number' },
          ref: { type: 'string', description: '位号，如 R1；不填自动生成' },
          rotation: { type: 'number', description: '旋转角度（度）' }
        },
        required: ['lib', 'x', 'y']
      },
      (a) => {
        const libId = str(a.lib, 'lib', true)
        const lib = session.libraryGet(libId)
        if (!lib) return { ok: false, error: `元件库中找不到 ${libId}，请先 search_library` }
        const x = numArg(a.x, 'x', true) as number
        const y = numArg(a.y, 'y', true) as number
        const rotation = numArg(a.rotation, 'rotation') ?? 0
        let ref = str(a.ref, 'ref').trim()
        if (ref && session.doc.footprints.some((f) => f.ref.toLowerCase() === ref.toLowerCase())) {
          return { ok: false, error: `位号 ${ref} 已存在` }
        }
        if (!ref) ref = nextRef(session.doc, lib.refPrefix || 'U')
        const fp = instantiateFootprint(lib, x, y, rotation, ref)
        session.doc.footprints.push(fp)
        session.markChanged()
        return { ok: true, component: { id: fp.id, ref: fp.ref, value: fp.value, x: fp.x, y: fp.y, rotation: fp.rotation, pads: fp.pads.map((p) => ({ pin: p.pin, x: num(p.x), y: num(p.y) })) } }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'move_component',
      '移动元件',
      '把元件移动到绝对坐标 (x, y) mm。',
      { type: 'object', properties: { ref: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['ref', 'x', 'y'] },
      (a) => {
        const key = str(a.ref, 'ref', true)
        const fp = session.doc.footprints.find((f) => f.ref.toLowerCase() === key.toLowerCase() || f.id === key)
        if (!fp) return { ok: false, error: `找不到元件 ${key}` }
        fp.x = numArg(a.x, 'x', true) as number
        fp.y = numArg(a.y, 'y', true) as number
        session.markChanged()
        return { ok: true, ref: fp.ref, x: fp.x, y: fp.y }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'rotate_component',
      '旋转元件',
      '设置元件的旋转角度（度，逆时针）。',
      { type: 'object', properties: { ref: { type: 'string' }, rotation: { type: 'number' }, delta: { type: 'number' } }, required: ['ref'] },
      (a) => {
        const key = str(a.ref, 'ref', true)
        const fp = session.doc.footprints.find((f) => f.ref.toLowerCase() === key.toLowerCase() || f.id === key)
        if (!fp) return { ok: false, error: `找不到元件 ${key}` }
        const rot = numArg(a.rotation, 'rotation')
        const delta = numArg(a.delta, 'delta')
        if (rot === undefined && delta === undefined) return { ok: false, error: '需要提供 rotation 或 delta' }
        fp.rotation = rot !== undefined ? rot : fp.rotation + (delta as number)
        session.markChanged()
        return { ok: true, ref: fp.ref, rotation: fp.rotation }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'delete_objects',
      '删除对象',
      '按 id 或引用删除对象：元件位号/id、走线 id、过孔 id、铺铜 id、板框 outline:<index>、整网 net:<name>；也支持 targets=["dangling-traces"] 清理悬空走线。必须提供非空 targets。',
      {
        type: 'object',
        properties: {
          targets: { type: 'array', items: { type: 'string' }, description: '要删除的目标，如 ["R3","trace:t-123","outline:0"]' }
        },
        required: ['targets']
      },
      (a) => {
        const targets: string[] = Array.isArray(a.targets) ? a.targets.map((x: unknown) => String(x).trim()).filter(Boolean) : []
        if (!targets.length) return { ok: false, error: 'targets 不能为空；请明确指定要删除的对象' }
        if (targets.length > 200) return { ok: false, error: '单次最多删除 200 个目标' }
        const ids: string[] = []
        let dangling = false
        for (const t of targets) {
          if (t === 'dangling-traces') {
            dangling = true
            continue
          }
          if (t.startsWith('net:')) {
            const net = t.slice(4)
            for (const tr of session.doc.traces) if (tr.net === net) ids.push(tr.id)
            for (const v of session.doc.vias) if (v.net === net) ids.push(v.id)
            for (const f of session.doc.footprints) for (const p of f.pads) if (p.net === net) p.net = undefined
            continue
          }
          if (t.startsWith('outline:')) {
            ids.push(t)
            continue
          }
          const direct = t.replace(/^trace:/, '').replace(/^via:/, '')
          let hit = false
          for (const f of session.doc.footprints) {
            if (f.id === direct || f.ref.toLowerCase() === direct.toLowerCase()) {
              ids.push(f.id)
              hit = true
            }
          }
          for (const tr of session.doc.traces) {
            if (tr.id === direct) {
              ids.push(tr.id)
              hit = true
            }
          }
          for (const v of session.doc.vias) {
            if (v.id === direct) {
              ids.push(v.id)
              hit = true
            }
          }
          for (const arr of Object.values(session.doc.copper || {})) {
            for (const r of arr || []) {
              if (r.id === direct) {
                ids.push(r.id)
                hit = true
              }
            }
          }
          if (!hit && t !== direct) ids.push(t)
        }
        if (dangling) {
          for (const tr of session.doc.traces) {
            if (tr.points.length < 2) {
              ids.push(tr.id)
              continue
            }
            const connected = (p: Point): boolean => {
              for (const f of session.doc.footprints) {
                for (const pad of f.pads) {
                  const wc = padWorldPosition(f, pad)
                  if (Math.abs(p.x - wc.x) <= pad.w / 2 + 0.25 && Math.abs(p.y - wc.y) <= pad.h / 2 + 0.25) return true
                }
              }
              for (const v of session.doc.vias) if (Math.hypot(v.x - p.x, v.y - p.y) <= Math.max(v.diameter / 2, 0.1) + 0.1) return true
              for (const o of session.doc.traces) {
                if (o.id === tr.id) continue
                for (let i = 0; i < o.points.length - 1; i++) {
                  const aa = o.points[i]
                  const bb = o.points[i + 1]
                  const l2 = (bb.x - aa.x) ** 2 + (bb.y - aa.y) ** 2
                  let tt = l2 === 0 ? 0 : ((p.x - aa.x) * (bb.x - aa.x) + (p.y - aa.y) * (bb.y - aa.y)) / l2
                  tt = Math.max(0, Math.min(1, tt))
                  if (Math.hypot(p.x - (aa.x + tt * (bb.x - aa.x)), p.y - (aa.y + tt * (bb.y - aa.y))) <= o.width / 2 + 0.05) return true
                }
              }
              return false
            }
            if (!connected(tr.points[0]) || !connected(tr.points[tr.points.length - 1])) ids.push(tr.id)
          }
        }
        const unique = [...new Set(ids)]
        if (!unique.length) return { ok: false, error: '没有匹配到任何可删除对象' }
        const before = {
          footprints: session.doc.footprints.length,
          traces: session.doc.traces.length,
          vias: session.doc.vias.length,
          outline: session.doc.outline.length,
          copper: Object.values(session.doc.copper || {}).reduce((n, arr) => n + (arr || []).length, 0)
        }
        const beforeJson = JSON.stringify({
          outline: session.doc.outline,
          footprints: session.doc.footprints,
          traces: session.doc.traces,
          vias: session.doc.vias,
          copper: session.doc.copper
        })
        deleteIds(session.doc, unique)
        const afterJson = JSON.stringify({
          outline: session.doc.outline,
          footprints: session.doc.footprints,
          traces: session.doc.traces,
          vias: session.doc.vias,
          copper: session.doc.copper
        })
        const changed = beforeJson !== afterJson
        if (!changed) return { ok: false, error: '没有匹配到任何可删除对象' }
        session.markChanged()
        return {
          ok: true,
          deletedIds: unique.slice(0, 100),
          counts: {
            footprints: before.footprints - session.doc.footprints.length,
            traces: before.traces - session.doc.traces.length,
            vias: before.vias - session.doc.vias.length,
            outline: before.outline - session.doc.outline.length,
            copper: before.copper - Object.values(session.doc.copper || {}).reduce((n, arr) => n + (arr || []).length, 0)
          }
        }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'set_outline',
      '设置板框',
      '设置矩形板框（width/height，可选 x/y）或自定义多边形 points。',
      {
        type: 'object',
        properties: {
          width: { type: 'number', description: '矩形宽 mm' },
          height: { type: 'number', description: '矩形高 mm' },
          x: { type: 'number', description: '左下/左上原点 x，默认 0' },
          y: { type: 'number', description: '原点 y，默认 0' },
          points: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } }, description: '自定义多边形顶点（至少 3 个）' }
        }
      },
      (a) => {
        if (Array.isArray(a.points)) {
          if (a.points.length < 3 || a.points.length > 200) return { ok: false, error: '多边形顶点数需在 3-200 之间' }
          const pts = a.points.map((p: unknown, i: number) => finitePoint(p, `points[${i}]`))
          setOutline(session.doc, [pts])
          session.markChanged()
          return { ok: true, outline: 'polygon', points: pts.length }
        }
        const w = numArg(a.width, 'width', true) as number
        const h = numArg(a.height, 'height', true) as number
        if (!(w > 0) || !(h > 0)) return { ok: false, error: 'width/height 必须大于 0' }
        if (w > 2000 || h > 2000) return { ok: false, error: '板框尺寸过大（最大 2000mm）' }
        const x = numArg(a.x, 'x') ?? 0
        const y = numArg(a.y, 'y') ?? 0
        setOutline(session.doc, [[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]])
        session.markChanged()
        return { ok: true, outline: 'rect', width: w, height: h, x, y }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'set_layer_stack',
      '设置层栈',
      '设置铜层数量或层列表：count 为偶数 2-32，或 layers 数组（首 top、尾 bottom）。',
      {
        type: 'object',
        properties: {
          count: { type: 'number', description: '铜层数量（偶数 2-32）' },
          layers: { type: 'array', items: { type: 'string' }, description: '自定义层 id 列表' }
        }
      },
      (a) => {
        let layers: string[]
        if (Array.isArray(a.layers)) {
          layers = a.layers.map((x: unknown) => String(x).trim())
          if (layers.length < 2 || layers.length > 32 || layers.length % 2 !== 0) return { ok: false, error: '层数需为 2-32 的偶数' }
          if (layers[0] !== 'top' || layers[layers.length - 1] !== 'bottom') return { ok: false, error: '层列表必须以 top 开头、bottom 结尾' }
          if (new Set(layers).size !== layers.length) return { ok: false, error: '层 id 不能重复' }
        } else {
          const count = Math.trunc(numArg(a.count, 'count', true) as number)
          if (count < 2 || count > 32 || count % 2 !== 0) return { ok: false, error: 'count 需为 2-32 的偶数' }
          layers = stackOf(count)
        }
        setLayerStack(session.doc, layers)
        if (!layers.includes(session.ui.activeLayer)) session.ui.activeLayer = layers[0]
        session.markChanged()
        return { ok: true, layers }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'set_design_rules',
      '修改设计规则',
      '修改默认线宽、间距、过孔钻孔/外径（单位 mm，范围 0.05-20）。',
      {
        type: 'object',
        properties: {
          defaultTraceWidth: { type: 'number' },
          defaultClearance: { type: 'number' },
          defaultViaDrill: { type: 'number' },
          defaultViaDiameter: { type: 'number' }
        }
      },
      (a) => {
        const patch: Record<string, number> = {}
        for (const k of ['defaultTraceWidth', 'defaultClearance', 'defaultViaDrill', 'defaultViaDiameter']) {
          const v = numArg(a[k], k)
          if (v !== undefined) {
            if (v < 0.05 || v > 20) return { ok: false, error: `${k} 需在 0.05-20mm 之间` }
            patch[k] = v
          }
        }
        if (!Object.keys(patch).length) return { ok: false, error: '没有可修改的规则字段' }
        const rules = setRules(session.doc, patch)
        session.markChanged()
        return { ok: true, rules }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'add_copper_zone',
      '添加铺铜区',
      '在指定铜层添加矩形或矩形铺铜区（可指定网络与填充宽度）。',
      {
        type: 'object',
        properties: {
          layer: { type: 'string', description: '铜层，默认 top' },
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number' },
          h: { type: 'number' },
          points: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } }, description: '可选多边形' },
          net: { type: 'string' },
          width: { type: 'number' }
        }
      },
      (a) => {
        const layers = layersOf(session.doc)
        const layer = str(a.layer, 'layer') || 'top'
        if (!layers.includes(layer)) return { ok: false, error: `层 ${layer} 不存在（可用：${layers.join('/')}）` }
        let region: CopperRegion
        if (Array.isArray(a.points)) {
          if (a.points.length < 3 || a.points.length > 500) return { ok: false, error: '多边形顶点数需在 3-500 之间' }
          region = {
            id: uid('cz-'),
            layer,
            shape: 'polygon',
            points: a.points.map((p: unknown, i: number) => finitePoint(p, `points[${i}]`)),
            net: str(a.net, 'net') || undefined
          }
        } else {
          const x = numArg(a.x, 'x', true) as number
          const y = numArg(a.y, 'y', true) as number
          const w = numArg(a.w, 'w', true) as number
          const h = numArg(a.h, 'h', true) as number
          if (!(w > 0) || !(h > 0)) return { ok: false, error: 'w/h 必须大于 0' }
          region = {
            id: uid('cz-'),
            layer,
            shape: 'rect',
            x,
            y,
            w,
            h,
            points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }],
            net: str(a.net, 'net') || undefined
          }
        }
        session.doc.copper = session.doc.copper || {}
        session.doc.copper[layer] = session.doc.copper[layer] || []
        session.doc.copper[layer].push(region)
        session.markChanged()
        return { ok: true, region }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'delete_copper_zone',
      '删除铺铜区',
      '按区域 id 删除铺铜区。',
      { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      (a) => {
        const id = str(a.id, 'id', true)
        let removed = false
        for (const l of Object.keys(session.doc.copper || {})) {
          const before = (session.doc.copper[l] || []).length
          session.doc.copper[l] = (session.doc.copper[l] || []).filter((r) => r.id !== id)
          if (session.doc.copper[l].length !== before) removed = true
        }
        if (!removed) return { ok: false, error: `找不到铺铜区 ${id}` }
        session.markChanged()
        return { ok: true, deleted: id }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'rename_net',
      '重命名网络',
      '把整个网络 from 改名为 to（焊盘、走线、过孔、铺铜一起改）。',
      { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] },
      (a) => {
        const from = str(a.from, 'from', true)
        const to = str(a.to, 'to', true)
        if (from === to) return { ok: false, error: '新旧网络名相同' }
        const r = setNetTargets(session.doc, [`net:${from}`], to)
        if (r.changed > 0) session.markChanged()
        return r.changed > 0 ? { ok: true, from, to, changed: r.changed } : { ok: false, error: `网络中不存在 ${from}` }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'duplicate_component',
      '复制元件',
      '复制一个已有元件（保持封装与网络），新位号自动递增。',
      { type: 'object', properties: { ref: { type: 'string' }, dx: { type: 'number' }, dy: { type: 'number' } }, required: ['ref'] },
      (a) => {
        const r = duplicateComponent(session.doc, str(a.ref, 'ref', true), numArg(a.dx, 'dx') ?? 5, numArg(a.dy, 'dy') ?? 0)
        if (!r.ok) return r
        session.markChanged()
        return { ok: true, component: { id: r.fp.id, ref: r.fp.ref, value: r.fp.value, x: r.fp.x, y: r.fp.y, rotation: r.fp.rotation } }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'place_array',
      '阵列放置元件',
      '按行列与间距批量放置同一个库元件（如排针、去耦电容阵列），总数不超过 200。',
      {
        type: 'object',
        properties: {
          lib: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
          rows: { type: 'number' },
          cols: { type: 'number' },
          dx: { type: 'number', description: '列间距 mm' },
          dy: { type: 'number', description: '行间距 mm' },
          rotation: { type: 'number' }
        },
        required: ['lib', 'x', 'y', 'rows', 'cols', 'dx', 'dy']
      },
      (a) => {
        const lib = session.libraryGet(str(a.lib, 'lib', true))
        if (!lib) return { ok: false, error: `元件库中找不到 ${str(a.lib, 'lib')}` }
        const rows = Math.trunc(numArg(a.rows, 'rows', true) as number)
        const cols = Math.trunc(numArg(a.cols, 'cols', true) as number)
        const dx = numArg(a.dx, 'dx', true) as number
        const dy = numArg(a.dy, 'dy', true) as number
        if (rows < 1 || cols < 1 || rows * cols > 200) return { ok: false, error: 'rows/cols 必须 ≥1 且总数 ≤200' }
        if (Math.abs(dx) < 0.2 || Math.abs(dy) < 0.2) return { ok: false, error: 'dx/dy 间距过小（应 ≥0.2mm）' }
        const fps = placeArray(session.doc, lib, {
          x: numArg(a.x, 'x', true) as number,
          y: numArg(a.y, 'y', true) as number,
          rows,
          cols,
          dx,
          dy,
          rotation: numArg(a.rotation, 'rotation') ?? 0
        })
        session.markChanged()
        return { ok: true, count: fps.length, refs: fps.map((f) => f.ref) }
      },
      { write: true }
    )
  )

  add(
    makeEntry(
      'save_custom_footprint',
      '保存自定义封装',
      '把自定义元件封装保存到用户云端元件库；id 需为小写字母/数字/连字符，pads 至少一个（shape/x/y/w/h，可选 drill/pin）。',
      {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          value: { type: 'string' },
          refPrefix: { type: 'string' },
          category: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          params: { type: 'object' },
          pads: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                pin: { type: 'string' },
                shape: { type: 'string', enum: ['rect', 'circle', 'oval'] },
                x: { type: 'number' },
                y: { type: 'number' },
                w: { type: 'number' },
                h: { type: 'number' },
                drill: { type: 'number' }
              },
              required: ['x', 'y', 'w', 'h']
            }
          }
        },
        required: ['id', 'name', 'pads']
      },
      async (a) => {
        const id = str(a.id, 'id', true).trim().toLowerCase()
        if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(id)) return { ok: false, error: 'id 需为 2-48 位小写字母/数字/连字符，且以字母数字开头' }
        const name = str(a.name, 'name', true).slice(0, 80)
        if (!Array.isArray(a.pads) || a.pads.length < 1 || a.pads.length > 100) return { ok: false, error: 'pads 数量需在 1-100 之间' }
        const pads: LibraryPadSpec[] = []
        for (let i = 0; i < a.pads.length; i++) {
          const p = a.pads[i] as Record<string, unknown>
          const shape = p?.shape === 'circle' || p?.shape === 'oval' ? (p.shape as 'circle' | 'oval') : 'rect'
          const x = Number(p?.x)
          const y = Number(p?.y)
          const w = Number(p?.w)
          const h = Number(p?.h)
          if (![x, y, w, h].every(Number.isFinite)) return { ok: false, error: `pads[${i}] 坐标/尺寸必须是数字` }
          if (w <= 0 || h <= 0 || w > 50 || h > 50) return { ok: false, error: `pads[${i}] 尺寸需在 0-50mm 之间` }
          pads.push({ shape, x, y, w, h, drill: p.drill !== undefined ? Number(p.drill) : undefined, pin: p.pin !== undefined ? String(p.pin) : String(i + 1) })
        }
        const comp: LibraryComponent = {
          id,
          category: str(a.category, 'category') || '自定义',
          refPrefix: str(a.refPrefix, 'refPrefix') || 'U',
          name,
          value: str(a.value, 'value') || name,
          footprint: { name: id, pads, silkscreen: [] },
          params: a.params && typeof a.params === 'object' ? (a.params as Record<string, string>) : {},
          tags: Array.isArray(a.tags) ? a.tags.map((t: unknown) => String(t)).slice(0, 20) : []
        }
        await session.upsertCustomComponent(comp)
        return { ok: true, component: { id: comp.id, name: comp.name, pads: pads.length } }
      },
      { write: true }
    )
  )

  // ---------- UI 动作（由客户端执行） ----------
  add(
    makeEntry(
      'zoom_to',
      '缩放到位置',
      '让桌面端视图缩放到指定元件或坐标（不修改 PCB 数据）。',
      { type: 'object', properties: { ref: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } } },
      (a) => {
        let x = numArg(a.x, 'x')
        let y = numArg(a.y, 'y')
        const ref = str(a.ref, 'ref')
        if (ref) {
          const fp = session.doc.footprints.find((f) => f.ref.toLowerCase() === ref.toLowerCase())
          if (!fp) return { ok: false, error: `找不到元件 ${ref}` }
          x = fp.x
          y = fp.y
        }
        if (x === undefined || y === undefined) return { ok: false, error: '需要 ref 或 x/y 坐标' }
        const action = { type: 'zoom_to', x, y }
        session.pushAction(action)
        return { ok: true, action }
      },
      { write: true, uiOnly: true }
    )
  )

  add(
    makeEntry(
      'select_objects',
      '选中对象',
      '让桌面端选中一批元件/走线/过孔（不修改 PCB 数据）。',
      { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, description: '对象 id 或位号列表' } }, required: ['ids'] },
      (a) => {
        const ids = Array.isArray(a.ids) ? a.ids.map((x: unknown) => String(x)).filter(Boolean).slice(0, 200) : []
        if (!ids.length) return { ok: false, error: 'ids 不能为空' }
        session.ui.selection = ids
        const action = { type: 'select_objects', ids }
        session.pushAction(action)
        return { ok: true, action }
      },
      { write: true, uiOnly: true }
    )
  )

  add(
    makeEntry(
      'set_active_layer',
      '切换当前层',
      '让桌面端切换到指定铜层（如 top/bottom/inner1），不修改 PCB 数据。',
      { type: 'object', properties: { layer: { type: 'string' } }, required: ['layer'] },
      (a) => {
        const layer = str(a.layer, 'layer', true)
        const layers = layersOf(session.doc)
        if (!layers.includes(layer)) return { ok: false, error: `层 ${layer} 不存在（可用：${layers.join('/')}）` }
        session.ui.activeLayer = layer
        const action = { type: 'set_active_layer', layer }
        session.pushAction(action)
        return { ok: true, action }
      },
      { write: true, uiOnly: true }
    )
  )

  return entries
}

export function toolEntriesToAgentTools(entries: ToolEntry[]): AgentTool<any>[] {
  return entries.map((e) => e.tool)
}

/** 供测试/复用：创建空板的库组件（nano 占位） */
export function emptyBoardDoc(name = '未命名项目') {
  return {
    format: 'minihub-pcb' as const,
    version: 1,
    name,
    updatedAt: Date.now(),
    outline: [],
    layers: ['top', 'bottom'],
    copper: {},
    footprints: [],
    traces: [],
    vias: [],
    drills: [],
    rules: { defaultTraceWidth: 0.3, defaultClearance: 0.2, defaultViaDrill: 0.4, defaultViaDiameter: 0.8 }
  }
}

export { nextNet }
