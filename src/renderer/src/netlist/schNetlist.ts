// 用途：从原理图提取网表：按几何连接（引脚 / 导线端点落在线段上 / 标签 / 电源符号）把引脚分组为网络。
import type { SchComponent, SchDocument, SchPoint } from '@/types/sch'
import { dist, pointToSegDist } from '@/lib/geo'

export interface SchNetPin {
  ref: string
  pin: string
  compId: string
}
export interface SchNet {
  name: string
  auto: boolean
  pins: SchNetPin[]
}
export interface SchNetlist {
  nets: SchNet[]
  warnings: string[]
}

const EPS = 0.3
const LABEL_EPS = 0.9

function rot(p: SchPoint, deg: number): SchPoint {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }
}

export function schPinWorld(comp: SchComponent, pin: SchPoint): SchPoint {
  const p = rot(pin, comp.rotation)
  return { x: comp.x + p.x, y: comp.y + p.y }
}

export function isPowerSymbol(comp: SchComponent): boolean {
  return comp.kind === 'gnd' || comp.kind === 'vcc'
}

export function powerNetName(comp: SchComponent): string {
  const v = String(comp.value ?? '').trim()
  if (v) return v.toUpperCase()
  return comp.kind === 'gnd' ? 'GND' : 'VCC'
}

class DSU {
  private parent = new Map<string, string>()
  find(x: string): string {
    let r = this.parent.get(x) ?? x
    if (r === x) {
      this.parent.set(x, x)
      return x
    }
    const p = this.find(r)
    this.parent.set(x, p)
    return p
  }
  union(a: string, b: string): void {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent.set(ra, rb)
  }
}

interface PinRef { node: string; comp: SchComponent; pinName: string; at: SchPoint; power: boolean }

const cache = new WeakMap<SchDocument, SchNetlist>()

