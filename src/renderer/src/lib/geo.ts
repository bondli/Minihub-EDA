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

export function formatMm(v: number): string {
  return v.toFixed(3) + ' mm'
}

export function mid(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}