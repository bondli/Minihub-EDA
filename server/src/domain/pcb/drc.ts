// 用途：设计检查（DRC）：与前端 src/renderer/src/agent/drc.ts 保持同构规则。
import type { AgentTestFinding, AgentTestReport, PcbDocument, Point } from './types.js'
import { dist, padWorldPosition, pointInPolygon, pointToSegDist } from './geo.js'

function segSegDist(a: Point, b: Point, c: Point, d: Point): number {
  const crosses = (p1: Point, p2: Point, p3: Point, p4: Point): boolean => {
    const d1 = (p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x)
    const d2 = (p4.x - p3.x) * (p2.y - p3.y) - (p4.y - p3.y) * (p2.x - p3.x)
    const d3 = (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x)
    const d4 = (p2.x - p1.x) * (p4.y - p1.y) - (p2.y - p1.y) * (p4.x - p1.x)
    return d1 * d2 < 0 && d3 * d4 < 0
  }
  if (crosses(a, b, c, d)) return 0
  return Math.min(pointToSegDist(a, c, d), pointToSegDist(b, c, d), pointToSegDist(c, a, b), pointToSegDist(d, a, b))
}

function polylineDistance(p: Point[], q: Point[]): number {
  let best = Infinity
  for (let i = 0; i < p.length - 1; i++) {
    for (let j = 0; j < q.length - 1; j++) {
      const d = segSegDist(p[i], p[i + 1], q[j], q[j + 1])
      if (d < best) best = d
    }
  }
  return best
}

function rectSegments(cx: number, cy: number, w: number, h: number): [Point, Point][] {
  const x1 = cx - w / 2
  const x2 = cx + w / 2
  const y1 = cy - h / 2
  const y2 = cy + h / 2
  return [
    [{ x: x1, y: y1 }, { x: x2, y: y1 }],
    [{ x: x2, y: y1 }, { x: x2, y: y2 }],
    [{ x: x2, y: y2 }, { x: x1, y: y2 }],
    [{ x: x1, y: y2 }, { x: x1, y: y1 }]
  ]
}

