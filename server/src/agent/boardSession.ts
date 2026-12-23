// 用途：单次 Agent run 的 PCB 工作副本、元件库、UI 动作与快照文本。
import type { AgentAction, AgentUiState, LibraryComponent, PcbDocument } from '../domain/pcb/types.js'
import { layersOf, num } from '../domain/pcb/geo.js'
import { boardSummary } from '../domain/pcb/drc.js'
import { LIBRARY } from '../domain/library/catalog.js'

export class BoardSession {
  readonly initialDoc: PcbDocument
  doc: PcbDocument
  library: LibraryComponent[]
  customLibrary: LibraryComponent[]
  private readonly onSaveLibrary?: (custom: LibraryComponent[]) => Promise<void>
  ui: AgentUiState
  actions: AgentAction[] = []
  mutated = false

  constructor(
    doc: PcbDocument,
    library: LibraryComponent[] = [],
    ui: AgentUiState = { activeLayer: 'top', grid: 0.5 },
    onSaveLibrary?: (custom: LibraryComponent[]) => Promise<void>
  ) {
    this.initialDoc = JSON.parse(JSON.stringify(doc)) as PcbDocument
    this.doc = doc
    this.customLibrary = library.map((c) => JSON.parse(JSON.stringify(c)) as LibraryComponent)
    this.onSaveLibrary = onSaveLibrary
    this.ui = { activeLayer: ui.activeLayer || layersOf(doc)[0] || 'top', grid: ui.grid ?? 0.5, mode: ui.mode, selection: ui.selection || [] }
    this.library = this.mergeLibrary(this.customLibrary)
  }

  private mergeLibrary(custom: LibraryComponent[]): LibraryComponent[] {
    const seen = new Set<string>()
    const merged: LibraryComponent[] = []
    for (const c of [...custom, ...LIBRARY]) {
      if (!c || !c.id || seen.has(c.id)) continue
      seen.add(c.id)
      merged.push(c)
    }
    return merged
  }

  async upsertCustomComponent(comp: LibraryComponent): Promise<void> {
    const idx = this.customLibrary.findIndex((c) => c.id === comp.id)
    if (idx >= 0) this.customLibrary[idx] = comp
    else this.customLibrary.push(comp)
    this.library = this.mergeLibrary(this.customLibrary)
    if (this.onSaveLibrary) await this.onSaveLibrary(this.customLibrary)
  }

  get boardChanged(): boolean {
    return JSON.stringify(this.initialDoc) !== JSON.stringify(this.doc)
  }

  markChanged(): void {
    this.mutated = true
    this.doc.updatedAt = Date.now()
  }

  summary(): Record<string, unknown> {
    return boardSummary(this.doc, this.ui)
  }

  librarySearch(query: string, category: string, limit = 12): LibraryComponent[] {
    const q = query.trim().toLowerCase()
    const cat = category.trim().toLowerCase()
    const list = this.library.filter((c) => {
      if (cat && String(c.category || '').toLowerCase() !== cat) return false
      if (!q) return true
      const hay = `${c.id} ${c.name} ${c.category} ${c.value} ${(c.tags || []).join(' ')} ${Object.entries(c.params || {}).map(([k, v]) => `${k} ${v}`).join(' ')}`.toLowerCase()
      return q.split(/\s+/).every((w) => hay.includes(w))
    })
    return list.slice(0, Math.max(1, Math.min(50, limit)))
  }

  libraryGet(id: string): LibraryComponent | undefined {
    const key = id.trim().toLowerCase()
    return this.library.find((c) => c.id.toLowerCase() === key || c.name.toLowerCase() === key)
  }

  pushAction(action: AgentAction): void {
    this.actions.push(action)
    this.mutated = true
  }

  /** 每轮模型请求前注入的紧凑 PCB 快照文本。 */
  snapshotText(): string {
    const d = this.doc
    const layers = layersOf(d)
    const s = boardSummary(d, this.ui)
    const b = s.board as { x: number; y: number; width: number; height: number } | null
    const lines: string[] = []
    lines.push('【当前 PCB 快照】')
    lines.push(`板框：${b ? `${b.width}×${b.height}mm，原点(${b.x}, ${b.y})` : '无（尚未设置）'}`)
    lines.push(`层栈：${layers.join(' / ')}；当前层：${this.ui.activeLayer}；网格：${this.ui.grid}mm`)
    lines.push(`规则：线宽 ${d.rules.defaultTraceWidth}mm，间距 ${d.rules.defaultClearance}mm，过孔钻${d.rules.defaultViaDrill}/径${d.rules.defaultViaDiameter}mm`)
    lines.push(`数量：元件 ${d.footprints.length}，走线 ${d.traces.length}，过孔 ${d.vias.length}，网络 ${(s.nets as string[]).length}`)
    if (this.ui.selection && this.ui.selection.length) lines.push(`已选中：${this.ui.selection.join(', ')}`)

    if (d.footprints.length) {
      const shown = d.footprints.slice(0, 80)
      lines.push('元件：')
      for (const f of shown) {
        const pads = f.pads.map((p) => `${p.pin ?? ''}${p.net ? '→' + p.net : ''}`).join(' ')
        lines.push(`- ${f.ref} ${f.value || ''} @(${num(f.x)},${num(f.y)}) rot=${f.rotation} pads[${pads}]`)
      }
      if (d.footprints.length > shown.length) lines.push(`... 其余 ${d.footprints.length - shown.length} 个元件未列出（用 list_components 分页查看）`)
    }
    if (d.traces.length) {
      const shown = d.traces.slice(0, 60)
      lines.push('走线：')
      for (const t of shown) {
        const pts = t.points.map((p) => `(${num(p.x)},${num(p.y)})`).join('→')
        lines.push(`- ${t.id} net=${t.net || '无'} ${t.layer} w=${t.width} ${pts}`)
      }
      if (d.traces.length > shown.length) lines.push(`... 其余 ${d.traces.length - shown.length} 条走线未列出（用 list_traces 查看）`)
    }
    if (d.vias.length) {
      const shown = d.vias.slice(0, 40)
      lines.push('过孔：' + shown.map((v) => `${v.id}(net=${v.net || '无'} @${num(v.x)},${num(v.y)})`).join('，'))
    }
    const nets = s.nets as string[]
    if (nets.length) lines.push(`已有网络：${nets.slice(0, 60).join(', ')}${nets.length > 60 ? ' ...' : ''}`)
    lines.push('【快照结束】')
    return lines.join('\n')
  }
}

