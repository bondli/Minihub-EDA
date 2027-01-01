// 用途：PCB 命中测试 / 焊盘世界坐标 / 45° 拐角(bend45) / 自动网络名(nextNet)。
import type { PcbDocument, Point, Footprint, Pad, CopperRegion } from '@/types/pcb'
import { dist, pointToSegDist, pointInPolygon, fpPoint, fpLocalPoint, footprintSide } from '@/lib/geo'

export interface HitResult {
  kind: 'footprint' | 'trace' | 'via' | 'copper' | 'outline'
  id: string
}

export interface PadHit {
  fp: Footprint
  pad: Pad
  at: Point
}

export function padWorldPosition(fp: Footprint, pad: Pad): Point {
  return fpPoint(fp, { x: pad.x, y: pad.y })
}

export interface HitTestOptions {
  /** 画布图层可见性：隐藏的层不参与命中 */
  layers?: { copper: Record<string, boolean>; silkscreen?: boolean; outline?: boolean; drill?: boolean }
  /** 当前编辑层：该层的走线/铜区/同面元件优先命中 */
  activeLayer?: string
}

/** 焊盘本地坐标命中（圆 / 椭圆（跑道形）/ 矩形，带容差）。 */
export function padLocalHit(pad: Pad, local: Point, tol: number): boolean {
  const dx = local.x - pad.x
  const dy = local.y - pad.y
  if (pad.shape === 'circle') return Math.hypot(dx, dy) <= pad.w / 2 + tol
  if (pad.shape === 'oval') {
    const r = Math.min(pad.w, pad.h) / 2 + tol
    const hx = Math.max(0, pad.w / 2 - Math.min(pad.w, pad.h) / 2)
    const hy = Math.max(0, pad.h / 2 - Math.min(pad.w, pad.h) / 2)
    const cx = Math.max(-hx, Math.min(hx, dx))
    const cy = Math.max(-hy, Math.min(hy, dy))
    return Math.hypot(dx - cx, dy - cy) <= r
  }
  return Math.abs(dx) <= pad.w / 2 + tol && Math.abs(dy) <= pad.h / 2 + tol
}

function layersAllowFootprint(fp: Footprint, layers: HitTestOptions['layers']): boolean {
  if (!layers) return true
  const side = footprintSide(fp)
  return layers.copper?.[side] !== false || layers.silkscreen !== false
}

export function findPadAt(doc: PcbDocument, world: Point, tol: number, opts?: HitTestOptions): PadHit | null {
  // 密脚封装（SOIC / TSSOP / QFN 等）焊盘宽、间距小，容差范围内会同时命中相邻焊盘：
  // 取离点击点最近的焊盘，避免点 4 脚却连到 3 脚（网络也跟着错）。
  let best: PadHit | null = null
  let bestScore = Infinity
  for (const fp of doc.footprints) {
    if (!layersAllowFootprint(fp, opts?.layers)) continue
    const local = fpLocalPoint(fp, world)
    for (const pad of fp.pads) {
      if (!padLocalHit(pad, local, tol)) continue
      const score = Math.hypot(local.x - pad.x, local.y - pad.y)
      if (score < bestScore) {
        bestScore = score
        best = { fp, pad, at: fpPoint(fp, { x: pad.x, y: pad.y }) }
      }
    }
  }
  return best
}

