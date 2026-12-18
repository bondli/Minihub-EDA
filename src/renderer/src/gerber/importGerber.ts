// 用途：Gerber 导入：文件分类、按文件名猜图层、转成 PCB 铜区/钻孔/板框/焊盘。
import type { PcbDocument, Point, CopperRegion } from '@/types/pcb'
import type { OpenedFile } from '@/types/ipc'
import { newDocument } from '@/store/pcbStore'
import { uid } from '@/lib/geo'
import { parseGerber274X, parseExcellon, looksLikeDrill, looksLikeGerber, type ParsedGerber, type GerberAperture } from './parse'

export type GerberLayerRole = 'top' | 'bottom' | 'silkscreen' | 'outline' | 'ignore'

export interface ImportedFile {
  name: string
  content: string
  kind: 'gerber' | 'drill' | 'unknown'
  role: GerberLayerRole
}

const EPS = 0.002

export function guessRole(name: string): GerberLayerRole {
  const n = name.toLowerCase()
  if (/(gko|outline|edge|profile|oln)/.test(n)) return 'outline'
  if (/(gts|gbs|mask|paste)/.test(n)) return 'ignore'
  if (/(gto|sst|silk)/.test(n)) return 'silkscreen'
  if (/(gbl|bottom|bot|b_cu)/.test(n)) return 'bottom'
  if (/(gtl|top|t_cu|cmp)/.test(n)) return 'top'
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

export function gerberToRegions(g: ParsedGerber, layer: 'top' | 'bottom'): CopperRegion[] {
  const apMap = new Map<number, GerberAperture>()
  for (const ap of g.apertures) apMap.set(ap.code, ap)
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
      pushChain(pr.aperture, pr.from, pr.to)
    } else if (pr.kind === 'arc') {
      const pts = arcToPoints(pr.from, pr.to, pr.center, pr.cw)
      let prev = pr.from
      for (const p of pts) {
        pushChain(pr.aperture, prev, p)
        prev = p
      }
    } else if (pr.kind === 'flash') {
      const ap = apMap.get(pr.aperture)
      if (!ap) continue
      if (ap.type === 'rect') {
        regions.push({ id: uid('g-'), layer, shape: 'rect', points: [pr.at], w: ap.w, h: ap.h })
      } else if (ap.type === 'oval') {
        regions.push({ id: uid('g-'), layer, shape: 'oval', points: [pr.at], w: ap.w, h: ap.h })
      } else {
        regions.push({ id: uid('g-'), layer, shape: 'circle', points: [pr.at], w: ap.w })
      }
    } else if (pr.kind === 'region') {
      regions.push({ id: uid('g-'), layer, shape: 'polygon', points: pr.points })
    }
  }

  for (const [code, list] of chains) {
    for (const c of list) {
      if (c.length >= 2) regions.push({ id: uid('g-'), layer, shape: 'trace', points: c, width: widthOf(code) })
    }
  }
  return regions
}

export function buildPcbFromGerber(
  name: string,
  files: ImportedFile[]
): { doc: PcbDocument; drillFileCount: number; drillCount: number; silkscreenSkipped: boolean } {
  const doc = newDocument(name)
  const outline: Point[][] = []
  let drillFileCount = 0
  let drillCount = 0
  let silkscreenSkipped = false

  for (const f of files) {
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
      silkscreenSkipped = true
    } else {
      doc.copper[f.role].push(...gerberToRegions(g, f.role))
    }
  }
  doc.outline = outline
  return { doc, drillFileCount, drillCount, silkscreenSkipped }
}