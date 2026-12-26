// 用途：Gerber 导入的元件反推：把铜层 flash 焊盘 + Excellon 钻孔 + 丝印几何按位置分组，生成封装（自定义库条目）与引脚编号。
// 说明：Gerber 不含位号/网表，这里只能按几何猜：先按丝印外框（含 0.45mm 容差）圈成元件，没有丝印的再按焊盘阵列（两行对齐=IC、均匀单排=排针）与两两相邻配对，剩下的单独算一个焊盘元件。
import type { Drill, PadShape, Point } from '@/types/pcb'
import type { LibraryComponent, LibraryPadSpec } from '@/types/library'

export interface RawPad {
  side: 'top' | 'bottom'
  x: number
  y: number
  w: number
  h: number
  shape: PadShape
  /** 光圈自带孔（Gerber aperture hole）直径 */
  drill?: number
}

export interface SilkStroke {
  pts: Point[]
  width: number
}

export interface InferredPart {
  side: 'top' | 'bottom'
  origin: Point
  lib: LibraryComponent
  /** 组成该元件的原始焊盘下标（RawPad 数组） */
  padIdx: number[]
}

export interface GerberInferenceResult {
  parts: InferredPart[]
  /** 被识别成元件焊盘的原始焊盘下标（含底层通孔重复盘），应从铜层铜区里移除 */
  consumedPads: number[]
  /** 被匹配到焊盘的钻孔下标，应从 doc.drills 移除，否则导出会重复钻孔 */
  consumedDrills: number[]
  /** 去重后的自定义库条目 */
  components: LibraryComponent[]
  /** 判为过孔的原始焊盘（应从铜区移除，改由 doc.vias 表示） */
  vias: { x: number; y: number; drill: number; diameter: number }[]
}

type Box = { x0: number; y0: number; x1: number; y1: number }

function R3(v: number): number {
  return Math.round(v * 1000) / 1000
}

function pointsBox(pts: Point[]): Box {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of pts) {
    if (p.x < x0) x0 = p.x
    if (p.x > x1) x1 = p.x
    if (p.y < y0) y0 = p.y
    if (p.y > y1) y1 = p.y
  }
  return { x0, y0, x1, y1 }
}

function padBox(p: RawPad): Box {
  return { x0: p.x - p.w / 2, y0: p.y - p.h / 2, x1: p.x + p.w / 2, y1: p.y + p.h / 2 }
}

function hashStr(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

interface SilkIsland {
  strokes: SilkStroke[]
  box: Box
}

function silkIslands(strokes: SilkStroke[]): SilkIsland[] {
  const keep = strokes.filter((s) => {
    if (s.pts.length < 2) return false
    const b = pointsBox(s.pts)
    return Math.max(b.x1 - b.x0, b.y1 - b.y0) >= 0.35
  })
  const n = keep.length
  if (n === 0) return []
  const boxes = keep.map((s) => {
    const b = pointsBox(s.pts)
    const m = Math.max(s.width, 0.15) / 2 + 0.15
    return { x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m }
  })
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (i: number): number => {
    let r = i
    while (parent[r] !== r) r = parent[r]
    while (parent[i] !== r) {
      const next = parent[i]
      parent[i] = r
      i = next
    }
    return r
  }
  const union = (a: number, b: number): void => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[ra] = rb
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = boxes[i]
      const b = boxes[j]
      if (a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0) continue
      union(i, j)
    }
  }
  const groups = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const r = find(i)
    const arr = groups.get(r) ?? []
    arr.push(i)
    groups.set(r, arr)
  }
  return [...groups.values()].map((ids) => ({
    strokes: ids.map((i) => keep[i]),
    box: pointsBox(ids.flatMap((i) => keep[i].pts))
  }))
}

function uniformPitch(xs: number[]): number | null {
  if (xs.length < 2) return null
  const sorted = [...xs].sort((a, b) => a - b)
  const gaps: number[] = []
  for (let i = 1; i < sorted.length; i++) gaps.push(sorted[i] - sorted[i - 1])
  const min = Math.min(...gaps)
  const max = Math.max(...gaps)
  if (min < 0.4) return null
  if (max > min * 1.1 + 0.02) return null
  return gaps.reduce((s, g) => s + g, 0) / gaps.length
}

