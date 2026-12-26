// 用途：Gerber 导入：文件分类、按文件名猜图层、转成 PCB 铜区/钻孔/板框；并从焊盘/钻孔/丝印反推元件（Footprint）与自定义库封装。
import type { PcbDocument, Point, CopperRegion, PadShape } from '@/types/pcb'
import type { LibraryComponent } from '@/types/library'
import type { OpenedFile } from '@/types/ipc'
import { newDocument, instantiateFootprint } from '@/store/pcbStore'
import { uid } from '@/lib/geo'
import { parseGerber274X, parseExcellon, looksLikeDrill, looksLikeGerber, type ParsedGerber, type GerberAperture } from './parse'
import { inferGerberParts, type RawPad, type SilkStroke, type GerberInferenceResult } from './importComponents'
import { parseFlyingProbe, inferFromFlyingProbe, type FlyingProbeData } from './flyingProbe'

export type GerberLayerRole = 'top' | 'bottom' | 'silkscreen' | 'outline' | 'ignore'

export interface ImportedFile {
  name: string
  content: string
  kind: 'gerber' | 'drill' | 'unknown'
  role: GerberLayerRole
}

export interface GerberImportResult {
  doc: PcbDocument
  drillFileCount: number
  drillCount: number
  silkscreenSkipped: boolean
  /** 反推得到的封装（去重，可直接写入个人自定义元件库） */
  components: LibraryComponent[]
  /** 放到板上的元件数 */
  footprintCount: number
  /** 识别为过孔的数量 */
  viaCount: number
  /** 其中按 FlyingProbeTesting.json 真值生成（位号/引脚号/网络准确）的元件数 */
  probeParts: number
}

const EPS = 0.002

/** 应用内部 Y 轴向下，Gerber 的 Y 轴向上：边界处统一取反。 */
function flip(p: Point): Point {
  return { x: p.x, y: -p.y }
}

const EXT_ROLE: Record<string, GerberLayerRole> = {
  gtl: 'top',
  gbl: 'bottom',
  gts: 'ignore',
  gbs: 'ignore',
  gtp: 'ignore',
  gbp: 'ignore',
  gto: 'silkscreen',
  gbo: 'silkscreen',
  gko: 'outline'
}

export function guessRole(name: string): GerberLayerRole {
  const n = name.toLowerCase()
  const dot = n.lastIndexOf('.')
  const ext = dot >= 0 ? n.slice(dot + 1) : ''
  if (ext && EXT_ROLE[ext]) return EXT_ROLE[ext]
  if (/(gko|outline|edge|profile|oln)/.test(n)) return 'outline'
  if (/(gts|gbs|gtp|gbp|mask|paste|stencil|cream)/.test(n)) return 'ignore'
  if (/(gto|gbo|sst|ssb|silk)/.test(n)) return 'silkscreen'
  if (/(gbl|bottom|bot|b_cu)/.test(n)) return 'bottom'
  if (/(gtl|top|t_cu|cmp)/.test(n)) return 'top'
  return 'top'
}

function silkSideOf(name: string): 'top' | 'bottom' {
  const n = name.toLowerCase()
  if (/(gbo|ssb|bottom|bot)/.test(n)) return 'bottom'
  return 'top'
}

export function classifyFiles(files: OpenedFile[]): ImportedFile[] {
  return files.map((f) => {
    if (looksLikeDrill(f.name, f.content)) return { ...f, kind: 'drill', role: 'ignore' }
    if (looksLikeGerber(f.content)) return { ...f, kind: 'gerber', role: guessRole(f.name) }
    return { ...f, kind: 'unknown', role: 'ignore' }
  })
}

function near(a: Point, b: Point): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= EPS
}

function arcToPoints(from: Point, to: Point, center: Point, cw: boolean): Point[] {
  const r = (Math.hypot(from.x - center.x, from.y - center.y) + Math.hypot(to.x - center.x, to.y - center.y)) / 2
  let a0 = Math.atan2(from.y - center.y, from.x - center.x)
  let a1 = Math.atan2(to.y - center.y, to.x - center.x)
  let sweep = a1 - a0
  if (cw) {
    while (sweep >= 0) sweep -= Math.PI * 2
  } else {
    while (sweep <= 0) sweep += Math.PI * 2
  }
  const n = Math.max(4, Math.ceil(Math.abs(sweep) / (Math.PI / 24)))
  const out: Point[] = []
  for (let i = 1; i <= n; i++) {
    const a = a0 + (sweep * i) / n
    out.push({ x: center.x + r * Math.cos(a), y: center.y + r * Math.sin(a) })
  }
  return out
}

function circlePts(c: Point, r: number, seg = 24): Point[] {
  const out: Point[] = []
  for (let i = 0; i < seg; i++) {
    const a = (Math.PI * 2 * i) / seg
    out.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) })
  }
  return out
}

function apertureMap(g: ParsedGerber): Map<number, GerberAperture> {
  const apMap = new Map<number, GerberAperture>()
  for (const ap of g.apertures) apMap.set(ap.code, ap)
  return apMap
}

