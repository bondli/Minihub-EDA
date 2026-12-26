// 用途：PCB 连通性分析：按焊盘/走线/过孔的几何接触 + 同一网络分组，生成未连通网络的飞线并汇总网络状态。
import type { PcbDocument, Point } from '@/types/pcb'
import { dist, fpPoint, footprintSide, pointToSegDist, pointTouchesPolygon, polylineTouchesPolygon, polygonsTouch } from '@/lib/geo'
import { layersOf } from '@/types/layers'

export interface Ratline {
  net: string
  a: Point
  b: Point
}
export interface PcbNetStatus {
  name: string
  pins: string[]
  pinCount: number
  connected: boolean
  ratlineCount: number
}
export interface PcbConnectivity {
  nets: PcbNetStatus[]
  ratlines: Ratline[]
  openNets: number
  noNetPads: number
  noNetTraces: number
  noNetVias: number
}

const EPS = 0.01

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

interface PadItem { kind: 'pad'; id: string; net: string; layers: Set<string>; center: Point; r: number; label: string }
interface TraceItem { kind: 'trace'; id: string; net: string; layers: Set<string>; width: number; pts: Point[] }
interface ViaItem { kind: 'via'; id: string; net: string; layers: Set<string>; center: Point; r: number }
/** 铺铜多边形（实心铜）：与同网络、同层的焊盘/走线/过孔/另一块铜皮几何重叠即视为连通。 */
interface RegionItem { kind: 'region'; id: string; net: string; layers: Set<string>; pts: Point[] }
type Item = PadItem | TraceItem | ViaItem | RegionItem

function polylineDistance(p: Point[], q: Point[]): number {
  let best = Infinity
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < q.length - 1; j++) {
      const d = pointToSegDist(p[i], q[j], q[j + 1])
      if (d < best) best = d
    }
  }
  return best
}

function pointPolylineDistance(p: Point, pts: Point[]): number {
  if (pts.length === 1) return dist(p, pts[0])
  let best = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    const d = pointToSegDist(p, pts[i], pts[i + 1])
    if (d < best) best = d
  }
  return best
}

function shareLayer(a: Set<string>, b: Set<string>): boolean {
  for (const l of a) if (b.has(l)) return true
  return false
}

function touches(a: Item, b: Item): boolean {
  if (!shareLayer(a.layers, b.layers)) return false
  if (a.kind === 'region' || b.kind === 'region') {
    const reg = a.kind === 'region' ? a : (b as RegionItem)
    const other = a.kind === 'region' ? b : a
    if (other.kind === 'region') return polygonsTouch(reg.pts, other.pts)
    if (other.kind === 'trace') return polylineTouchesPolygon(other.pts, other.width / 2, reg.pts)
    return pointTouchesPolygon(other.center, other.r, reg.pts)
  }
  if (a.kind === 'trace' && b.kind === 'trace') {
    const wa = a.width / 2
    const wb = b.width / 2
    const d = Math.min(polylineDistance(a.pts, b.pts), polylineDistance(b.pts, a.pts))
    return d <= wa + wb + EPS
  }
  if (a.kind === 'trace' && b.kind !== 'trace') return pointPolylineDistance(b.center, a.pts) <= a.width / 2 + b.r + EPS
  if (b.kind === 'trace' && a.kind !== 'trace') return pointPolylineDistance(a.center, b.pts) <= b.width / 2 + a.r + EPS
  const ca = (a as PadItem | ViaItem).center
  const cb = (b as PadItem | ViaItem).center
  return dist(ca, cb) <= (a as PadItem | ViaItem).r + (b as PadItem | ViaItem).r + EPS
}

const cache = new WeakMap<PcbDocument, PcbConnectivity>()

