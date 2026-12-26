// 用途：PCB reducer：所有文档动作（元件/走线/过孔/铜区/板框/规则/网络/布线点/折线）、newDocument、instantiateFootprint。
import type { PcbDocument, Footprint, Trace, Via, CopperRegion, Point, Drill, PcbRules } from '@/types/pcb'
import type { CopperLayer } from '@/types/pcb'
import type { LibraryComponent } from '@/types/library'
import { uid } from '@/lib/geo'

export type PcbAction =
  | { type: 'load'; doc: PcbDocument }
  | { type: 'rename'; name: string }
  | { type: 'add-footprint'; fp: Footprint }
  | { type: 'move-footprint'; id: string; x: number; y: number }
  | { type: 'rotate-footprint'; id: string; delta: number }
  | { type: 'update-footprint'; id: string; patch: Partial<Pick<Footprint, 'ref' | 'value' | 'x' | 'y' | 'rotation' | 'desc' | 'side' | 'pads'>> }
  | { type: 'update-trace'; id: string; patch: Partial<Pick<Trace, 'net' | 'layer' | 'width' | 'desc'>> }
  | { type: 'delete-ids'; ids: string[] }
  | { type: 'add-trace'; trace: Trace }
  | { type: 'add-trace-point'; id: string; point: Point }
  | { type: 'set-trace-point'; id: string; index: number; point: Point }
  | { type: 'reshape-trace-tail'; id: string; keep: number; points: Point[] }
  | { type: 'set-trace-points'; id: string; points: Point[] }
  | { type: 'set-net'; target: 'pad' | 'via' | 'trace' | 'copper'; id: string; net: string }
  | { type: 'add-via'; via: Via }
  | { type: 'translate-ids'; ids: string[]; dx: number; dy: number }
  | { type: 'set-outline'; polys: Point[][] }
  | { type: 'add-copper'; region: CopperRegion }
  | { type: 'update-copper'; id: string; patch: Partial<Pick<CopperRegion, 'layer' | 'net'>> }
  | { type: 'set-layers'; layers: string[] }
  | { type: 'set-drills'; drills: Drill[] }
  | { type: 'set-rule'; key: keyof PcbRules; value: number }

function touch(doc: PcbDocument): PcbDocument {
  return { ...doc, updatedAt: Date.now() }
}

function mapCopper(copper: Record<string, CopperRegion[]>, fn: (arr: CopperRegion[], layer: string) => CopperRegion[]): Record<string, CopperRegion[]> {
  const out: Record<string, CopperRegion[]> = {}
  for (const k of Object.keys(copper)) out[k] = fn(copper[k], k)
  return out
}