/** 把 Gerber 坐标（Y 向上）换算成内部坐标（Y 向下）的铜区；flash 变成 circle/rect/oval 区域（points[0] 为中心）。 */
export function gerberToRegions(g: ParsedGerber, layer: 'top' | 'bottom'): CopperRegion[] {
  const apMap = apertureMap(g)
  const widthOf = (code: number): number => {
    const ap = apMap.get(code)
    return ap ? Math.min(ap.w, ap.h) : 0.2
  }
  const regions: CopperRegion[] = []
  const chains = new Map<number, Point[][]>()

  const pushChain = (code: number, from: Point, to: Point): void => {
    const arr = chains.get(code) ?? []
    let placed = false
    for (const c of arr) {
      if (near(c[c.length - 1], from)) {
        c.push(to)
        placed = true
        break
      }
      if (near(c[0], to)) {
        c.unshift(from)
        placed = true
        break
      }
    }
    if (!placed) arr.push([from, to])
    chains.set(code, arr)
  }

  for (const pr of g.primitives) {
    if (pr.polarity !== 'dark') continue
    if (pr.kind === 'line') {
      pushChain(pr.aperture, flip(pr.from), flip(pr.to))
    } else if (pr.kind === 'arc') {
      const pts = arcToPoints(pr.from, pr.to, pr.center, pr.cw).map(flip)
      let prev = flip(pr.from)
      for (const p of pts) {
        pushChain(pr.aperture, prev, p)
        prev = p
      }
    } else if (pr.kind === 'flash') {
      const ap = apMap.get(pr.aperture)
      if (!ap) continue
      const at = flip(pr.at)
      if (ap.type === 'rect') {
        regions.push({ id: uid('g-'), layer, shape: 'rect', points: [at], w: ap.w, h: ap.h })
      } else if (ap.type === 'oval') {
        regions.push({ id: uid('g-'), layer, shape: 'oval', points: [at], w: ap.w, h: ap.h })
      } else {
        regions.push({ id: uid('g-'), layer, shape: 'circle', points: [at], w: ap.w })
      }
    } else if (pr.kind === 'region') {
      regions.push({ id: uid('g-'), layer, shape: 'polygon', points: pr.points.map(flip) })
    }
  }

  for (const [code, list] of chains) {
    for (const c of list) {
      if (c.length >= 2) regions.push({ id: uid('g-'), layer, shape: 'trace', points: c, width: widthOf(code) })
    }
  }
  return regions
}

/** 丝印层的折线笔画（线/弧/区域/焊盘字），坐标已翻成内部 Y 向下。 */
export function gerberSilkStrokes(g: ParsedGerber): SilkStroke[] {
  const apMap = apertureMap(g)
  const widthOf = (code: number): number => {
    const ap = apMap.get(code)
    if (!ap) return 0.15
    const w = Math.min(ap.w, ap.h)
    return w > 0.03 ? w : 0.15
  }
  const out: SilkStroke[] = []
  for (const pr of g.primitives) {
    if (pr.polarity !== 'dark') continue
    if (pr.kind === 'line') {
      out.push({ pts: [flip(pr.from), flip(pr.to)], width: widthOf(pr.aperture) })
    } else if (pr.kind === 'arc') {
      const pts = [flip(pr.from), ...arcToPoints(pr.from, pr.to, pr.center, pr.cw).map(flip)]
      out.push({ pts, width: widthOf(pr.aperture) })
    } else if (pr.kind === 'region') {
      out.push({ pts: pr.points.map(flip), width: 0.15 })
    } else if (pr.kind === 'flash') {
      const ap = apMap.get(pr.aperture)
      if (!ap) continue
      const c = flip(pr.at)
      if (ap.type === 'rect') {
        const hs = ap.w / 2
        const vs = ap.h / 2
        out.push({
          pts: [
            { x: c.x - hs, y: c.y - vs },
            { x: c.x + hs, y: c.y - vs },
            { x: c.x + hs, y: c.y + vs },
            { x: c.x - hs, y: c.y + vs }
          ],
          width: 0.15
        })
      } else {
        out.push({ pts: circlePts(c, Math.max(ap.w, ap.h) / 2), width: 0.15 })
      }
    }
  }
  return out
}

/** 铜层的 flash 焊盘（矩形/椭圆/圆形光圈）。 */
function collectRawPads(g: ParsedGerber, side: 'top' | 'bottom'): RawPad[] {
  const apMap = apertureMap(g)
  const pads: RawPad[] = []
  for (const pr of g.primitives) {
    if (pr.kind !== 'flash' || pr.polarity !== 'dark') continue
    const ap = apMap.get(pr.aperture)
    if (!ap) continue
    const at = flip(pr.at)
    let shape: PadShape = 'circle'
    let h = ap.w
    if (ap.type === 'rect') {
      shape = 'rect'
      h = ap.h
    } else if (ap.type === 'oval') {
      shape = 'oval'
      h = ap.h
    }
    const pad: RawPad = { side, x: at.x, y: at.y, w: ap.w, h, shape }
    if (ap.hole && ap.hole > 0) pad.drill = ap.hole
    pads.push(pad)
  }
  return pads
}