export function hitTest(doc: PcbDocument, world: Point, tol: number, opts?: HitTestOptions): HitResult | null {
  const layers = opts?.layers
  const active = opts?.activeLayer
  const copperOn = (l: string): boolean => !layers || layers.copper?.[l] !== false
  const anyCopper = !layers || Object.values(layers.copper ?? {}).some((v) => v !== false)
  let best: { hit: HitResult; score: number } | null = null
  // 优先级：当前层焊盘(0) → 当前层走线(1) → 过孔(2) → 当前层铜区(3) → 当前层元件本体(4) → 其它层对象(10+) → 板框(5)
  // 焊盘优先于走线/铜区：Gerber 导入的导线本来就和焊盘压在一起，否则点焊盘永远只选中下面的铜
  const offer = (hit: HitResult, onActive: boolean, rank: number): void => {
    const score = (onActive ? 0 : 10) + rank
    if (!best || score < best.score) best = { hit, score }
  }

  if (anyCopper) {
    for (const v of doc.vias) {
      if (dist(world, { x: v.x, y: v.y }) <= v.diameter / 2 + tol) {
        offer({ kind: 'via', id: v.id }, true, 2)
        break
      }
    }
  }
  for (const t of doc.traces) {
    if (!copperOn(t.layer)) continue
    for (let i = 0; i < t.points.length - 1; i++) {
      if (pointToSegDist(world, t.points[i], t.points[i + 1]) <= t.width / 2 + tol) {
        offer({ kind: 'trace', id: t.id }, t.layer === active, 0)
        break
      }
    }
  }
  for (const fp of doc.footprints) {
    if (!layersAllowFootprint(fp, layers)) continue
    const local = fpLocalPoint(fp, world)
    let padHit = false
    for (const pad of fp.pads) {
      if (padLocalHit(pad, local, tol)) {
        padHit = true
        break
      }
    }
    let hit = padHit
    if (!hit) {
      // 整个元件本体（焊盘 + 丝印的外接框）也算命中：悬停/点选元件中间也能命中
      let bx1 = Infinity, by1 = Infinity, bx2 = -Infinity, by2 = -Infinity
      for (const pad of fp.pads) {
        bx1 = Math.min(bx1, pad.x - pad.w / 2); bx2 = Math.max(bx2, pad.x + pad.w / 2)
        by1 = Math.min(by1, pad.y - pad.h / 2); by2 = Math.max(by2, pad.y + pad.h / 2)
      }
      for (const silk of fp.silkscreen ?? []) {
        for (const q of silk.points) {
          bx1 = Math.min(bx1, q.x); bx2 = Math.max(bx2, q.x)
          by1 = Math.min(by1, q.y); by2 = Math.max(by2, q.y)
        }
      }
      if (isFinite(bx1) && local.x >= bx1 - tol && local.x <= bx2 + tol && local.y >= by1 - tol && local.y <= by2 + tol) hit = true
    }
    if (hit) offer({ kind: 'footprint', id: fp.id }, footprintSide(fp) === active, padHit ? 0 : 4)
  }
  for (const layer of Object.keys(doc.copper)) {
    if (!copperOn(layer)) continue
    for (const r of doc.copper[layer] ?? []) {
      if (hitRegion(r, world, tol)) offer({ kind: 'copper', id: r.id }, layer === active, 1)
    }
  }
  if (layers?.outline !== false) {
    for (let i = 0; i < doc.outline.length; i++) {
      const poly = doc.outline[i]
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k]
        const b = poly[(k + 1) % poly.length]
        if (pointToSegDist(world, a, b) <= tol) {
          offer({ kind: 'outline', id: 'outline:' + i }, false, 5)
          break
        }
      }
    }
  }
  return best ? (best as { hit: HitResult; score: number }).hit : null
}

function hitRegion(r: CopperRegion, p: Point, tol: number): boolean {
  if (r.points.length === 0) return false
  if (r.shape === 'trace') {
    const w = (r.width ?? r.w ?? 0.2) / 2 + tol
    for (let i = 0; i < r.points.length - 1; i++) {
      if (pointToSegDist(p, r.points[i], r.points[i + 1]) <= w) return true
    }
    if (r.points.length === 1) return dist(p, r.points[0]) <= w
    return false
  }
  if (r.shape === 'polygon') return r.points.length >= 3 && pointInPolygon(p, r.points)
  const c = r.points[0]
  if (r.shape === 'circle') return dist(p, c) <= (r.w ?? 0.4) / 2 + tol
  const hw = (r.w ?? 0.4) / 2 + tol
  const hh = (r.h ?? r.w ?? 0.4) / 2 + tol
  return Math.abs(p.x - c.x) <= hw && Math.abs(p.y - c.y) <= hh
}

export function bend45(a: Point, b: Point): Point[] {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (Math.abs(dx) < 1e-9 || Math.abs(dy) < 1e-9 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 1e-9) {
    return [b]
  }
  if (Math.abs(dx) > Math.abs(dy)) {
    return [{ x: b.x - Math.sign(dx) * Math.abs(dy), y: a.y }, b]
  }
  return [{ x: a.x, y: b.y - Math.sign(dy) * Math.abs(dx) }, b]
}

export function nextNet(doc: PcbDocument): string {
  const nets = new Set<string>()
  for (const t of doc.traces) nets.add(t.net)
  for (const v of doc.vias) nets.add(v.net)
  for (const fp of doc.footprints) for (const p of fp.pads) if (p.net) nets.add(p.net)
  let i = 1
  while (nets.has('N' + i)) i++
  return 'N' + i
}
