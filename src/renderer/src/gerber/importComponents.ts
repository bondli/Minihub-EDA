// 用途：Gerber 导入的元件反推：把铜层 flash 焊盘 + Excellon 钻孔 + 丝印几何按位置分组，生成封装（自定义库条目）与引脚编号。
// 说明：Gerber 不含位号/网表，这里只能按几何猜：只按焊盘几何聚类（四边/双排 IC、SOT、排针、两两配对=电阻电容、单焊盘=测试点），再把丝印挂到最近的元件上。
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
  /** 已知的引脚网络（飞针测试文件提供时才有）：引脚号 → 网络名 */
  nets?: Record<string, string>
  /** 已知的位号（飞针测试文件提供时才有） */
  ref?: string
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

export interface SilkIsland {
  strokes: SilkStroke[]
  box: Box
}

export function silkIslands(strokes: SilkStroke[]): SilkIsland[] {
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

/** 等距判定：返回平均间距；间距过小或不均匀返回 null。 */
function uniformPitch(vals: number[]): number | null {
  if (vals.length < 2) return null
  const sorted = [...vals].sort((a, b) => a - b)
  const gaps: number[] = []
  for (let i = 1; i < sorted.length; i++) gaps.push(sorted[i] - sorted[i - 1])
  const min = Math.min(...gaps)
  const max = Math.max(...gaps)
  if (min < 0.35) return null
  if (max > min * 1.12 + 0.03) return null
  return gaps.reduce((s, g) => s + g, 0) / gaps.length
}

type Line = { pos: number; items: number[] }

/** 把焊盘按直线聚类：axis 'y' 得到横排（行内按 x 排序），axis 'x' 得到竖列（列内按 y 排序）。 */
function clusterLines(plist: RawPad[], axis: 'x' | 'y'): Line[] {
  const lines: Line[] = []
  for (let i = 0; i < plist.length; i++) {
    const v = axis === 'x' ? plist[i].x : plist[i].y
    const ln = lines.find((l) => Math.abs(l.pos - v) <= 0.25)
    if (ln) ln.items.push(i)
    else lines.push({ pos: v, items: [i] })
  }
  for (const l of lines) l.items.sort((a, b) => (axis === 'x' ? plist[a].y - plist[b].y : plist[a].x - plist[b].x))
  lines.sort((a, b) => a.pos - b.pos)
  return lines
}

type Run = { horizontal: boolean; items: number[]; pitch: number }

function closeSize(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(a, b) * 0.2 + 0.08
}

function sizeClose(a: RawPad, b: RawPad): boolean {
  return closeSize(a.w, b.w) && closeSize(a.h, b.h)
}

function samePad(a: RawPad, b: RawPad): boolean {
  return a.shape === b.shape && sizeClose(a, b)
}

/** 接近正方形（圆盘 / 方盘）：排针的第 1 脚常是方盘，其余是圆盘，形状不同但同属一种焊盘。 */
function squareIsh(p: RawPad): boolean {
  return Math.abs(p.w - p.h) <= Math.max(p.w, p.h) * 0.12 + 0.05
}

function padAlike(a: RawPad, b: RawPad): boolean {
  if (samePad(a, b)) return true
  return sizeClose(a, b) && squareIsh(a) && squareIsh(b)
}

/** 考虑旋转 90° 后尺寸一致（QFP/QFN 的侧边焊盘与上下排焊盘朝向相差 90°）。 */
function sameSizeRot(a: RawPad, b: RawPad): boolean {
  return sizeClose(a, b) || (closeSize(a.w, b.h) && closeSize(a.h, b.w))
}

function boxGap(a: Box, b: Box): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0)
  const dy = Math.max(a.y0 - b.y1, b.y0 - a.y1, 0)
  return Math.hypot(dx, dy)
}

function pitchClose(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(a, b) * 0.12 + 0.03
}

