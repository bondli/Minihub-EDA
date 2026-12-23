// 用途：服务端 PCB 文档操作（与前端 pcbStore reducer / host.applyActions 对齐的纯函数）。
import type { Footprint, LibraryComponent, PcbDocument, Point, Via } from './types.js'
import { deepClone, layersOf, nextNet, uid } from './geo.js'

export function instantiateFootprint(lib: LibraryComponent, x: number, y: number, rotation: number, ref: string): Footprint {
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

export function nextRef(doc: PcbDocument, prefix: string): string {
  let max = 0
  const upper = prefix.toUpperCase()
  for (const fp of doc.footprints) {
    const m = /^([A-Za-z]+)(\d+)$/.exec(fp.ref)
    if (m && m[1].toUpperCase() === upper) max = Math.max(max, Number.parseInt(m[2], 10))
  }
  return prefix + (max + 1)
}

export function setTracePoints(doc: PcbDocument, id: string, points: Point[]): boolean {
  const tr = doc.traces.find((t) => t.id === id)
  if (!tr) return false
  tr.points = points.map((p) => ({ x: p.x, y: p.y }))
  doc.updatedAt = Date.now()
  return true
}

export function setTracePoint(doc: PcbDocument, id: string, index: number, point: Point): boolean {
  const tr = doc.traces.find((t) => t.id === id)
  if (!tr || index < 1 || index >= tr.points.length) return false
  tr.points[index] = { x: point.x, y: point.y }
  doc.updatedAt = Date.now()
  return true
}

export function moveTrace(doc: PcbDocument, id: string, dx: number, dy: number): boolean {
  const tr = doc.traces.find((t) => t.id === id)
  if (!tr) return false
  tr.points = tr.points.map((p) => ({ x: p.x + dx, y: p.y + dy }))
  doc.updatedAt = Date.now()
  return true
}

export function deleteIds(doc: PcbDocument, ids: string[]): void {
  const s = new Set(ids)
  const outlineIdx = new Set<number>()
  for (const id of ids) {
    const m = /^outline:(\d+)$/.exec(id)
    if (m) outlineIdx.add(Number.parseInt(m[1], 10))
  }
  doc.outline = doc.outline.filter((_, i) => !outlineIdx.has(i))
  doc.footprints = doc.footprints.filter((f) => !s.has(f.id) && !s.has(f.ref))
  doc.traces = doc.traces.filter((t) => !s.has(t.id))
  doc.vias = doc.vias.filter((v) => !s.has(v.id))
  doc.drills = doc.drills.filter((d) => !s.has(d.id))
  const copper: Record<string, PcbDocument['copper'][string]> = {}
  for (const [layer, arr] of Object.entries(doc.copper || {})) {
    copper[layer] = (arr || []).filter((r) => !s.has(r.id))
  }
  doc.copper = copper
  doc.updatedAt = Date.now()
}

export function setNetTargets(
  doc: PcbDocument,
  targets: string[],
  net: string
): { changed: number; missing: string[] } {
  let changed = 0
  const missing: string[] = []
  for (const raw of targets) {
    const t = raw.trim()
    if (!t) continue
    let hit = false
    if (t.startsWith('net:')) {
      const old = t.slice(4)
      for (const fp of doc.footprints) {
        for (const p of fp.pads) {
          if (p.net === old) {
            p.net = net
            hit = true
            changed++
          }
        }
      }
      for (const tr of doc.traces) {
        if (tr.net === old) {
          tr.net = net
          hit = true
          changed++
        }
      }
      for (const v of doc.vias) {
        if (v.net === old) {
          v.net = net
          hit = true
          changed++
        }
      }
      for (const arr of Object.values(doc.copper || {})) {
        for (const r of arr || []) {
          if (r.net === old) {
            r.net = net
            hit = true
            changed++
          }
        }
      }
    } else if (t.startsWith('via:')) {
      const v = doc.vias.find((x) => x.id === t.slice(4))
      if (v) {
        v.net = net
        hit = true
        changed++
      }
    } else if (t.startsWith('trace:')) {
      const tr = doc.traces.find((x) => x.id === t.slice(6))
      if (tr) {
        tr.net = net
        hit = true
        changed++
      }
    } else if (t.includes('.')) {
      const [ref, pin] = t.split('.')
      const fp = doc.footprints.find((f) => f.ref.toLowerCase() === ref.toLowerCase())
      if (fp) {
        const p = fp.pads.find((pd) => String(pd.pin ?? '') === pin)
        if (p) {
          p.net = net
          hit = true
          changed++
        }
      }
    } else {
      for (const fp of doc.footprints) {
        if (fp.ref.toLowerCase() === t.toLowerCase() || fp.id === t) {
          for (const p of fp.pads) {
            p.net = net
            changed++
          }
          hit = true
        }
      }
      for (const tr of doc.traces) {
        if (tr.id === t) {
          tr.net = net
          hit = true
          changed++
        }
      }
      for (const v of doc.vias) {
        if (v.id === t) {
          v.net = net
          hit = true
          changed++
        }
      }
    }
    if (!hit) missing.push(raw)
  }
  if (changed > 0) doc.updatedAt = Date.now()
  return { changed, missing }
}

export function autoAssignNets(doc: PcbDocument): { changed: number; details: string[] } {
  let changed = 0
  const details: string[] = []
  // 走线端点落在焊盘上 → 把走线 net 写到未标网络的焊盘；焊盘有 net 而走线无 net → 写给走线
  for (const tr of doc.traces) {
    for (const tp of [tr.points[0], tr.points[tr.points.length - 1]]) {
      if (!tp) continue
      for (const fp of doc.footprints) {
        for (const pad of fp.pads) {
          // 简化：用焊盘中心近似，误差容忍 0.6mm
          const cx = fp.x + (pad.x * Math.cos((fp.rotation * Math.PI) / 180) - pad.y * Math.sin((fp.rotation * Math.PI) / 180))
          const cy = fp.y + (pad.x * Math.sin((fp.rotation * Math.PI) / 180) + pad.y * Math.cos((fp.rotation * Math.PI) / 180))
          const hit = Math.abs(tp.x - cx) <= pad.w / 2 + 0.2 && Math.abs(tp.y - cy) <= pad.h / 2 + 0.2
          if (!hit) continue
          if (pad.net && !tr.net) {
            tr.net = pad.net
            changed++
            details.push(`走线 ${tr.id} 跟随焊盘 ${fp.ref}.${pad.pin ?? ''} 网络 ${pad.net}`)
          } else if (!pad.net && tr.net) {
            pad.net = tr.net
            changed++
            details.push(`焊盘 ${fp.ref}.${pad.pin ?? ''} 补全为网络 ${tr.net}`)
          }
        }
      }
    }
  }
  // 过孔落在走线上 → 跟随走线网络
  for (const v of doc.vias) {
    if (v.net) continue
    for (const tr of doc.traces) {
      if (!tr.net) continue
      let on = false
      for (let i = 0; i < tr.points.length - 1; i++) {
        const a = tr.points[i]
        const b = tr.points[i + 1]
        const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
        let t = l2 === 0 ? 0 : ((v.x - a.x) * (b.x - a.x) + (v.y - a.y) * (b.y - a.y)) / l2
        t = Math.max(0, Math.min(1, t))
        const px = a.x + t * (b.x - a.x)
        const py = a.y + t * (b.y - a.y)
        if (Math.hypot(v.x - px, v.y - py) <= Math.max(tr.width / 2, 0.05) + 0.05) {
          on = true
          break
        }
      }
      if (on) {
        v.net = tr.net
        changed++
        details.push(`过孔 ${v.id} 跟随走线 ${tr.id} 网络 ${tr.net}`)
        break
      }
    }
  }
  if (changed > 0) doc.updatedAt = Date.now()
  return { changed, details }
}

export function addTrace(
  doc: PcbDocument,
  points: Point[],
  opts: { net?: string; layer?: string; width?: number } = {}
): { ok: true; trace: PcbDocument['traces'][number] } | { ok: false; error: string } {
  if (!Array.isArray(points) || points.length < 2) return { ok: false, error: '走线至少需要 2 个点' }
  const valid = points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
  if (valid.length < 2) return { ok: false, error: '走线坐标必须是有效数字' }
  const layers = layersOf(doc)
  const layer = opts.layer && opts.layer.trim() ? opts.layer.trim() : 'top'
  if (!layers.includes(layer)) return { ok: false, error: `层 ${layer} 不在当前层栈中（可用层：${layers.join('/')}）` }
  const net = opts.net && opts.net.trim() ? opts.net.trim() : nextNet(doc)
  const width = typeof opts.width === 'number' && opts.width > 0 ? opts.width : doc.rules.defaultTraceWidth
  if (width > 20) return { ok: false, error: '线宽过大（最大 20mm）' }
  const trace = { id: uid('t-'), net, layer, width, points: valid.map((p) => ({ x: p.x, y: p.y })) }
  doc.traces.push(trace)
  doc.updatedAt = Date.now()
  return { ok: true, trace }
}

export function addVia(
  doc: PcbDocument,
  x: number,
  y: number,
  opts: { net?: string; drill?: number; diameter?: number } = {}
): Via {
  const v: Via = {
    id: uid('v-'),
    net: opts.net && opts.net.trim() ? opts.net.trim() : nextNet(doc),
    x,
    y,
    drill: opts.drill ?? doc.rules.defaultViaDrill,
    diameter: opts.diameter ?? doc.rules.defaultViaDiameter
  }
  doc.vias.push(v)
  doc.updatedAt = Date.now()
  return v
}

export function setOutline(doc: PcbDocument, polys: Point[][]): void {
  doc.outline = polys.map((poly) => poly.map((p) => ({ x: p.x, y: p.y })))
  doc.updatedAt = Date.now()
}

export function setLayerStack(doc: PcbDocument, layers: string[]): { removedTraces: number } {
  const set = new Set(layers)
  for (const tr of doc.traces) {
    if (!set.has(tr.layer)) tr.layer = layers[0] || 'top'
  }
  const copper: Record<string, PcbDocument['copper'][string]> = {}
  for (const l of layers) copper[l] = (doc.copper && doc.copper[l]) || []
  doc.layers = layers
  doc.copper = copper
  doc.updatedAt = Date.now()
  return { removedTraces: 0 }
}

export function setRules(doc: PcbDocument, patch: Partial<PcbDocument['rules']>): PcbDocument['rules'] {
  const clean: Partial<PcbDocument['rules']> = {}
  for (const k of ['defaultTraceWidth', 'defaultClearance', 'defaultViaDrill', 'defaultViaDiameter'] as const) {
    const v = patch[k]
    if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 20) clean[k] = v
  }
  doc.rules = { ...doc.rules, ...clean }
  doc.updatedAt = Date.now()
  return doc.rules
}