export function extractNetlist(doc: SchDocument): SchNetlist {
  const hit = cache.get(doc)
  if (hit) return hit
  const dsu = new DSU()
  const pins: PinRef[] = []
  const wireNodes: { id: string; x: number; y: number }[][] = []
  const segs: { a: { x: number; y: number; node: string }; b: { x: number; y: number; node: string }; wire: number }[] = []

  for (const w of doc.wires) {
    const nodes = w.points.map((p, i) => ({ id: 'W|' + w.id + '|' + i, x: p.x, y: p.y }))
    wireNodes.push(nodes)
    for (let i = 0; i < nodes.length - 1; i++) {
      dsu.union(nodes[i].id, nodes[i + 1].id)
      segs.push({ a: { x: nodes[i].x, y: nodes[i].y, node: nodes[i].id }, b: { x: nodes[i + 1].x, y: nodes[i + 1].y, node: nodes[i + 1].id }, wire: wireNodes.length - 1 })
    }
    if (nodes.length === 1) dsu.find(nodes[0].id)
  }

  for (const c of doc.components) {
    for (const pin of c.pins ?? []) {
      const node = 'P|' + c.id + '|' + pin.name
      dsu.find(node)
      pins.push({ node, comp: c, pinName: pin.name, at: schPinWorld(c, pin), power: isPowerSymbol(c) })
    }
  }

  // 导线端点落在另一条导线的线段上（或两条导线端点重合）视为连接
  for (let i = 0; i < wireNodes.length; i++) {
    for (const a of wireNodes[i]) {
      for (const s of segs) {
        if (s.wire === i) continue
        if (pointToSegDist({ x: a.x, y: a.y }, { x: s.a.x, y: s.a.y }, { x: s.b.x, y: s.b.y }) <= EPS) dsu.union(a.id, s.a.node)
      }
    }
  }

  // 引脚落在导线上 / 引脚与引脚重合
  for (const p of pins) {
    for (const s of segs) {
      if (pointToSegDist(p.at, { x: s.a.x, y: s.a.y }, { x: s.b.x, y: s.b.y }) <= EPS) dsu.union(p.node, s.a.node)
    }
  }
  for (let i = 0; i < pins.length; i++) {
    for (let j = i + 1; j < pins.length; j++) {
      if (dist(pins[i].at, pins[j].at) <= EPS) dsu.union(pins[i].node, pins[j].node)
    }
  }

  // 标签与电源符号：作为网络名；同名网络合并为同一网络（EDA 惯例）
  const namesByNode: { name: string; node: string }[] = []
  for (const c of doc.components) {
    if (!isPowerSymbol(c)) continue
    const pin = (c.pins ?? [])[0]
    if (!pin) continue
    namesByNode.push({ name: powerNetName(c), node: 'P|' + c.id + '|' + pin.name })
  }
  const warnings: string[] = []
  const floatingLabels: { text: string; node: string }[] = []
  for (const lb of doc.labels) {
    const text = String(lb.text ?? '').trim()
    if (!text) continue
    const at = { x: lb.x, y: lb.y }
    let target: string | null = null
    let best = LABEL_EPS
    for (const p of pins) {
      const d = dist(at, p.at)
      if (d <= best) {
        best = d
        target = p.node
      }
    }
    for (const s of segs) {
      const d = pointToSegDist(at, { x: s.a.x, y: s.a.y }, { x: s.b.x, y: s.b.y })
      if (d <= best) {
        best = d
        target = s.a.node
      }
    }
    const node = target ?? 'L|' + lb.id
    if (!target) floatingLabels.push({ text, node })
    dsu.find(node)
    namesByNode.push({ name: text, node })
  }
  const firstNodeByName = new Map<string, string>()
  for (const n of namesByNode) {
    const prev = firstNodeByName.get(n.name)
    if (prev) dsu.union(prev, n.node)
    else firstNodeByName.set(n.name, n.node)
  }

  interface Group { names: string[]; pins: PinRef[] }
  const groups = new Map<string, Group>()
  const gOf = (node: string, create: boolean): Group | undefined => {
    const root = dsu.find(node)
    let g = groups.get(root)
    if (!g && create) {
      g = { names: [], pins: [] }
      groups.set(root, g)
    }
    return g
  }
  for (const n of namesByNode) {
    const g = gOf(n.node, true) as Group
    if (!g.names.includes(n.name)) g.names.push(n.name)
  }
  for (const p of pins) {
    const g = gOf(p.node, true) as Group
    g.pins.push(p)
  }

  for (const fl of floatingLabels) {
    const g = gOf(fl.node, false)
    if (!g || g.pins.filter((p) => !p.power).length === 0) warnings.push('网络标签「' + fl.text + '」没有连接到任何引脚')
  }

  const usedNames = new Set<string>()
  for (const g of groups.values()) for (const n of g.names) usedNames.add(n)
  let autoSeq = 1
  const nextAuto = (): string => {
    let n = 'N' + autoSeq++
    while (usedNames.has(n)) n = 'N' + autoSeq++
    usedNames.add(n)
    return n
  }

  const named: SchNet[] = []
  const autos: { name: string; pins: SchNetPin[] }[] = []
  for (const g of groups.values()) {
    const realPins = g.pins.filter((p) => !p.power)
    if (g.names.length > 0) {
      const name = g.names[0]
      if (g.names.length > 1) warnings.push('同一网络出现多个名称：' + g.names.join(' / ') + '，已采用「' + name + '」')
      if (realPins.length === 0) continue
      named.push({
        name,
        auto: false,
        pins: realPins.map((p) => ({ ref: p.comp.ref, pin: p.pinName, compId: p.comp.id })).sort(cmpPin)
      })
    } else if (realPins.length >= 2) {
      autos.push({
        name: nextAuto(),
        pins: realPins.map((p) => ({ ref: p.comp.ref, pin: p.pinName, compId: p.comp.id })).sort(cmpPin)
      })
    }
  }
  named.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  autos.sort((a, b) => cmpPin(a.pins[0], b.pins[0]))
  const out: SchNetlist = {
    nets: [...named, ...autos.map((a) => ({ name: a.name, auto: true, pins: a.pins }))],
    warnings
  }
  cache.set(doc, out)
  return out
}

function cmpPin(a: SchNetPin, b: SchNetPin): number {
  const ra = refKey(a.ref)
  const rb = refKey(b.ref)
  if (ra[0] !== rb[0]) return ra[0] < rb[0] ? -1 : 1
  if (ra[1] !== rb[1]) return ra[1] - rb[1]
  const pa = parseInt(a.pin, 10)
  const pb = parseInt(b.pin, 10)
  if (!Number.isNaN(pa) && !Number.isNaN(pb) && pa !== pb) return pa - pb
  return a.pin < b.pin ? -1 : a.pin > b.pin ? 1 : 0
}
function refKey(ref: string): [string, number] {
  const m = /^([A-Za-z_]+)(\d+)$/.exec(ref)
  return m ? [m[1].toUpperCase(), parseInt(m[2], 10)] : [ref.toUpperCase(), 0]
}
