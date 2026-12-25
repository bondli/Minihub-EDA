// 用途：PCB 命中测试 / 焊盘世界坐标 / 45° 拐角(bend45) / 自动网络名(nextNet)。
import type { PcbDocument, Point, Footprint, Pad, CopperRegion } from '@/types/pcb'
import { rotate, dist, pointToSegDist, pointInPolygon, fpPoint } from '@/lib/geo'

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

export function findPadAt(doc: PcbDocument, world: Point, tol: number): PadHit | null {
  for (const fp of doc.footprints) {
    for (const pad of fp.pads) {
      const at = padWorldPosition(fp, pad)
      const r = Math.max(pad.w, pad.h) / 2 + tol
      if (dist(world, at) <= r) return { fp, pad, at }
    }
  }
  return null
}

export function hitTest(doc: PcbDocument, world: Point, tol: number): HitResult | null {
  for (const v of doc.vias) {
    if (dist(world, { x: v.x, y: v.y }) <= v.diameter / 2 + tol) return { kind: 'via', id: v.id }
  }
  for (const t of doc.traces) {
    for (let i = 0; i < t.points.length - 1; i++) {
      if (pointToSegDist(world, t.points[i], t.points[i + 1]) <= t.width / 2 + tol) {
        return { kind: 'trace', id: t.id }
      }
    }
  }
  for (const fp of doc.footprints) {
    const rotated = rotate(world, -fp.rotation, { x: fp.x, y: fp.y })
    const local = { x: rotated.x - fp.x, y: rotated.y - fp.y }
    for (const pad of fp.pads) {
      const r = Math.max(pad.w, pad.h) / 2 + tol
      if (Math.abs(local.x - pad.x) <= r && Math.abs(local.y - pad.y) <= r) {
        return { kind: 'footprint', id: fp.id }
      }
    }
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
    if (isFinite(bx1) && local.x >= bx1 - tol && local.x <= bx2 + tol && local.y >= by1 - tol && local.y <= by2 + tol) {
      return { kind: 'footprint', id: fp.id }
    }
  }
  for (const layer of Object.keys(doc.copper)) {
    for (const r of doc.copper[layer] ?? []) {
      if (hitRegion(r, world, tol)) return { kind: 'copper', id: r.id }
    }
  }
  for (let i = 0; i < doc.outline.length; i++) {
    const poly = doc.outline[i]
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k]
      const b = poly[(k + 1) % poly.length]
      if (pointToSegDist(world, a, b) <= tol) return { kind: 'outline', id: 'outline:' + i }
    }
  }
  return null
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