/** 规范化来自客户端的 PCB 文档，补齐缺失字段，避免工具运行时抛错。 */
export function normalizeDoc(input: unknown, fallbackName = '未命名项目'): PcbDocument {
  const o = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>
  const doc: PcbDocument = {
    format: 'minihub-pcb',
    version: typeof o.version === 'number' ? o.version : 1,
    name: typeof o.name === 'string' && o.name ? o.name : fallbackName,
    updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : Date.now(),
    outline: Array.isArray(o.outline)
      ? (o.outline as unknown[]).filter(Array.isArray).map((poly) => (poly as unknown[]).filter((p) => p && typeof p === 'object' && Number.isFinite((p as { x?: number }).x) && Number.isFinite((p as { y?: number }).y)).map((p) => ({ x: Number((p as { x: number }).x), y: Number((p as { y: number }).y) })))
      : [],
    copper: o.copper && typeof o.copper === 'object' && !Array.isArray(o.copper) ? (o.copper as PcbDocument['copper']) : { top: [], bottom: [] },
    layers: Array.isArray(o.layers) && o.layers.length >= 2 ? (o.layers as string[]).filter((x) => typeof x === 'string') : ['top', 'bottom'],
    footprints: Array.isArray(o.footprints)
      ? (o.footprints as unknown[]).filter((f) => f && typeof f === 'object').map((f) => {
          const fp = f as Record<string, unknown>
          return {
            id: String(fp.id || ''),
            libraryId: fp.libraryId ? String(fp.libraryId) : undefined,
            ref: String(fp.ref || '?'),
            value: String(fp.value || ''),
            x: Number(fp.x) || 0,
            y: Number(fp.y) || 0,
            rotation: Number(fp.rotation) || 0,
            pads: Array.isArray(fp.pads)
              ? (fp.pads as unknown[]).filter((p) => p && typeof p === 'object').map((p) => {
                  const pd = p as Record<string, unknown>
                  return {
                    id: String(pd.id || ''),
                    shape: (pd.shape === 'circle' || pd.shape === 'oval' ? pd.shape : 'rect') as 'rect' | 'circle' | 'oval',
                    x: Number(pd.x) || 0,
                    y: Number(pd.y) || 0,
                    w: Number(pd.w) || 0,
                    h: Number(pd.h) || 0,
                    drill: pd.drill !== undefined ? Number(pd.drill) : undefined,
                    net: pd.net ? String(pd.net) : undefined,
                    pin: pd.pin !== undefined ? String(pd.pin) : undefined
                  }
                })
              : [],
            silkscreen: Array.isArray(fp.silkscreen) ? (fp.silkscreen as PcbDocument['footprints'][number]['silkscreen']) : []
          }
        })
      : [],
    traces: Array.isArray(o.traces)
      ? (o.traces as unknown[]).filter((t) => t && typeof t === 'object').map((t) => {
          const tr = t as Record<string, unknown>
          return {
            id: String(tr.id || ''),
            net: String(tr.net || ''),
            layer: String(tr.layer || 'top'),
            width: Number(tr.width) || 0.3,
            points: Array.isArray(tr.points) ? (tr.points as PcbDocument['traces'][number]['points']) : []
          }
        })
      : [],
    vias: Array.isArray(o.vias)
      ? (o.vias as unknown[]).filter((v) => v && typeof v === 'object').map((v) => {
          const vv = v as Record<string, unknown>
          return {
            id: String(vv.id || ''),
            net: String(vv.net || ''),
            x: Number(vv.x) || 0,
            y: Number(vv.y) || 0,
            drill: Number(vv.drill) || 0.4,
            diameter: Number(vv.diameter) || 0.8
          }
        })
      : [],
    drills: Array.isArray(o.drills) ? (o.drills as PcbDocument['drills']) : [],
    rules: {
      defaultTraceWidth: Number((o.rules as Record<string, unknown> | undefined)?.defaultTraceWidth) || 0.3,
      defaultClearance: Number((o.rules as Record<string, unknown> | undefined)?.defaultClearance) || 0.2,
      defaultViaDrill: Number((o.rules as Record<string, unknown> | undefined)?.defaultViaDrill) || 0.4,
      defaultViaDiameter: Number((o.rules as Record<string, unknown> | undefined)?.defaultViaDiameter) || 0.8
    }
  }
  // 补齐顶层/底层铜区数组与铜层列表
  const layers = layersOf(doc)
  doc.layers = layers
  const copper: Record<string, PcbDocument['copper'][string]> = {}
  for (const l of layers) copper[l] = Array.isArray(doc.copper?.[l]) ? doc.copper[l] : []
  doc.copper = copper
  return doc
}