export function pcbReducer(state: PcbDocument, action: PcbAction): PcbDocument {
  switch (action.type) {
    case 'load':
      return action.doc
    case 'rename':
      return touch({ ...state, name: action.name })
    case 'add-footprint':
      return touch({ ...state, footprints: [...state.footprints, action.fp] })
    case 'move-footprint':
      return touch({
        ...state,
        footprints: state.footprints.map((f) => (f.id === action.id ? { ...f, x: action.x, y: action.y } : f))
      })
    case 'rotate-footprint':
      return touch({
        ...state,
        footprints: state.footprints.map((f) =>
          f.id === action.id ? { ...f, rotation: (f.rotation + action.delta + 360) % 360 } : f
        )
      })
    case 'update-footprint':
      return touch({
        ...state,
        footprints: state.footprints.map((f) => (f.id === action.id ? { ...f, ...action.patch, id: f.id } : f))
      })
    case 'update-trace':
      return touch({
        ...state,
        traces: state.traces.map((t) => (t.id === action.id ? { ...t, ...action.patch, id: t.id } : t))
      })
    case 'delete-ids': {
      const s = new Set(action.ids)
      const outlineIdx = new Set<number>()
      for (const id of action.ids) {
        const m = /^outline:(\d+)$/.exec(id)
        if (m) outlineIdx.add(parseInt(m[1], 10))
      }
      return touch({
        ...state,
        outline: state.outline.filter((_, i) => !outlineIdx.has(i)),
        footprints: state.footprints.filter((f) => !s.has(f.id)),
        traces: state.traces.filter((t) => !s.has(t.id)),
        vias: state.vias.filter((v) => !s.has(v.id)),
        drills: state.drills.filter((d) => !s.has(d.id)),
        copper: mapCopper(state.copper, (arr) => arr.filter((r) => !s.has(r.id)))
      })
    }
    case 'translate-ids': {
      const s = new Set(action.ids)
      const outlineIdx = new Set<number>()
      for (const id of action.ids) {
        const m = /^outline:(\d+)$/.exec(id)
        if (m) outlineIdx.add(parseInt(m[1], 10))
      }
      const move = (pts: Point[]): Point[] => pts.map((p) => ({ x: p.x + action.dx, y: p.y + action.dy }))
      return touch({
        ...state,
        outline: state.outline.map((poly, i) => (outlineIdx.has(i) ? move(poly) : poly)),
        footprints: state.footprints.map((f) => (s.has(f.id) ? { ...f, x: f.x + action.dx, y: f.y + action.dy } : f)),
        traces: state.traces.map((t) => (s.has(t.id) ? { ...t, points: move(t.points) } : t)),
        vias: state.vias.map((v) => (s.has(v.id) ? { ...v, x: v.x + action.dx, y: v.y + action.dy } : v)),
        drills: state.drills.map((d) => (s.has(d.id) ? { ...d, x: d.x + action.dx, y: d.y + action.dy } : d)),
        copper: mapCopper(state.copper, (arr) => arr.map((r) => (s.has(r.id) ? { ...r, points: move(r.points) } : r)))
      })
    }
    case 'add-trace':
      return touch({ ...state, traces: [...state.traces, action.trace] })
    case 'add-trace-point':
      return touch({
        ...state,
        traces: state.traces.map((t) => (t.id === action.id ? { ...t, points: [...t.points, action.point] } : t))
      })
    case 'set-trace-point':
      return touch({
        ...state,
        traces: state.traces.map((t) =>
          t.id === action.id ? { ...t, points: t.points.map((p, i) => (i === action.index ? action.point : p)) } : t
        )
      })
    case 'reshape-trace-tail':
      return touch({
        ...state,
        traces: state.traces.map((t) =>
          t.id === action.id ? { ...t, points: [...t.points.slice(0, action.keep), ...action.points] } : t
        )
      })
    case 'set-trace-points':
      return touch({
        ...state,
        traces: state.traces.map((t) => (t.id === action.id ? { ...t, points: action.points } : t))
      })
    case 'set-net': {
      switch (action.target) {
        case 'pad':
          return touch({
            ...state,
            footprints: state.footprints.map((f) => ({
              ...f,
              pads: f.pads.map((p) => (p.id === action.id ? { ...p, net: action.net || undefined } : p))
            }))
          })
        case 'via':
          return touch({ ...state, vias: state.vias.map((v) => (v.id === action.id ? { ...v, net: action.net } : v)) })
        case 'trace':
          return touch({ ...state, traces: state.traces.map((t) => (t.id === action.id ? { ...t, net: action.net } : t)) })
        case 'copper':
          return touch({
            ...state,
            copper: mapCopper(state.copper, (arr) => arr.map((r) => (r.id === action.id ? { ...r, net: action.net || undefined } : r)))
          })
        default:
          return state
      }
    }
    case 'add-via':
      return touch({ ...state, vias: [...state.vias, action.via] })
    case 'set-outline':
      return touch({ ...state, outline: action.polys })
    case 'add-copper': {
      const layer = action.region.layer
      return touch({ ...state, copper: { ...state.copper, [layer]: [...(state.copper[layer] ?? []), action.region] } })
    }
    case 'update-copper': {
      const curLayer = Object.keys(state.copper).find((l) => state.copper[l].some((r) => r.id === action.id))
      if (!curLayer) return state
      const cur = state.copper[curLayer].find((r) => r.id === action.id) as CopperRegion
      const next: CopperRegion = { ...cur, ...action.patch, id: cur.id }
      if (next.layer === curLayer) {
        return touch({
          ...state,
          copper: { ...state.copper, [curLayer]: state.copper[curLayer].map((r) => (r.id === cur.id ? next : r)) }
        })
      }
      const copper: Record<string, CopperRegion[]> = {
        ...state.copper,
        [curLayer]: state.copper[curLayer].filter((r) => r.id !== cur.id)
      }
      copper[next.layer] = [...(copper[next.layer] ?? []), next]
      return touch({ ...state, copper })
    }
    case 'set-layers': {
      const next = action.layers
      const set = new Set(next)
      const copper: Record<string, CopperRegion[]> = {}
      for (const l of next) copper[l] = state.copper[l] ?? []
      return touch({
        ...state,
        layers: next,
        copper,
        traces: state.traces.filter((t) => set.has(t.layer))
      })
    }
    case 'set-drills':
      return touch({ ...state, drills: action.drills })
    case 'set-rule':
      return touch({ ...state, rules: { ...state.rules, [action.key]: action.value } })
    default:
      return state
  }
}

export function newDocument(name: string): PcbDocument {
  return {
    format: 'minihub-pcb',
    version: 1,
    name,
    updatedAt: Date.now(),
    outline: [],
    layers: ['top', 'bottom'],
    copper: { top: [], bottom: [] },
    footprints: [],
    traces: [],
    vias: [],
    drills: [],
    rules: {
      defaultTraceWidth: 0.3,
      defaultClearance: 0.2,
      defaultViaDrill: 0.4,
      defaultViaDiameter: 0.8
    }
  }
}

/**
 * 旧版 Gerber 导入把铜层的线/弧存成了铜区（shape 'trace'），既不能拖动端点和拖拽整条线，还会抢在焊盘之前被点中。
 * 打开项目时把这些「走线铜区」还原成真正的导线（Trace），没有需要转换的就原样返回同一个对象。
 */
export function normalizeImportedDoc(doc: PcbDocument): PcbDocument {
  if (!doc?.copper) return doc
  const legacy: Trace[] = []
  const copper: Record<string, CopperRegion[]> = {}
  let changed = false
  for (const [layer, arr] of Object.entries(doc.copper)) {
    const keep: CopperRegion[] = []
    for (const r of arr ?? []) {
      if (r.shape === 'trace' && r.points.length >= 2) {
        legacy.push({
          id: uid('t-'),
          net: r.net ?? '',
          layer: (r.layer ?? layer) as CopperLayer,
          width: r.width ?? r.w ?? 0.2,
          points: r.points
        })
        changed = true
      } else {
        keep.push(r)
      }
    }
    copper[layer] = keep
  }
  if (!changed) return doc
  return { ...doc, copper, traces: [...(doc.traces ?? []), ...legacy] }
}

export function instantiateFootprint(
  lib: LibraryComponent,
  x: number,
  y: number,
  rotation: number,
  ref: string
): Footprint {
  return {
    id: uid('fp-'),
    libraryId: lib.id,
    ref,
    value: lib.value,
    x,
    y,
    rotation,
    pads: lib.footprint.pads.map((p, i) => ({
      id: uid('pad-'),
      shape: p.shape,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      drill: p.drill,
      pin: p.pin ?? String(i + 1)
    })),
    silkscreen: lib.footprint.silkscreen.map((poly) => ({ points: poly.map((pt) => ({ ...pt })) }))
  }
}
