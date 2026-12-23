// 用途：PCB 几何工具（与前端 lib/geo.ts、editor/tools.ts、types/layers.ts 同构）。
import { randomBytes } from 'node:crypto'
import type { Footprint, Pad, PcbDocument, Point } from './types.js'

export const DEFAULT_LAYERS = ['top', 'bottom']

export function uid(prefix = ''): string {
  return prefix + randomBytes(4).toString('hex') + Date.now().toString(36).slice(-4)
}

export function num(v: number): number {
  return Math.round(v * 1000) / 1000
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

export function fpPoint(fp: { x: number; y: number; rotation: number }, p: Point): Point {
  const r = (fp.rotation * Math.PI) / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  return { x: fp.x + p.x * cos - p.y * sin, y: fp.y + p.x * sin + p.y * cos }
}

export function padWorldPosition(fp: Footprint, pad: Pad): Point {
  return fpPoint(fp, { x: pad.x, y: pad.y })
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

export function stackOf(count: number): string[] {
  const n = Math.max(2, Math.min(32, Math.round(count)))
  if (n <= 2) return ['top', 'bottom']
  const mid: string[] = []
  for (let i = 1; i <= n - 2; i++) mid.push('inner' + i)
  return ['top', ...mid, 'bottom']
}

export function layersOf(doc: { layers?: unknown } | null | undefined): string[] {
  const l = doc ? doc.layers : undefined
  if (Array.isArray(l) && l.length >= 2 && l[0] === 'top' && l[l.length - 1] === 'bottom' && l.every((x) => typeof x === 'string')) {
    return l as string[]
  }
  return DEFAULT_LAYERS
}

export function layerLabel(id: string): string {
  if (id === 'top') return '顶层'
  if (id === 'bottom') return '底层'
  const m = /^inner(\d+)$/.exec(id)
  return m ? '内层' + m[1] : id
}

export function nextNet(doc: PcbDocument): string {
  const nets = new Set<string>()
  for (const t of doc.traces) nets.add(t.net)
  for (const v of doc.vias) if (v.net) nets.add(v.net)
  for (const fp of doc.footprints) for (const p of fp.pads) if (p.net) nets.add(p.net)
  let i = 1
  while (nets.has('N' + i)) i++
  return 'N' + i
}

export function boardBBox(doc: PcbDocument): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const poly of doc.outline) {
    for (const p of poly) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null
}

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function defaultPcb(name: string): PcbDocument {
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
    rules: { defaultTraceWidth: 0.3, defaultClearance: 0.2, defaultViaDrill: 0.4, defaultViaDiameter: 0.8 }
  }
}

export function defaultSch(name: string): Record<string, unknown> {
  return {
    format: 'minihub-sch',
    version: 1,
    name,
    updatedAt: Date.now(),
    components: [],
    wires: [],
    labels: []
  }
}