/** 把一条直线上的焊盘切成「等距连续段」：相邻焊盘形状尺寸相近且间距保持一致才留在同一段。一整行常混着多个元件的焊盘，按整行配对会把真实芯片（TSSOP / SOIC）拆成一颗颗假电阻。 */
function lineRuns(plist: RawPad[], lines: Line[], horizontal: boolean): Run[] {
  const out: Run[] = []
  const coord = (i: number): number => (horizontal ? plist[i].x : plist[i].y)
  for (const line of lines) {
    let cur: number[] = []
    const flush = (): void => {
      if (cur.length >= 2) {
        const pitch = (coord(cur[cur.length - 1]) - coord(cur[0])) / (cur.length - 1)
        out.push({ horizontal, items: cur, pitch })
      }
      cur = []
    }
    for (const i of line.items) {
      if (cur.length === 0) {
        cur = [i]
        continue
      }
      const prev = cur[cur.length - 1]
      const gap = coord(i) - coord(prev)
      if (gap < 0.05 || !padAlike(plist[i], plist[prev])) {
        flush()
        cur = [i]
        continue
      }
      if (cur.length === 1) {
        cur.push(i)
        continue
      }
      const pitch = (coord(prev) - coord(cur[0])) / (cur.length - 1)
      if (Math.abs(gap - pitch) <= Math.max(0.03, pitch * 0.08)) cur.push(i)
      else {
        flush()
        cur = [i]
      }
    }
    flush()
  }
  return out
}

/** 一组焊盘；frame 表示这组是被同一个丝印外框罩住的（电池座 / 轻触按键等），该外框直接归属这个元件。 */
type PadCluster = { idx: number[]; frame?: SilkIsland; frameCentered?: boolean }

/**
 * 只按焊盘几何聚类（不看丝印分组：真实 Gerber 的电阻丝印常拆成左右两个括号，每个只靠近一个焊盘，拿丝印圈组会把一颗电阻拆成两半）。
 * 顺序：四边引脚封装 → 双排 IC / 排针 → SOT（3+2、2+1）→ 均匀单排排针 → 丝印框住的大焊盘（电池座/按键）→ 两两配对（电阻/电容/电感/二极管/晶振）→ 单焊盘测试点。
 */