export function getPcbConnectivity(doc: PcbDocument): PcbConnectivity {
  const hit = cache.get(doc)
  if (hit) return hit
  const stack = layersOf(doc)
  const allLayers = new Set(stack)
  const dsu = new DSU()
  const itemsByNet = new Map<string, Item[]>()
  const padItems: PadItem[] = []
  let noNetPads = 0
  let noNetTraces = 0
  let noNetVias = 0

  const add = (net: string, item: Item): void => {
    const arr = itemsByNet.get(net)
    if (arr) arr.push(item)
    else itemsByNet.set(net, [item])
    dsu.find(item.id)
  }

  for (const fp of doc.footprints) {
    const side = footprintSide(fp)
    for (const pad of fp.pads) {
      const net = String(pad.net ?? '').trim()
      if (!net) {
        noNetPads++
        continue
      }
      const center = fpPoint(fp, { x: pad.x, y: pad.y })
      const through = !!(pad.drill && pad.drill > 0)
      const layers = through ? allLayers : new Set<string>([side])
      const r = pad.shape === 'circle' ? pad.w / 2 : Math.hypot(pad.w, pad.h) / 2
      const it: PadItem = { kind: 'pad', id: 'p:' + fp.id + ':' + pad.id, net, layers, center, r, label: fp.ref + '.' + (pad.pin ?? '') }
      padItems.push(it)
      add(net, it)
    }
  }
  for (const tr of doc.traces) {
    const net = String(tr.net ?? '').trim()
    if (!net) {
      noNetTraces++
      continue
    }
    add(net, { kind: 'trace', id: 't:' + tr.id, net, layers: new Set<string>([tr.layer]), width: tr.width, pts: tr.points })
  }
  for (const via of doc.vias) {
    const net = String(via.net ?? '').trim()
    if (!net) {
      noNetVias++
      continue
    }
    add(net, { kind: 'via', id: 'v:' + via.id, net, layers: allLayers, center: { x: via.x, y: via.y }, r: via.diameter / 2 })
  }

  // 铺铜多边形：带网络且有效（≥3 点）的才参与连通性
  for (const layer of Object.keys(doc.copper)) {
    for (const r of doc.copper[layer] ?? []) {
      const net = String(r.net ?? '').trim()
      if (!net || r.shape !== 'polygon' || r.points.length < 3) continue
      add(net, { kind: 'region', id: 'c:' + r.id, net, layers: new Set<string>([layer]), pts: r.points })
    }
  }

  const ratlines: Ratline[] = []
  const nets: PcbNetStatus[] = []
  const netNames = [...itemsByNet.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  for (const net of netNames) {
    const items = itemsByNet.get(net) as Item[]
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        if (touches(items[i], items[j])) dsu.union(items[i].id, items[j].id)
      }
    }
    const pads = items.filter((it): it is PadItem => it.kind === 'pad')
    if (pads.length === 0) continue
    // 每个 pad 当前所属连通块；块之间用最近一对焊盘生成飞线（Prim 式合并直到只剩一块）
    const comp = new Map<string, string>()
    for (const p of pads) comp.set(p.id, dsu.find(p.id))
    let compCount = new Set(comp.values()).size
    let ratCount = 0
    while (compCount > 1) {
      let best = Infinity
      let bi = -1
      let bj = -1
      for (let i = 0; i < pads.length; i++) {
        for (let j = i + 1; j < pads.length; j++) {
          if (comp.get(pads[i].id) === comp.get(pads[j].id)) continue
          const d = dist(pads[i].center, pads[j].center)
          if (d < best) {
            best = d
            bi = i
            bj = j
          }
        }
      }
      if (bi < 0 || bj < 0) break
      const from = comp.get(pads[bj].id) as string
      const to = comp.get(pads[bi].id) as string
      for (const [k, v] of comp) if (v === from) comp.set(k, to)
      ratlines.push({ net, a: { ...pads[bi].center }, b: { ...pads[bj].center } })
      ratCount++
      compCount--
    }
    nets.push({
      name: net,
      pins: pads.map((p) => p.label).sort(),
      pinCount: pads.length,
      connected: ratCount === 0,
      ratlineCount: ratCount
    })
  }

  const out: PcbConnectivity = {
    nets,
    ratlines,
    openNets: nets.filter((n) => !n.connected).length,
    noNetPads,
    noNetTraces,
    noNetVias
  }
  cache.set(doc, out)
  return out
}
