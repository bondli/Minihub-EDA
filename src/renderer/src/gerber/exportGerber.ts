// 用途：Gerber 导出：RS-274X (X1) 与 Gerber X2 + Excellon 钻孔，共 5 个文件（GTL/GBL/GTO/GKO/TXT）。
import type { PcbDocument, Point, CopperRegion } from '@/types/pcb'
import { fpPoint } from '@/lib/geo'
import { layersOf } from '@/types/layers'

export interface ExportFile {
  name: string
  content: string
}

interface ApertureEntry {
  ap: string
  func: string
}

interface FlashSpec {
  x: number
  y: number
  ap: string
}

function sanitizeName(name: string): string {
  const s = name.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '')
  return s || 'board'
}

function fmt(v: number): string {
  return String(Math.round(v * 10000))
}

function yFlip(y: number): number {
  return -y
}

function mm3(v: number): string {
  return v.toFixed(3)
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function collectCopper(doc: PcbDocument, layer: string): { aps: ApertureEntry[]; flashes: FlashSpec[] } {
  const map = new Map<string, ApertureEntry>()
  const flashes: FlashSpec[] = []
  const add = (ap: string, func: string): void => {
    if (!map.has(ap)) map.set(ap, { ap, func })
  }

  for (const t of doc.traces) {
    if (t.layer === layer) add('C,' + mm3(t.width), 'Conductor')
  }
  for (const r of doc.copper[layer] ?? []) {
    if (r.shape === 'trace') add('C,' + mm3(r.width ?? r.w ?? 0.2), 'Conductor')
    else if (r.shape === 'circle') add('C,' + mm3(r.w ?? 0.4), 'Conductor')
    else if (r.shape === 'rect') add('R,' + mm3(r.w ?? 0.4) + 'X' + mm3(r.h ?? r.w ?? 0.4), 'Conductor')
    else if (r.shape === 'oval') add('O,' + mm3(r.w ?? 0.4) + 'X' + mm3(r.h ?? r.w ?? 0.4), 'Conductor')
  }

  for (const fp of doc.footprints) {
    for (const pad of fp.pads) {
      const onLayer = pad.drill ? true : layer === 'top'
      if (!onLayer) continue
      const pos = fpPoint(fp, { x: pad.x, y: pad.y })
      if (pad.shape === 'circle') {
        const ap = 'C,' + mm3(pad.w) + (pad.drill ? 'X' + mm3(pad.drill) : '')
        add(ap, 'ComponentPad')
        flashes.push({ x: pos.x, y: pos.y, ap })
      } else if (pad.shape === 'oval') {
        const ap = 'O,' + mm3(pad.w) + 'X' + mm3(pad.h) + (pad.drill ? 'X' + mm3(pad.drill) : '')
        add(ap, 'ComponentPad')
        flashes.push({ x: pos.x, y: pos.y, ap })
      } else {
        const ap = 'R,' + mm3(pad.w) + 'X' + mm3(pad.h) + (pad.drill ? 'X' + mm3(pad.drill) : '')
        add(ap, 'ComponentPad')
        flashes.push({ x: pos.x, y: pos.y, ap })
      }
    }
  }
  for (const v of doc.vias) {
    const ap = 'C,' + mm3(v.diameter) + 'X' + mm3(v.drill)
    add(ap, 'Via')
    flashes.push({ x: v.x, y: v.y, ap })
  }
  return { aps: [...map.values()], flashes }
}

function header(x2: boolean, fileFunction: string, title: string): string[] {
  const lines = ['G04 Minihub EDA ' + title + '*']
  if (x2) {
    lines.push('%TF.Part,Single*%')
    lines.push('%TF.GenerationSoftware,MinihubEDA,0.2.0*%')
    lines.push('%TF.FileFunction,' + fileFunction + '*%')
  }
  lines.push('%FSLAX34Y34*%')
  lines.push('%MOMM*%')
  lines.push('%LPD*%')
  return lines
}

function buildCopperFile(doc: PcbDocument, layer: string, x2: boolean): string {
  const stack = layersOf(doc)
  const idx = stack.indexOf(layer) + 1
  const pos = layer === 'top' ? 'L1,Top' : layer === 'bottom' ? 'L' + stack.length + ',Bot' : 'L' + idx + ',Inr'
  const title = layer === 'top' ? 'top copper' : layer === 'bottom' ? 'bottom copper' : 'inner copper ' + layer
  const { aps, flashes } = collectCopper(doc, layer)
  const lines = header(x2, 'Copper,' + pos, title)
  const codeFor = new Map<string, number>()
  let code = 10
  for (const e of aps) {
    codeFor.set(e.ap, code)
    lines.push('%ADD' + code + e.ap + '*%')
    if (x2) lines.push('%TA.AperFunction,' + e.func + '*%')
    code++
  }

  const writeTrace = (pts: Point[], width: number): void => {
    if (pts.length < 2) return
    const c = codeFor.get('C,' + mm3(width)) ?? 10
    lines.push('D' + c + '*')
    lines.push('X' + fmt(pts[0].x) + 'Y' + fmt(yFlip(pts[0].y)) + 'D02*')
    for (let i = 1; i < pts.length; i++) lines.push('X' + fmt(pts[i].x) + 'Y' + fmt(yFlip(pts[i].y)) + 'D01*')
  }

  for (const r of doc.copper[layer] ?? []) {
    if (r.shape === 'polygon' && r.points.length >= 3) {
      lines.push('G36*')
      lines.push('X' + fmt(r.points[0].x) + 'Y' + fmt(yFlip(r.points[0].y)) + 'D02*')
      for (let i = 1; i < r.points.length; i++) lines.push('X' + fmt(r.points[i].x) + 'Y' + fmt(yFlip(r.points[i].y)) + 'D01*')
      lines.push('X' + fmt(r.points[0].x) + 'Y' + fmt(yFlip(r.points[0].y)) + 'D01*')
      lines.push('G37*')
    }
  }
  for (const t of doc.traces) {
    if (t.layer === layer) writeTrace(t.points, t.width)
  }
  for (const r of doc.copper[layer] ?? []) {
    if (r.shape === 'trace') writeTrace(r.points, r.width ?? r.w ?? 0.2)
  }
  for (const f of flashes) {
    const c = codeFor.get(f.ap)
    if (!c) continue
    lines.push('D' + c + '*')
    lines.push('X' + fmt(f.x) + 'Y' + fmt(yFlip(f.y)) + 'D03*')
  }
  lines.push('M02*')
  return lines.join('\n') + '\n'
}

function buildSilkFile(doc: PcbDocument, x2: boolean): string {
  const lines = header(x2, 'Legend,Top', 'top silkscreen')
  lines.push('%ADD10C,0.1500*%')
  lines.push('D10*')
  for (const fp of doc.footprints) {
    for (const poly of fp.silkscreen) {
      if (poly.points.length < 2) continue
      const pts = poly.points.map((p) => fpPoint(fp, p))
      lines.push('X' + fmt(pts[0].x) + 'Y' + fmt(yFlip(pts[0].y)) + 'D02*')
      for (let i = 1; i < pts.length; i++) lines.push('X' + fmt(pts[i].x) + 'Y' + fmt(yFlip(pts[i].y)) + 'D01*')
      lines.push('X' + fmt(pts[0].x) + 'Y' + fmt(yFlip(pts[0].y)) + 'D01*')
    }
  }
  lines.push('M02*')
  return lines.join('\n') + '\n'
}

function buildOutlineFile(doc: PcbDocument, x2: boolean): string {
  const lines = header(x2, 'Profile,NP', 'board outline')
  lines.push('%ADD10C,0.1270*%')
  lines.push('D10*')
  for (const poly of doc.outline) {
    if (poly.length < 2) continue
    lines.push('X' + fmt(poly[0].x) + 'Y' + fmt(yFlip(poly[0].y)) + 'D02*')
    for (let i = 1; i < poly.length; i++) lines.push('X' + fmt(poly[i].x) + 'Y' + fmt(yFlip(poly[i].y)) + 'D01*')
    lines.push('X' + fmt(poly[0].x) + 'Y' + fmt(yFlip(poly[0].y)) + 'D01*')
  }
  lines.push('M02*')
  return lines.join('\n') + '\n'
}

function buildDrillFile(doc: PcbDocument): string {
  const diameters = new Set<number>()
  for (const d of doc.drills) diameters.add(round2(d.diameter))
  for (const v of doc.vias) diameters.add(round2(v.drill))
  for (const fp of doc.footprints) {
    for (const p of fp.pads) if (p.drill) diameters.add(round2(p.drill))
  }
  const sorted = [...diameters].sort((a, b) => a - b)
  const toolOf = new Map<number, number>()
  sorted.forEach((d, i) => toolOf.set(d, i + 1))
  const groups = new Map<number, string[]>()
  const push = (x: number, y: number, d: number): void => {
    const t = toolOf.get(round2(d))
    if (!t) return
    const arr = groups.get(t) ?? []
    arr.push('X' + x.toFixed(2) + 'Y' + (-y).toFixed(2))
    groups.set(t, arr)
  }
  for (const d of doc.drills) push(d.x, d.y, d.diameter)
  for (const v of doc.vias) push(v.x, v.y, v.drill)
  for (const fp of doc.footprints) {
    for (const p of fp.pads) {
      if (p.drill) {
        const pos = fpPoint(fp, { x: p.x, y: p.y })
        push(pos.x, pos.y, p.drill)
      }
    }
  }
  const lines = ['M48', '; Minihub EDA drill file', 'METRIC,2.4']
  sorted.forEach((d, i) => lines.push('T' + (i + 1) + 'C' + d.toFixed(3)))
  lines.push('%', 'G90', 'G05')
  for (let t = 1; t <= sorted.length; t++) {
    const arr = groups.get(t)
    if (!arr || arr.length === 0) continue
    lines.push('T' + t)
    lines.push(...arr)
  }
  lines.push('M30')
  return lines.join('\n') + '\n'
}

export function exportGerber(doc: PcbDocument, format: 'x1' | 'x2'): ExportFile[] {
  const base = sanitizeName(doc.name)
  const x2 = format === 'x2'
  const stack = layersOf(doc)
  const copperFiles: ExportFile[] = stack.map((layer) => ({
    name: base + (layer === 'top' ? '.GTL' : layer === 'bottom' ? '.GBL' : '.G' + layer.replace('inner', '')),
    content: buildCopperFile(doc, layer, x2)
  }))
  return [
    ...copperFiles,
    { name: base + '.GTO', content: buildSilkFile(doc, x2) },
    { name: base + '.GKO', content: buildOutlineFile(doc, x2) },
    { name: base + '.TXT', content: buildDrillFile(doc) }
  ]
}