function clusterPads(plist: RawPad[], drilled: boolean[], islands: SilkIsland[]): PadCluster[] {
  const used = new Set<number>()
  const out: PadCluster[] = []
  const take = (ids: number[], frame?: SilkIsland, frameCentered = false): void => {
    for (const i of ids) used.add(i)
    out.push(frame ? { idx: ids, frame, frameCentered } : { idx: ids })
  }
  const X = (i: number): number => plist[i].x
  const Y = (i: number): number => plist[i].y
  const allFree = (items: number[]): boolean => items.every((i) => !used.has(i))
  const rows = clusterLines(plist, 'y')
  const cols = clusterLines(plist, 'x')
  const hRuns = lineRuns(plist, rows, true)
  const vRuns = lineRuns(plist, cols, false)

  // 1) 四边引脚封装（QFP/QFN）：两条等数、对齐、等距的竖列；再由上、下两条等长的横排封口
  for (let li = 0; li < vRuns.length; li++) {
    for (let ri = li + 1; ri < vRuns.length; ri++) {
      const L = vRuns[li]
      const R = vRuns[ri]
      const N = L.items.length
      if (N < 3 || R.items.length !== N) continue
      if (!allFree(L.items) || !allFree(R.items)) continue
      if (!pitchClose(L.pitch, R.pitch)) continue
      const pSide = (L.pitch + R.pitch) / 2
      const yL = L.items.map(Y)
      const yR = R.items.map(Y)
      if (!yL.every((v, k) => Math.abs(v - yR[k]) <= 0.25)) continue
      const lx = X(L.items[0])
      const rx = X(R.items[0])
      const gap = rx - lx
      if (gap < pSide * (N - 1) + 0.5) continue
      const top = hRuns.find(
        (r) =>
          allFree(r.items) &&
          r.items.length === N &&
          pitchClose(r.pitch, pSide) &&
          Y(r.items[0]) < yL[0] - 0.3 &&
          X(r.items[0]) >= lx - 0.25 &&
          X(r.items[N - 1]) <= rx + 0.25 &&
          sameSizeRot(plist[r.items[0]], plist[L.items[0]])
      )
      const bot = [...hRuns].reverse().find(
        (r) =>
          allFree(r.items) &&
          r.items.length === N &&
          pitchClose(r.pitch, pSide) &&
          Y(r.items[0]) > yL[N - 1] + 0.3 &&
          X(r.items[0]) >= lx - 0.25 &&
          X(r.items[N - 1]) <= rx + 0.25 &&
          sameSizeRot(plist[r.items[0]], plist[L.items[0]])
      )
      if (!top || !bot || top === bot) continue
      if (!top.items.every((i, k) => Math.abs(X(i) - X(bot.items[k])) <= 0.25)) continue
      take([...L.items, ...R.items, ...top.items, ...bot.items])
    }
  }

  // 2) 双排 / 双列 IC（SOIC / SOP / TSSOP / SOT-23-6 / 2×N 排针）：两段等长等距的连续段对齐配对
  const pairRuns = (runs: Run[]): void => {
    for (let a = 0; a < runs.length; a++) {
      for (let b = a + 1; b < runs.length; b++) {
        const A = runs[a]
        const B = runs[b]
        const N = A.items.length
        if (N < 3 || B.items.length !== N) continue
        if (!allFree(A.items) || !allFree(B.items)) continue
        if (!pitchClose(A.pitch, B.pitch)) continue
        const p = (A.pitch + B.pitch) / 2
        if (p < 0.35 || p > 6.0) continue
        const cA = A.items.map(A.horizontal ? X : Y)
        const cB = B.items.map(A.horizontal ? X : Y)
        if (!cA.every((v, k) => Math.abs(v - cB[k]) <= 0.3)) continue
        const sep = Math.abs(A.horizontal ? Y(A.items[0]) - Y(B.items[0]) : X(A.items[0]) - X(B.items[0]))
        if (sep < 0.6 || sep > 30) continue
        if (!A.items.every((i, k) => samePad(plist[i], plist[B.items[k]]))) continue
        take([...A.items, ...B.items])
      }
    }
  }
  pairRuns(hRuns)
  pairRuns(vRuns)

  // 3) SOT-23-5 类：一排比另一排多一个、交错半个间距（3+2 / 5+4…）
  for (const A of hRuns) {
    for (const B of hRuns) {
      if (A === B) continue
      if (!allFree(A.items) || !allFree(B.items)) continue
      if (B.items.length < 2 || A.items.length !== B.items.length + 1) continue
      const pA = A.pitch
      const pB = B.pitch
      if (pA < 0.35 || pA > 1.5) continue
      const expectB = (pA * (A.items.length - 1)) / (B.items.length - 1)
      if (Math.abs(pB - expectB) > expectB * 0.18 + 0.03) continue
      const dy = Math.abs(Y(A.items[0]) - Y(B.items[0]))
      if (dy < 1.0 || dy > 4.0) continue
      const onGrid = (ib: number): boolean =>
        A.items.some(
          (ia, k) =>
            Math.abs(X(ib) - X(ia)) <= 0.25 ||
            (k + 1 < A.items.length && Math.abs(X(ib) - (X(A.items[k]) + X(A.items[k + 1])) / 2) <= 0.25)
        )
      if (!B.items.every(onGrid)) continue
      if (!A.items.every((ia) => samePad(plist[ia], plist[B.items[0]]))) continue
      take([...A.items, ...B.items])
    }
  }

  // 4) SOT-23 / SOT-323 类：同排 2 个等大焊盘（一段 2 连段）+ 对面正中 1 个焊盘 → 三极管
  // 这个形状单靠焊盘和「一个横放电阻 + 一个竖放电阻」分不开，要求有丝印同时覆盖其中至少两个焊盘（三极管外框）才合并，否则留给配对
  const inIsland = (isl: SilkIsland, t: number): boolean => {
    const p = plist[t]
    const e = 0.35
    return p.x >= isl.box.x0 - e && p.x <= isl.box.x1 + e && p.y >= isl.box.y0 - e && p.y <= isl.box.y1 + e
  }
  for (const run of hRuns) {
    if (run.items.length !== 2 || !allFree(run.items)) continue
    const i = run.items[0]
    const j = run.items[1]
    const p = plist[i]
    const q = plist[j]
    if (!samePad(p, q)) continue
    const d = Math.abs(p.x - q.x)
    if (d < 1.4 || d > 2.4) continue
    const mx = (p.x + q.x) / 2
    const my = (p.y + q.y) / 2
    let k = -1
    for (let t = 0; t < plist.length; t++) {
      if (t === i || t === j || used.has(t)) continue
      const r = plist[t]
      if (!samePad(r, p)) continue
      if (Math.abs(r.x - mx) > 0.3) continue
      if (Math.abs(r.y - my) < 1.0 || Math.abs(r.y - my) > 3.4) continue
      k = t
      break
    }
    if (k < 0) continue
    const framed = islands.some((isl) => [i, j, k].filter((t) => inIsland(isl, t)).length >= 2)
    if (!framed) continue
    take([i, j, k])
  }

  // 5) 均匀单排/单列（≥3）：有钻孔（排针 / 直插）或间距 ≥2.2mm（排针）才当排针；SMD 小间距的一排留给两两配对
  const headerRuns = (runs: Run[]): void => {
    for (const run of runs) {
      if (run.items.length < 3 || !allFree(run.items)) continue
      const p = run.pitch
      if (p < 1.0 || p > 6.0) continue
      const tht = run.items.every((i) => drilled[i])
      if (!tht && p < 2.2) continue
      take([...run.items])
    }
  }
  headerRuns(hRuns)
  headerRuns(vRuns)

  // 6) 被丝印外框罩住的大焊盘（电池座 / 轻触按键等）：焊盘大（≥1.9mm）、同排或同列、等大；丝印岛要么
  //    把两个焊盘都包住且跨度足够（wrap：电池座的大矩形框），要么居中夹在两焊盘正中、尺寸比焊盘间距小（center：按键的圆形丝印）。
  //    必须先于下面按距离的「两两配对」：两颗并排按键相邻的内侧焊盘只隔 6mm，会被按距离误配成一颗两脚件。
  const frameOfPair = (i: number, j: number): { isl: SilkIsland; centered: boolean } | null => {
    const p = plist[i]
    const q = plist[j]
    const d = Math.hypot(p.x - q.x, p.y - q.y)
    const mx = (p.x + q.x) / 2
    const my = (p.y + q.y) / 2
    let pick: SilkIsland | null = null
    let pickRank = Infinity
    let pickCentered = false
    for (const isl of islands) {
      const b = isl.box
      const e = 0.35
      const sx = b.x1 - b.x0
      const sy = b.y1 - b.y0
      const span = Math.max(sx, sy)
      const covers = (t: RawPad): boolean => t.x >= b.x0 - e && t.x <= b.x1 + e && t.y >= b.y0 - e && t.y <= b.y1 + e
      let rank = Infinity
      let centered = false
      if (covers(p) && covers(q) && span >= d * 0.8) {
        rank = 0
      } else if (mx >= b.x0 - e && mx <= b.x1 + e && my >= b.y0 - e && my <= b.y1 + e && span >= 2.5) {
        const cx = (b.x0 + b.x1) / 2
        const cy = (b.y0 + b.y1) / 2
        if (Math.abs(cx - mx) <= 0.6 && Math.abs(cy - my) <= 0.6) {
          rank = 1
          centered = true
        }
      }
      if (rank === Infinity) continue
      const rankScore = rank * 1000 + (sx * sy) / 1000
      if (rankScore < pickRank) {
        pickRank = rankScore
        pick = isl
        pickCentered = centered
      }
    }
    return pick ? { isl: pick, centered: pickCentered } : null
  }
  const framedCand: { i: number; j: number; score: number; frame: SilkIsland; centered: boolean }[] = []
  for (let i = 0; i < plist.length; i++) {
    if (used.has(i)) continue
    const p = plist[i]
    if (Math.max(p.w, p.h) < 1.9) continue
    for (let j = i + 1; j < plist.length; j++) {
      if (used.has(j)) continue
      const q = plist[j]
      if (Math.max(q.w, q.h) < 1.9) continue
      if (!samePad(p, q)) continue
      const horiz = Math.abs(p.y - q.y) <= 0.25
      const vert = Math.abs(p.x - q.x) <= 0.25
      if (!horiz && !vert) continue
      const d = Math.hypot(p.x - q.x, p.y - q.y)
      if (d < 1.0 || d > 60) continue
      const frame = frameOfPair(i, j)
      if (!frame) continue
      framedCand.push({ i, j, score: Math.round(d * 100) / 100, frame: frame.isl, centered: frame.centered })
    }
  }
  framedCand.sort((a, b) => a.score - b.score || a.i - b.i || a.j - b.j)
  for (const c of framedCand) {
    if (used.has(c.i) || used.has(c.j)) continue
    take([c.i, c.j], c.frame, c.centered)
  }

  // 7) 两两配对：同排/同列、等大、间距 0.55~7mm（0603 约 1.8、0805 约 2.0、1206 约 3.2）
  const cand: { i: number; j: number; score: number }[] = []
  for (let i = 0; i < plist.length; i++) {
    if (used.has(i)) continue
    for (let j = i + 1; j < plist.length; j++) {
      if (used.has(j)) continue
      const p = plist[i]
      const q = plist[j]
      if (!samePad(p, q)) continue
      const horiz = Math.abs(p.y - q.y) <= 0.25
      const vert = Math.abs(p.x - q.x) <= 0.25
      if (!horiz && !vert) continue
      const d = Math.hypot(p.x - q.x, p.y - q.y)
      if (d < 0.55 || d > 7.0) continue
      // 又大又远的焊盘只认丝印框（上一步），不按距离硬配（按键的内侧焊盘、功率器件等）
      if (d >= 4.0 && Math.min(p.w, p.h) >= 1.6) continue
      const sizeDiff = Math.abs(p.w - q.w) + Math.abs(p.h - q.h)
      // 分数量化到 0.01mm，避免浮点误差打乱等距一排的配对顺序；并列时从左到右
      cand.push({ i, j, score: Math.round((d + sizeDiff * 2) * 100) / 100 })
    }
  }
  cand.sort((a, b) => a.score - b.score || a.i - b.i || a.j - b.j)
  for (const c of cand) {
    if (used.has(c.i) || used.has(c.j)) continue
    take([c.i, c.j])
  }

  // 8) 剩余单焊盘 → 测试点 / 单引脚元件
  for (let i = 0; i < plist.length; i++) if (!used.has(i)) take([i])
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

  // 3) 分组：只按焊盘几何（不看丝印——真实 Gerber 的电阻丝印常拆成左右两个括号，每个只靠近一个焊盘，拿丝印分组会把一颗电阻拆成两半）；再按位置把丝印岛挂到最接近的元件上
  interface Group {
    side: 'top' | 'bottom'
    idx: number[]
    strokes: SilkStroke[]
    box: Box
    frame?: SilkIsland
    frameCentered?: boolean
  }
  const groups: Group[] = []
  for (const side of ['top', 'bottom'] as const) {
    const sideIdx = alive.filter((i) => pads[i].side === side)
    if (sideIdx.length === 0) continue
    const restPads = sideIdx.map((i) => pads[i])
    const sideIslands = silkIslands(input.silk[side] ?? [])
    for (const c of clusterPads(restPads, sideIdx.map((i) => (padDrill.get(i) ?? 0) > 0), sideIslands)) {
      const idx = c.idx.map((k) => sideIdx[k])
      const corners: Point[] = []
      for (const i of idx) {
        const b = padBox(pads[i])
        corners.push({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 })
      }
      groups.push({
        side,
        idx,
        strokes: c.frame ? [...c.frame.strokes] : [],
        box: pointsBox(corners),
        frame: c.frame,
        frameCentered: c.frameCentered
      })
    }
  }
  // 3b) 丝印归属：每个丝印岛整体挂到外框最接近的元件（同一元件可由多个不相连的岛组成，比如电阻两端的括号、排针的整圈外框）
  for (const side of ['top', 'bottom'] as const) {
    const sideGroups = groups.filter((g) => g.side === side)
    if (sideGroups.length === 0) continue
    const framedIslands = new Set(sideGroups.map((g) => g.frame).filter((f): f is SilkIsland => !!f))
    for (const isl of silkIslands(input.silk[side] ?? [])) {
      // 已经作为电池座/按键外框挂到元件上的丝印岛不再重复分配（而且这类外框往往比焊盘外框大得多）
      if (framedIslands.has(isl)) continue
      const ib = isl.box
      if (Math.max(ib.x1 - ib.x0, ib.y1 - ib.y0) > 30) continue
      const icx = (ib.x0 + ib.x1) / 2
      const icy = (ib.y0 + ib.y1) / 2
      let best = -1
      let bestScore = Infinity
      let close = 0
      sideGroups.forEach((g, k) => {
        const gap = boxGap(ib, g.box)
        if (gap <= 0.2) close++
        const gcx = (g.box.x0 + g.box.x1) / 2
        const gcy = (g.box.y0 + g.box.y1) / 2
        const score = gap + 0.01 * Math.hypot(icx - gcx, icy - gcy)
        if (score < bestScore) {
          bestScore = score
          best = k
        }
      })
      // 跨过很多元件外框的丝印（板名、logo、定位线）不属于某个元件
      if (best < 0 || bestScore > 0.6 || close > 4) continue
      const g = sideGroups[best]
      const b = g.box
      const inside = ib.x0 >= b.x0 - 2.5 && ib.x1 <= b.x1 + 2.5 && ib.y0 >= b.y0 - 2.5 && ib.y1 <= b.y1 + 2.5
      if (!inside) continue
      g.strokes.push(...isl.strokes)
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
    let refPrefix = nPins === 1 ? 'TP' : singleRow && nPins >= 3 && pitch >= 1.9 ? 'J' : nPins === 2 ? 'R' : nPins === 3 ? 'Q' : 'U'
    let deviceGuess = ''
    if (nPins === 2 && g.frame) {
      const fb = g.frame.box
      const fw = fb.x1 - fb.x0
      const fh = fb.y1 - fb.y0
      const bigPad = Math.max(...g.idx.map((i) => Math.max(pads[i].w, pads[i].h)))
      if (pitch >= 20 || fw >= 20 || fh >= 20) {
        refPrefix = 'BT'
        deviceGuess = '电池座（按大丝印框 + 2 个大焊盘推测）'
      } else if (g.frameCentered && bigPad >= 2.2) {
        refPrefix = 'SW'
        deviceGuess = '按键 / 开关（按居中丝印外形 + 两侧大焊盘推测）'
      } else {
        refPrefix = 'J'
        deviceGuess = '连接器 / 大焊盘器件（按丝印外框 + 2 个大焊盘推测）'
      }
    }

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
      // 两个等大矩形焊盘的贴片件：按焊盘中心距粗略认一下常见阻容封装，只用于命名好认
      let chip = ''
      if (nPins === 2) {
        const a = pads[g.idx[0]]
        const b = pads[g.idx[1]]
        if (a.shape === 'rect' && !((padDrill.get(g.idx[0]) ?? 0) > 0)) {
          const d = Math.hypot(a.x - b.x, a.y - b.y)
          chip = d < 1.15 ? '0402' : d < 1.95 ? '0603' : d < 2.6 ? '0805' : d < 3.6 ? '1206' : ''
        }
      }
      const baseName = 'Gerber 导入 ' + nPins + 'P' + (chip ? ' ' + chip : '') + ' ' + wmm + '×' + hmm + 'mm'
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
      if (chip) params['封装推测'] = chip + '（仅按焊盘间距推测，R/C/L/D 请确认）'
      if (deviceGuess) params['器件推测'] = deviceGuess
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