export function duplicateComponent(doc: PcbDocument, ref: string, dx = 5, dy = 0): { ok: true; fp: Footprint } | { ok: false; error: string } {
  const src = doc.footprints.find((f) => f.ref.toLowerCase() === ref.toLowerCase() || f.id === ref)
  if (!src) return { ok: false, error: `找不到元件 ${ref}` }
  const prefix = (src.ref.match(/^[A-Za-z]+/)?.[0] || 'U').toUpperCase()
  const copy = deepClone(src)
  copy.id = uid('fp-')
  copy.ref = nextRef(doc, prefix)
  copy.x = src.x + dx
  copy.y = src.y + dy
  copy.pads = copy.pads.map((p) => ({ ...p, id: uid('pad-') }))
  doc.footprints.push(copy)
  doc.updatedAt = Date.now()
  return { ok: true, fp: copy }
}

export function placeArray(
  doc: PcbDocument,
  lib: LibraryComponent,
  opts: { x: number; y: number; rows: number; cols: number; dx: number; dy: number; rotation?: number }
): Footprint[] {
  const out: Footprint[] = []
  const rows = Math.max(1, Math.min(50, Math.trunc(opts.rows)))
  const cols = Math.max(1, Math.min(50, Math.trunc(opts.cols)))
  if (rows * cols > 200) throw new Error('单次批量放置不能超过 200 个元件')
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ref = nextRef(doc, lib.refPrefix)
      const fp = instantiateFootprint(lib, opts.x + c * opts.dx, opts.y + r * opts.dy, opts.rotation ?? 0, ref)
      doc.footprints.push(fp)
      out.push(fp)
    }
  }
  doc.updatedAt = Date.now()
  return out
}

export function outlineRect(w: number, h: number, x = 0, y = 0): Point[][] {
  return [[
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h }
  ]]
}