/** 没有丝印的焊盘按阵列/相邻配对聚类，返回 RawPad 下标分组。 */
function clusterUnclaimed(plist: RawPad[], idx: number[]): number[][] {
  const used = new Set<number>()
  const out: number[][] = []
  interface Row {
    y: number
    items: number[]
  }
  const rows: Row[] = []
  for (let i = 0; i < plist.length; i++) {
    const row = rows.find((r) => Math.abs(r.y - plist[i].y) <= 0.45)
    if (row) row.items.push(i)
    else rows.push({ y: plist[i].y, items: [i] })
  }
  for (const r of rows) r.items.sort((a, b) => plist[a].x - plist[b].x)
  rows.sort((a, b) => a.y - b.y)
  // 两行等数且 x 对齐（≥3 个一排）→ 芯片
  for (let a = 0; a < rows.length; a++) {
    for (let b = a + 1; b < rows.length; b++) {
      const A = rows[a].items.filter((i) => !used.has(i))
      const B = rows[b].items.filter((i) => !used.has(i))
      if (A.length < 3 || A.length !== B.length) continue
      if (!A.every((ia, k) => Math.abs(plist[ia].x - plist[B[k]].x) <= 0.3)) continue
      if (uniformPitch(A.map((i) => plist[i].x)) === null) continue
      for (const i of [...A, ...B]) used.add(i)
      out.push([...B, ...A].map((i) => idx[i]))
    }
  }
  // 均匀单排 → 排针 / 阵列
  for (const r of rows) {
    const rest = r.items.filter((i) => !used.has(i))
    if (rest.length < 2) continue
    const pitch = uniformPitch(rest.map((i) => plist[i].x))
    if (pitch === null || pitch < 1.0 || pitch > 6.0) continue
    if (rest.length === 2 && pitch < 1.8) continue
    for (const i of rest) used.add(i)
    out.push(rest.map((i) => idx[i]))
  }
  // 相邻两个焊盘配对（电阻/电容等）
  const rem = plist.map((_, i) => i)
  for (const i of rem) {
    if (used.has(i)) continue
    const p = plist[i]
    let best = -1
    let bestD = Infinity
    for (const j of rem) {
      if (j === i || used.has(j)) continue
      const q = plist[j]
      if (Math.abs(p.y - q.y) > 0.45 && Math.abs(p.x - q.x) > 0.45) continue
      const d = Math.hypot(p.x - q.x, p.y - q.y)
      if (d < 1.0 || d > 6.5) continue
      if (d < bestD) {
        bestD = d
        best = j
      }
    }
    if (best >= 0) {
      used.add(i)
      used.add(best)
      out.push([idx[i], idx[best]])
    }
  }
  // 单个焊盘 → 单引脚元件
  for (let i = 0; i < plist.length; i++) {
    if (!used.has(i)) out.push([idx[i]])
  }
  return out
}

/** 引脚编号顺序：按行（y）从上到下，行内 x 升序；偶数行反向（两排芯片逆时针蛇形编号）。 */
function orderPins(pts: Point[]): number[] {
  const idx = pts.map((_, i) => i)
  if (idx.length <= 1) return idx
  interface Row {
    y: number
    items: number[]
  }
  const rows: Row[] = []
  for (const i of idx) {
    const row = rows.find((r) => Math.abs(r.y - pts[i].y) <= 0.45)
    if (row) row.items.push(i)
    else rows.push({ y: pts[i].y, items: [i] })
  }
  rows.sort((a, b) => a.y - b.y)
  for (const r of rows) r.items.sort((a, b) => pts[a].x - pts[b].x)
  const out: number[] = []
  rows.forEach((r, ri) => {
    out.push(...(ri % 2 === 1 ? [...r.items].reverse() : r.items))
  })
  return out
}