export function buildPcbFromGerber(name: string, files: ImportedFile[]): GerberImportResult {
  const doc = newDocument(name)
  const outline: Point[][] = []
  let drillFileCount = 0
  let drillCount = 0
  const rawPads: RawPad[] = []
  const silk: Record<'top' | 'bottom', SilkStroke[]> = { top: [], bottom: [] }
  let probeData: FlyingProbeData | null = null

  for (const f of files) {
    if (f.kind === 'unknown' && /FlyingProbeTesting\.json$/i.test(f.name)) {
      probeData = parseFlyingProbe(f.content) ?? probeData
      continue
    }
    if (f.kind === 'drill') {
      drillFileCount++
      const holes = parseExcellon(f.content)
      drillCount += holes.length
      doc.drills.push(...holes.map((h) => ({ id: uid('d-'), x: h.x, y: h.y, diameter: h.diameter, plated: h.plated })))
      continue
    }
    if (f.kind !== 'gerber' || f.role === 'ignore') continue
    const g = parseGerber274X(f.content)
    if (f.role === 'outline') {
      for (const r of gerberToRegions(g, 'top')) {
        if (r.shape === 'polygon') outline.push(r.points)
        else if (r.shape === 'trace' && r.points.length >= 3 && near(r.points[0], r.points[r.points.length - 1])) {
          outline.push(r.points)
        }
      }
    } else if (f.role === 'silkscreen') {
      silk[silkSideOf(f.name)].push(...gerberSilkStrokes(g))
    } else {
      rawPads.push(...collectRawPads(g, f.role))
      for (const r of gerberToRegions(g, f.role)) {
        // 铜层的线/弧链是导线，不是铺铜：直接进 doc.traces，导入后可以拖端点、改线宽/网络、整条拖动或删除
        if (r.shape === 'trace' && r.points.length >= 2) {
          doc.traces.push({ id: uid('t-'), net: '', layer: f.role, width: r.width ?? 0.2, points: r.points })
        } else {
          doc.copper[f.role].push(r)
        }
      }
    }
  }
  doc.outline = outline

  // 反推元件：zip 里有 EasyEDA 的 FlyingProbeTesting.json 时优先用它（位号/层/引脚/焊盘/网络都是真值），
  // 否则只用焊盘 + 钻孔 + 丝印做几何推测；识别不了的焊盘保留为原来的铜区
  const probeInf = probeData ? inferFromFlyingProbe({ data: probeData, pads: rawPads, silk, drills: doc.drills }) : null
  const inf: GerberInferenceResult = probeInf ?? inferGerberParts({ pads: rawPads, silk, drills: doc.drills })
  const counters = new Map<string, number>()
  for (const part of inf.parts) {
    let ref = part.ref
    if (!ref) {
      const prefix = part.lib.refPrefix || 'U'
      const next = (counters.get(prefix) ?? 0) + 1
      counters.set(prefix, next)
      ref = prefix + next
    }
    const fp = instantiateFootprint(part.lib, part.origin.x, part.origin.y, 0, ref)
    if (part.side === 'bottom') fp.side = 'bottom'
    if (part.nets) {
      for (const pad of fp.pads) {
        const net = part.nets[pad.pin ?? '']
        if (net) pad.net = net
      }
    }
    doc.footprints.push(fp)
  }
  for (const v of inf.vias) {
    doc.vias.push({ id: uid('v-'), net: '', x: v.x, y: v.y, drill: v.drill, diameter: v.diameter })
  }

  // 把已经变成焊盘（或过孔）的铜区从铜层移除，避免同一位置画两遍
  const consumed = new Set(inf.consumedPads)
  if (consumed.size > 0) {
    for (const side of ['top', 'bottom'] as const) {
      const arr = doc.copper[side]
      if (!arr || arr.length === 0) continue
      const keep: CopperRegion[] = []
      for (const r of arr) {
        if (r.points.length === 1 && (r.shape === 'circle' || r.shape === 'rect' || r.shape === 'oval')) {
          const c = r.points[0]
          const rw = r.w ?? 0
          const rh = r.h ?? r.w ?? 0
          let hit = false
          for (const i of consumed) {
            const p = rawPads[i]
            if (p.side !== side || p.shape !== r.shape) continue
            if (Math.abs(p.x - c.x) <= 0.02 && Math.abs(p.y - c.y) <= 0.02 && Math.abs(p.w - rw) <= 0.03 && Math.abs(p.h - rh) <= 0.03) {
              hit = true
              break
            }
          }
          if (hit) continue
        }
        keep.push(r)
      }
      doc.copper[side] = keep
    }
  }

  // 已配到焊盘/过孔的钻孔从 doc.drills 移除（孔会随元件的焊盘/过孔一起导出）
  if (inf.consumedDrills.length > 0) {
    const dead = new Set(inf.consumedDrills)
    doc.drills = doc.drills.filter((_, i) => !dead.has(i))
  }

  return {
    doc,
    drillFileCount,
    drillCount,
    silkscreenSkipped: false,
    components: inf.components,
    footprintCount: doc.footprints.length,
    viaCount: inf.vias.length,
    probeParts: probeInf ? probeInf.namedParts : 0
  }
}
