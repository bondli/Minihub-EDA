// 用途：几何/工具函数：uid、rotate、fpPoint、dist、pointToSegDist、snap/snapPoint、pointInPolygon、formatMm、mid。
import type { Point } from '@/types/pcb'

export function uid(prefix = ''): string {
  return prefix + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4)
}

export function rotate(p: Point, deg: number, origin: Point = { x: 0, y: 0 }): Point {
  const r = (deg * Math.PI) / 180
  const dx = p.x - origin.x
  const dy = p.y - origin.y
  return {
    x: origin.x + dx * Math.cos(r) - dy * Math.sin(r),
    y: origin.y + dx * Math.sin(r) + dy * Math.cos(r)
  }
}

/** 元件本地坐标 → 板级坐标。side='bottom' 时先沿 X 轴镜像（从正面看底面元件）。 */
export function fpPoint(fp: { x: number; y: number; rotation: number; side?: 'top' | 'bottom' }, p: Point): Point {
  const r = (fp.rotation * Math.PI) / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  const px = fp.side === 'bottom' ? -p.x : p.x
  return { x: fp.x + px * cos - p.y * sin, y: fp.y + px * sin + p.y * cos }
}

/** 板级坐标 → 元件本地坐标（fpPoint 的逆变换）。 */
export function fpLocalPoint(fp: { x: number; y: number; rotation: number; side?: 'top' | 'bottom' }, world: Point): Point {
  const r = (-fp.rotation * Math.PI) / 180
  const dx = world.x - fp.x
  const dy = world.y - fp.y
  const lx = dx * Math.cos(r) - dy * Math.sin(r)
  const ly = dx * Math.sin(r) + dy * Math.cos(r)
  return { x: fp.side === 'bottom' ? -lx : lx, y: ly }
}

export function footprintSide(fp: { side?: 'top' | 'bottom' }): 'top' | 'bottom' {
  return fp.side === 'bottom' ? 'bottom' : 'top'
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function pointToSegDist(p: Point, a: Point, b: Point): number {
  const l2 = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y)
  if (l2 === 0) return dist(p, a)
  let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2
  t = Math.max(0, Math.min(1, t))
  return dist(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) })
}

export function snap(v: number, grid: number): number {
  return Math.round(v / grid) * grid
}

export function snapPoint(p: Point, grid: number): Point {
  return { x: snap(p.x, grid), y: snap(p.y, grid) }
}

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside
    }
  }
  return inside
}

/** 两线段是否相交（含端点接触与共线重叠）。 */
export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const cross = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const o1 = cross(a, b, c), o2 = cross(a, b, d), o3 = cross(c, d, a), o4 = cross(c, d, b)
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true
  const on = (p: Point, q: Point, r: Point): boolean =>
    Math.min(p.x, q.x) - 1e-9 <= r.x && r.x <= Math.max(p.x, q.x) + 1e-9 &&
    Math.min(p.y, q.y) - 1e-9 <= r.y && r.y <= Math.max(p.y, q.y) + 1e-9
  if (Math.abs(o1) < 1e-9 && on(a, b, c)) return true
  if (Math.abs(o2) < 1e-9 && on(a, b, d)) return true
  if (Math.abs(o3) < 1e-9 && on(c, d, a)) return true
  if (Math.abs(o4) < 1e-9 && on(c, d, b)) return true
  return false
}

/** 多边形面积（mm²，鞋带公式）。 */
export function polygonArea(poly: Point[]): number {
  let s = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j].x * poly[i].y - poly[i].x * poly[j].y
  return Math.abs(s) / 2
}

/** 点到多边形边界（闭合折线）的最短距离；点在多边形内部不计为 0。 */
export function pointToPolygonDistance(p: Point, poly: Point[]): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const d = pointToSegDist(p, poly[i], poly[(i + 1) % poly.length])
    if (d < best) best = d
  }
  return best
}

/** 圆（中心 p、半径 r）是否与实心铜多边形重叠。 */
export function pointTouchesPolygon(p: Point, r: number, poly: Point[]): boolean {
  if (poly.length < 3) return false
  return pointInPolygon(p, poly) || pointToPolygonDistance(p, poly) <= r + 1e-9
}

/** 折线（线宽 2*halfWidth）是否与实心铜多边形重叠：顶点落入、铜皮顶点落在走线上、或线段相交。 */
export function polylineTouchesPolygon(pts: Point[], halfWidth: number, poly: Point[]): boolean {
  if (poly.length < 3 || pts.length === 0) return false
  for (const p of pts) if (pointInPolygon(p, poly)) return true
  for (const p of poly) {
    if (pts.length === 1) {
      if (pointToSegDist(p, pts[0], pts[0]) <= halfWidth + 1e-9) return true
      continue
    }
    for (let i = 0; i < pts.length - 1; i++) {
      if (pointToSegDist(p, pts[i], pts[i + 1]) <= halfWidth + 1e-9) return true
    }
  }
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = 0; j < poly.length; j++) {
      if (segmentsIntersect(pts[i], pts[i + 1], poly[j], poly[(j + 1) % poly.length])) return true
    }
  }
  return false
}

/** 两个实心多边形是否重叠（顶点互含或边相交）。 */
export function polygonsTouch(a: Point[], b: Point[]): boolean {
  if (a.length < 3 || b.length < 3) return false
  for (const p of a) if (pointInPolygon(p, b)) return true
  for (const p of b) if (pointInPolygon(p, a)) return true
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true
    }
  }
  return false
}

export function formatMm(v: number): string {
  return v.toFixed(3) + ' mm'
}

export function mid(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}