export function runDrc(doc: PcbDocument): AgentTestReport {
  const findings: AgentTestFinding[] = []
  const polys = doc.outline.filter((p) => p.length >= 3)
  if (polys.length === 0) {
    findings.push({ severity: 'error', message: '没有板框：outline 为空，请先画板框', ids: [] })
  }
  const inside = (p: Point): boolean => polys.length === 0 || polys.some((poly) => pointInPolygon(p, poly))
  const clearance = doc.rules.defaultClearance

  for (const fp of doc.footprints) {
    const out = fp.pads.filter((pad) => !inside(padWorldPosition(fp, pad)))
    if (out.length > 0) {
      findings.push({ severity: 'warn', message: fp.ref + ' 有 ' + out.length + ' 个焊盘在板框外', ids: [fp.id] })
    }
  }

  const endpointConnected = (trId: string, trWidth: number, p: Point): boolean => {
    const tol = 0.05
    for (const fp of doc.footprints) {
      for (const pad of fp.pads) {
        const wc = padWorldPosition(fp, pad)
        if (
          Math.abs(p.x - wc.x) <= pad.w / 2 + tol + trWidth / 2 &&
          Math.abs(p.y - wc.y) <= pad.h / 2 + tol + trWidth / 2
        ) {
          return true
        }
      }
    }
    for (const v of doc.vias) {
      if (dist(p, { x: v.x, y: v.y }) <= Math.max(v.diameter / 2, 0.1) + tol) return true
    }
    for (const o of doc.traces) {
      if (o.id === trId) continue
      for (let i = 0; i < o.points.length - 1; i++) {
        if (pointToSegDist(p, o.points[i], o.points[i + 1]) <= Math.max(o.width / 2, 0.05) + tol) return true
      }
    }
    return false
  }

  for (const tr of doc.traces) {
    if (tr.points.length < 2) {
      findings.push({ severity: 'error', message: '走线 ' + tr.id + ' 少于 2 个点', ids: [tr.id] })
      continue
    }
    if (tr.points.some((p) => !inside(p))) {
      findings.push({ severity: 'warn', message: '走线 ' + tr.id + '（' + (tr.net || '无网络') + '）有节点在板框外', ids: [tr.id] })
    }
    if (tr.width + 1e-9 < doc.rules.defaultTraceWidth) {
      findings.push({
        severity: 'warn',
        message: '走线 ' + tr.id + ' 线宽 ' + tr.width + 'mm 小于规则 ' + doc.rules.defaultTraceWidth + 'mm',
        ids: [tr.id]
      })
    }
    const ends: [Point, string][] = [
      [tr.points[0], '起点'],
      [tr.points[tr.points.length - 1], '终点']
    ]
    for (const [pt, label] of ends) {
      if (!endpointConnected(tr.id, tr.width, pt)) {
        findings.push({
          severity: 'warn',
          message: '走线 ' + tr.id + ' 的' + label + ' (' + pt.x.toFixed(2) + ', ' + pt.y.toFixed(2) + ') 悬空，未连接到焊盘/过孔/其它走线',
          ids: [tr.id]
        })
      }
    }
  }

  for (let i = 0; i < doc.traces.length; i++) {
    for (let j = i + 1; j < doc.traces.length; j++) {
      const a = doc.traces[i]
      const b = doc.traces[j]
      if (a.layer !== b.layer) continue
      if (!a.net || !b.net) continue
      if (a.net === b.net) continue
      const d = polylineDistance(a.points, b.points)
      if (d < clearance - 1e-6) {
        findings.push({
          severity: d < clearance * 0.5 ? 'error' : 'warn',
          message: '走线 ' + a.id + ' 与 ' + b.id + ' 间距 ' + d.toFixed(2) + 'mm < 规则 ' + clearance + 'mm',
          ids: [a.id, b.id]
        })
      }
    }
  }

  for (const tr of doc.traces) {
    for (const fp of doc.footprints) {
      for (const pad of fp.pads) {
        if (!tr.net || !pad.net) continue
        if (tr.net === pad.net) continue
        const wc = padWorldPosition(fp, pad)
        const rect = rectSegments(wc.x, wc.y, pad.w, pad.h)
        let best = Infinity
        for (let s = 0; s < tr.points.length - 1; s++) {
          for (const [c, d] of rect) {
            const dd = segSegDist(tr.points[s], tr.points[s + 1], c, d)
            if (dd < best) best = dd
          }
        }
        const gap = best - tr.width / 2
        if (gap < clearance - 1e-6) {
          findings.push({
            severity: 'warn',
            message: '走线 ' + tr.id + ' 距 ' + fp.ref + ' 的焊盘 ' + (pad.pin ?? '') + ' 仅 ' + Math.max(0, gap).toFixed(2) + 'mm < 规则 ' + clearance + 'mm',
            ids: [tr.id, fp.id]
          })
        }
      }
    }
  }

  const traceNets = new Set(doc.traces.map((t) => t.net).filter(Boolean))
  const padNets = new Map<string, number>()
  for (const fp of doc.footprints) {
    for (const pad of fp.pads) {
      if (pad.net && !traceNets.has(pad.net)) padNets.set(pad.net, (padNets.get(pad.net) ?? 0) + 1)
    }
  }
  for (const [net, n] of padNets) {
    findings.push({ severity: 'info', message: '网络 ' + net + ' 有 ' + n + ' 个焊盘但还没有走线', ids: [] })
  }

  const tracesNoNet = doc.traces.filter((t) => !t.net).length
  const padsNoNet = doc.footprints.reduce((n, f) => n + f.pads.filter((p) => !p.net).length, 0)
  if (tracesNoNet > 0 || padsNoNet > 0) {
    findings.push({
      severity: 'info',
      message:
        '有 ' + tracesNoNet + ' 条走线、' + padsNoNet + ' 个焊盘没有标注网络：这些对象的间距检查已跳过（可用 set_net_targets / auto_assign_nets 补全网络后复查）',
      ids: []
    })
  }

  return { ok: findings.every((f) => f.severity !== 'error'), findings, checkedAt: Date.now() }
}

export function boardSummary(doc: PcbDocument, ui: { activeLayer?: string; grid?: number; selection?: string[] } = {}): Record<string, unknown> {
  const bboxPolys = doc.outline
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const poly of bboxPolys) {
    for (const p of poly) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
  }
  const nets = new Set<string>()
  for (const t of doc.traces) if (t.net) nets.add(t.net)
  for (const f of doc.footprints) for (const p of f.pads) if (p.net) nets.add(p.net)
  for (const v of doc.vias) if (v.net) nets.add(v.net)
  const layers = layersOfSafe(doc)
  return {
    name: doc.name,
    layers,
    activeLayer: ui.activeLayer || layers[0] || 'top',
    grid: ui.grid ?? 0.5,
    counts: {
      footprints: doc.footprints.length,
      traces: doc.traces.length,
      vias: doc.vias.length,
      copperRegions: Object.values(doc.copper || {}).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0),
      outlinePolygons: doc.outline.length,
      drills: (doc.drills ?? []).length
    },
    board: Number.isFinite(minX)
      ? {
          width: Math.round((maxX - minX) * 1000) / 1000,
          height: Math.round((maxY - minY) * 1000) / 1000,
          x: Math.round(minX * 1000) / 1000,
          y: Math.round(minY * 1000) / 1000
        }
      : null,
    nets: [...nets],
    rules: doc.rules,
    selection: ui.selection || []
  }
}

function layersOfSafe(doc: PcbDocument): string[] {
  const l = doc.layers
  if (Array.isArray(l) && l.length >= 2 && l[0] === 'top' && l[l.length - 1] === 'bottom') return l
  return ['top', 'bottom']
}