export function inferGerberParts(input: {
  pads: RawPad[]
  silk: Record<'top' | 'bottom', SilkStroke[]>
  drills: Drill[]
}): GerberInferenceResult {
  const pads = input.pads
  const drills = input.drills
  const n = pads.length
  const consumedDrills: number[] = []

  // 1) 钻孔配焊盘：先顶层后底层（通孔元件默认落到顶层）
  const padDrill = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const d = pads[i].drill
    if (d && d > 0) padDrill.set(i, d)
  }
  const usedDrill = new Set<number>()
  const contains = (p: RawPad, x: number, y: number): boolean =>
    Math.abs(x - p.x) <= p.w / 2 + 0.06 && Math.abs(y - p.y) <= p.h / 2 + 0.06
  for (const side of ['top', 'bottom'] as const) {
    for (let di = 0; di < drills.length; di++) {
      if (usedDrill.has(di)) continue
      const d = drills[di]
      if (!(d.diameter > 0)) continue
      let best = -1
      let bestD = Infinity
      for (let pi = 0; pi < n; pi++) {
        const p = pads[pi]
        if (p.side !== side) continue
        if (!contains(p, d.x, d.y)) continue
        if (d.diameter > Math.min(p.w, p.h) + 0.35) continue
        const dd = Math.hypot(p.x - d.x, p.y - d.y)
        if (dd < bestD) {
          bestD = dd
          best = pi
        }
      }
      if (best >= 0) {
        // 光圈自带孔（padDrill 已有值）时外部钻孔只是同一孔的重复记录：仍记为已消费，避免重复钻孔
        if (!padDrill.has(best)) padDrill.set(best, d.diameter)
        usedDrill.add(di)
        consumedDrills.push(di)
      }
    }
  }

  // 1b) 带孔小圆盘（过孔样式：直径 ≤1.35mm、孔径 ≤0.75mm）单独当做过孔，不参与元件分组
  const vias: { x: number; y: number; drill: number; diameter: number }[] = []
  const viaPads = new Set<number>()
  for (let i = 0; i < n; i++) {
    const p = pads[i]
    const drill = padDrill.get(i)
    if (!drill || drill <= 0) continue
    if (p.shape !== 'circle') continue
    if (p.w > 1.35 || drill > 0.75) continue
    viaPads.add(i)
    if (!vias.some((v) => Math.abs(v.x - p.x) <= 0.05 && Math.abs(v.y - p.y) <= 0.05)) {
      vias.push({ x: p.x, y: p.y, drill, diameter: p.w })
    }
  }

  // 2) 通孔焊盘底面重复盘：与已带孔的顶层焊盘重合的底层盘并入顶层焊盘
  const absorbed = new Set<number>()
  for (let i = 0; i < n; i++) {
    const p = pads[i]
    if (p.side !== 'bottom') continue
    const tw = pads.findIndex((q, qi) => {
      if (q.side !== 'top') return false
      const qd = padDrill.get(qi)
      if (!qd || qd <= 0) return false
      return Math.abs(q.x - p.x) <= 0.1 && Math.abs(q.y - p.y) <= 0.1
    })
    if (tw >= 0) absorbed.add(i)
  }

  const alive: number[] = []
  for (let i = 0; i < n; i++) {
    if (absorbed.has(i)) continue
    if (viaPads.has(i)) continue
    const p = pads[i]
    if (!(p.w > 0.05 && p.h > 0.05)) continue
    alive.push(i)
  }

  // 3) 分组：先按丝印岛（最小外框优先），剩下的按焊盘阵列/相邻配对
  interface Group {
    side: 'top' | 'bottom'
    idx: number[]
    strokes: SilkStroke[]
  }
  const groups: Group[] = []
  const claimed = new Set<number>()
  for (const side of ['top', 'bottom'] as const) {
    const sideIdx = alive.filter((i) => pads[i].side === side)
    if (sideIdx.length === 0) continue
    const islands = silkIslands(input.silk[side] ?? [])
    const byIsland: number[][] = islands.map(() => [])
    for (const pi of sideIdx) {
      const p = pads[pi]
      let best = -1
      let bestArea = Infinity
      islands.forEach((isl, k) => {
        const e = 0.45
        if (p.x < isl.box.x0 - e || p.x > isl.box.x1 + e || p.y < isl.box.y0 - e || p.y > isl.box.y1 + e) return
        const area = (isl.box.x1 - isl.box.x0) * (isl.box.y1 - isl.box.y0)
        if (area < bestArea) {
          bestArea = area
          best = k
        }
      })
      if (best >= 0) byIsland[best].push(pi)
    }
    islands.forEach((isl, k) => {
      if (byIsland[k].length === 0) return
      for (const pi of byIsland[k]) claimed.add(pi)
      groups.push({ side, idx: byIsland[k], strokes: isl.strokes })
    })
    const rest = sideIdx.filter((i) => !claimed.has(i))
    const restPads = rest.map((i) => pads[i])
    for (const g of clusterUnclaimed(restPads, rest)) {
      for (const i of g) claimed.add(i)
      groups.push({ side, idx: g, strokes: [] })
    }
  }

  // 4) 生成封装（按本地几何去重）
  const consumedPads: number[] = [...absorbed, ...viaPads]
  const partKeyToLib = new Map<string, LibraryComponent>()
  const components: LibraryComponent[] = []
  const nameOwners = new Map<string, string>()
  const parts: InferredPart[] = []

  for (const g of groups) {
    if (g.idx.length === 0) continue
    consumedPads.push(...g.idx)
    const boxes = g.idx.map((i) => padBox(pads[i]))
    const corners: Point[] = []
    for (const b of boxes) corners.push({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 })
    for (const s of g.strokes) corners.push(...s.pts)
    const bb = pointsBox(corners)
    const origin = { x: R3((bb.x0 + bb.x1) / 2), y: R3((bb.y0 + bb.y1) / 2) }
    const mirror = g.side === 'bottom'
    const lx = (x: number): number => R3(mirror ? -(x - origin.x) : x - origin.x)
    const ly = (y: number): number => R3(y - origin.y)
    // 底层元件从背面看：X 取反后编号，引脚号才与该元件原本的朝向一致（放置时 fpPoint 会再镜像回来）
    const pts = g.idx.map((i) => ({ x: mirror ? -pads[i].x : pads[i].x, y: pads[i].y }))
    const order = orderPins(pts)
    const libPads: LibraryPadSpec[] = order.map((k, pos) => {
      const p = pads[g.idx[k]]
      const spec: LibraryPadSpec = {
        shape: p.shape,
        x: lx(p.x),
        y: ly(p.y),
        w: R3(p.w),
        h: R3(p.h),
        pin: String(pos + 1)
      }
      const drill = padDrill.get(g.idx[k])
      if (drill && drill > 0) spec.drill = R3(drill)
      return spec
    })
    const silkLocal: Point[][] = g.strokes.map((s) => s.pts.map((pt) => ({ x: lx(pt.x), y: ly(pt.y) })))

    const nPins = libPads.length
    const wmm = R3(bb.x1 - bb.x0)
    const hmm = R3(bb.y1 - bb.y0)
    let pitch = Infinity
    for (let a = 0; a < g.idx.length; a++) {
      for (let b = a + 1; b < g.idx.length; b++) {
        const p = pads[g.idx[a]]
        const q = pads[g.idx[b]]
        const d = Math.hypot(p.x - q.x, p.y - q.y)
        if (d > 0.05 && d < pitch) pitch = d
      }
    }
    // 行数（判断是否单排连接器）
    const rowYs: number[] = []
    for (const p of pts) {
      if (!rowYs.some((y) => Math.abs(y - p.y) <= 0.45)) rowYs.push(p.y)
    }
    const singleRow = rowYs.length === 1 && nPins >= 2
    const refPrefix = nPins === 1 ? 'TP' : singleRow && nPins >= 3 && pitch >= 1.9 ? 'J' : nPins === 2 ? 'R' : nPins === 3 ? 'Q' : 'U'

    // 去重键：顶/底同一封装互为 X 镜像，取两种镜像写法里字典序较小的一个作为规范键
    const keyA = JSON.stringify({
      pads: libPads.map((p) => [p.shape, p.x, p.y, p.w, p.h, p.drill ?? 0]),
      silk: silkLocal.map((poly) => poly.map((pt) => [pt.x, pt.y]))
    })
    const keyB = JSON.stringify({
      pads: libPads.map((p) => [p.shape, -p.x, p.y, p.w, p.h, p.drill ?? 0]),
      silk: silkLocal.map((poly) => poly.map((pt) => [-pt.x, pt.y]))
    })
    const key = keyA <= keyB ? keyA : keyB
    let lib = partKeyToLib.get(key)
    if (!lib) {
      const id = 'gerber-' + hashStr(key)
      const baseName = 'Gerber 导入 ' + nPins + 'P ' + wmm + '×' + hmm + 'mm'
      let name = baseName
      const owner = nameOwners.get(baseName)
      if (owner && owner !== id) {
        let k = 2
        while (nameOwners.has(baseName + ' #' + k)) k++
        name = baseName + ' #' + k
      }
      nameOwners.set(name, id)
      nameOwners.set(baseName, nameOwners.get(baseName) ?? id)
      const params: Record<string, string> = {
        封装: wmm + '×' + hmm + 'mm',
        焊盘数: String(nPins),
        来源: 'Gerber 导入'
      }
      if (isFinite(pitch)) params['焊盘间距'] = R3(pitch) + 'mm'
      lib = {
        id,
        category: 'custom',
        refPrefix,
        name,
        value: '',
        footprint: { name: 'Gerber-' + nPins + 'P-' + wmm + 'x' + hmm + 'mm', pads: libPads, silkscreen: silkLocal },
        params,
        tags: ['Gerber 导入', '导入封装']
      }
      partKeyToLib.set(key, lib)
      components.push(lib)
      // 记下名字占用（冲突时加序号）
      if (name === baseName) nameOwners.set(baseName, id)
    }
    parts.push({ side: g.side, origin, lib, padIdx: [...g.idx] })
  }
  return { parts, consumedPads, consumedDrills, components, vias }
}
