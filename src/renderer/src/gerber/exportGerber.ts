// 用途：制造文件导出：Gerber X2/X1（铜层 / 阻焊 / 钢网 / 丝印 / 板框）+ Excellon 钻孔 + BOM + 贴片坐标（CPL）。
import type { PcbDocument, Point, Pad, Footprint } from '@/types/pcb'
import { fpPoint, footprintSide } from '@/lib/geo'
import { layersOf } from '@/types/layers'
import { buildFlyingProbeJson } from './flyingProbe'

export interface ExportFile {
  name: string
  content: string
}

const MASK_EXPAND = 0.05 // 阻焊开窗单边外扩（mm）
const VERSION = '0.3.3'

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
  // 保留中英文、数字（只替换文件名里不允许的字符）；以前只保留 \w，中文项目名会被截成 "LED" 或 "board"
  const s = String(name || '').replace(/[^\p{L}\p{N}_.-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60)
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

// 把角度归一到 0..360 并取 90° 的整数倍（不是整数倍返回 -1）
function quarterTurns(deg: number): number {
  const n = ((deg % 360) + 360) % 360
  const q = Math.round(n / 90) % 4
  return Math.abs(n - q * 90) < 1e-6 || Math.abs(n - (q + 4) * 90) < 1e-6 ? q : -1
}

function ovalLocal(w: number, h: number): Point[] {
  const pts: Point[] = []
  const segs = 10
  if (w >= h) {
    const r = h / 2
    const c = w / 2 - r
    for (let i = 0; i <= segs; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / segs
      pts.push({ x: c + r * Math.cos(a), y: r * Math.sin(a) })
    }
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / segs
      pts.push({ x: -c + r * Math.cos(a), y: r * Math.sin(a) })
    }
  } else {
    const r = w / 2
    const c = h / 2 - r
    for (let i = 0; i <= segs; i++) {
      const a = (Math.PI * i) / segs
      pts.push({ x: r * Math.cos(a), y: c + r * Math.sin(a) })
    }
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI + (Math.PI * i) / segs
      pts.push({ x: r * Math.cos(a), y: -c + r * Math.sin(a) })
    }
  }
  return pts
}

// 需要按多边形区域输出的焊盘（非 90° 倍数的旋转 / 椭圆旋转成任意角度）
function padRegion(fp: Footprint, pad: Pad, w: number, h: number, q: number): Point[] | null {
  if (pad.shape === 'circle') return null
  if (q >= 0) return null
  let local: Point[]
  if (pad.shape === 'oval') local = ovalLocal(w, h)
  else {
    const hw = w / 2
    const hh = h / 2
    local = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh }
    ]
  }
  return local.map((p) => fpPoint(fp, { x: pad.x + p.x, y: pad.y + p.y }))
}

interface PadOptions {
  // copper: 该面贴片焊盘 + 通孔焊盘；mask: 同 copper；paste: 只该面非通孔焊盘
  kind: 'copper' | 'mask' | 'paste'
  expand: number
}

interface PadCollect {
  aps: ApertureEntry[]
  flashes: FlashSpec[]
  regions: Point[][]
}

function collectPads(doc: PcbDocument, layer: 'top' | 'bottom', opt: PadOptions): PadCollect {
  const map = new Map<string, ApertureEntry>()
  const flashes: FlashSpec[] = []
  const regions: Point[][] = []
  const add = (ap: string, func: string): void => {
    if (!map.has(ap)) map.set(ap, { ap, func })
  }
  const func = opt.kind === 'copper' ? 'ComponentPad' : opt.kind === 'mask' ? 'SoldermaskPad' : 'PastePad'
  for (const fp of doc.footprints) {
    const side = footprintSide(fp)
    for (const pad of fp.pads) {
      const tht = !!pad.drill
      if (tht) {
        if (opt.kind === 'paste') continue // 通孔元件不做钢网
        if (layer !== 'top' && layer !== 'bottom') continue
      } else {
        if (side !== layer) continue
      }
      const w = pad.w + 2 * opt.expand
      const h = pad.h + 2 * opt.expand
      const drill = opt.kind === 'copper' && tht ? pad.drill : 0
      const q0 = quarterTurns(fp.rotation)
      // 底层镜像会把旋转方向反过来，90° 倍数对调宽高即可
      const q = q0 < 0 ? -1 : side === 'bottom' ? (4 - q0) % 4 : q0
      const region = padRegion(fp, pad, w, h, q0)
      if (region) {
        regions.push(region)
        add('C,' + mm3(0.1), func) // 区域绘制时需要一个已选中的 D 码
        continue
      }
      const swap = q === 1 || q === 3
      const aw = swap ? h : w
      const ah = swap ? w : h
      let ap: string
      if (pad.shape === 'circle') ap = 'C,' + mm3(w)
      else if (pad.shape === 'oval') ap = 'O,' + mm3(aw) + 'X' + mm3(ah)
      else ap = 'R,' + mm3(aw) + 'X' + mm3(ah)
      if (drill) ap += 'X' + mm3(drill)
      add(ap, func)
      const pos = fpPoint(fp, { x: pad.x, y: pad.y })
      flashes.push({ x: pos.x, y: pos.y, ap })
    }
  }
  return { aps: [...map.values()], flashes, regions }
}

function collectCopper(doc: PcbDocument, layer: string): { aps: ApertureEntry[]; flashes: FlashSpec[]; regions: Point[][] } {
  const map = new Map<string, ApertureEntry>()
  const flashes: FlashSpec[] = []
  const regions: Point[][] = []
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

  if (layer === 'top' || layer === 'bottom') {
    const pc = collectPads(doc, layer, { kind: 'copper', expand: 0 })
    for (const a of pc.aps) add(a.ap, a.func)
    flashes.push(...pc.flashes)
    regions.push(...pc.regions)
  }

  // 铜皮里的 circle/rect/oval 区域按中心点 flash 输出
  for (const r of doc.copper[layer] ?? []) {
    if (r.points.length === 0) continue
    const c = r.points[0]
    if (r.shape === 'circle') flashes.push({ x: c.x, y: c.y, ap: 'C,' + mm3(r.w ?? 0.4) })
    else if (r.shape === 'rect') flashes.push({ x: c.x, y: c.y, ap: 'R,' + mm3(r.w ?? 0.4) + 'X' + mm3(r.h ?? r.w ?? 0.4) })
    else if (r.shape === 'oval') flashes.push({ x: c.x, y: c.y, ap: 'O,' + mm3(r.w ?? 0.4) + 'X' + mm3(r.h ?? r.w ?? 0.4) })
  }

  for (const v of doc.vias) {
    const ap = 'C,' + mm3(v.diameter) + 'X' + mm3(v.drill)
    add(ap, 'ViaPad')
    flashes.push({ x: v.x, y: v.y, ap })
  }
  return { aps: [...map.values()], flashes, regions }
}

function header(x2: boolean, fileFunction: string, title: string, polarity?: 'Negative'): string[] {
  const lines = ['G04 Minihub EDA ' + title + '*']
  if (x2) {
    lines.push('%TF.Part,Single*%')
    lines.push('%TF.GenerationSoftware,MinihubEDA,' + VERSION + '*%')
    lines.push('%TF.FileFunction,' + fileFunction + '*%')
    if (polarity) lines.push('%TF.FilePolarity,' + polarity + '*%')
  }
  lines.push('%FSLAX34Y34*%')
  lines.push('%MOMM*%')
  lines.push('%LPD*%')
  return lines
}

function emitPolygonRegion(lines: string[], pts: Point[]): void {
  if (pts.length < 3) return
  lines.push('G36*')
  lines.push('X' + fmt(pts[0].x) + 'Y' + fmt(yFlip(pts[0].y)) + 'D02*')
  for (let i = 1; i < pts.length; i++) lines.push('X' + fmt(pts[i].x) + 'Y' + fmt(yFlip(pts[i].y)) + 'D01*')
  lines.push('X' + fmt(pts[0].x) + 'Y' + fmt(yFlip(pts[0].y)) + 'D01*')
  lines.push('G37*')
}

function buildCopperFile(doc: PcbDocument, layer: string, x2: boolean): string {
  const stack = layersOf(doc)
  const idx = stack.indexOf(layer) + 1
  const pos = layer === 'top' ? 'L1,Top' : layer === 'bottom' ? 'L' + stack.length + ',Bot' : 'L' + idx + ',Inr'
  const title = layer === 'top' ? 'top copper' : layer === 'bottom' ? 'bottom copper' : 'inner copper ' + layer
  const { aps, flashes, regions } = collectCopper(doc, layer)
  const lines = header(x2, 'Copper,' + pos, title)
  const codeFor = new Map<string, number>()
  let code = 10
  for (const e of aps) {
    codeFor.set(e.ap, code)
    if (x2) lines.push('%TA.AperFunction,' + e.func + '*%')
    lines.push('%ADD' + code + e.ap + '*%')
    code++
  }
  if (x2 && aps.length > 0) lines.push('%TD*%')

  const writeTrace = (pts: Point[], width: number): void => {
    if (pts.length < 2) return
    const c = codeFor.get('C,' + mm3(width)) ?? 10
    lines.push('D' + c + '*')
    lines.push('X' + fmt(pts[0].x) + 'Y' + fmt(yFlip(pts[0].y)) + 'D02*')
    for (let i = 1; i < pts.length; i++) lines.push('X' + fmt(pts[i].x) + 'Y' + fmt(yFlip(pts[i].y)) + 'D01*')
  }

  const firstCode = 10
  const hasRegions = regions.length > 0 || (doc.copper[layer] ?? []).some((r) => r.shape === 'polygon' || r.shape === 'trace')
  if (hasRegions) {
    lines.push('D' + firstCode + '*')
  }
  for (const r of doc.copper[layer] ?? []) {
    if (r.shape === 'polygon') emitPolygonRegion(lines, r.points)
  }
  for (const reg of regions) emitPolygonRegion(lines, reg)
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

function buildMaskFile(doc: PcbDocument, layer: 'top' | 'bottom', x2: boolean): string {
  const title = layer === 'top' ? 'top solder mask' : 'bottom solder mask'
  const func = 'Soldermask,' + (layer === 'top' ? 'Top' : 'Bot')
  const pc = collectPads(doc, layer, { kind: 'mask', expand: MASK_EXPAND })
  const lines = header(x2, func, title, 'Negative')
  const codeFor = new Map<string, number>()
  let code = 10
  for (const e of pc.aps) {
    codeFor.set(e.ap, code)
    if (x2) lines.push('%TA.AperFunction,' + e.func + '*%')
    lines.push('%ADD' + code + e.ap + '*%')
    code++
  }
  if (x2 && pc.aps.length > 0) lines.push('%TD*%')
  if (pc.regions.length > 0) lines.push('D10*')
  for (const reg of pc.regions) emitPolygonRegion(lines, reg)
  for (const f of pc.flashes) {
    const c = codeFor.get(f.ap)
    if (!c) continue
    lines.push('D' + c + '*')
    lines.push('X' + fmt(f.x) + 'Y' + fmt(yFlip(f.y)) + 'D03*')
  }
  lines.push('M02*')
  return lines.join('\n') + '\n'
}

function buildPasteFile(doc: PcbDocument, layer: 'top' | 'bottom', x2: boolean): string {
  const title = layer === 'top' ? 'top paste' : 'bottom paste'
  const func = 'Paste,' + (layer === 'top' ? 'Top' : 'Bot')
  const pc = collectPads(doc, layer, { kind: 'paste', expand: 0 })
  const lines = header(x2, func, title)
  const codeFor = new Map<string, number>()
  let code = 10
  for (const e of pc.aps) {
    codeFor.set(e.ap, code)
    if (x2) lines.push('%TA.AperFunction,' + e.func + '*%')
    lines.push('%ADD' + code + e.ap + '*%')
    code++
  }
  if (x2 && pc.aps.length > 0) lines.push('%TD*%')
  if (pc.regions.length > 0) lines.push('D10*')
  for (const reg of pc.regions) emitPolygonRegion(lines, reg)
  for (const f of pc.flashes) {
    const c = codeFor.get(f.ap)
    if (!c) continue
    lines.push('D' + c + '*')
    lines.push('X' + fmt(f.x) + 'Y' + fmt(yFlip(f.y)) + 'D03*')
  }
  lines.push('M02*')
  return lines.join('\n') + '\n'
}

function buildSilkFile(doc: PcbDocument, layer: 'top' | 'bottom', x2: boolean): string {
  const lines = header(x2, 'Legend,' + (layer === 'top' ? 'Top' : 'Bot'), layer === 'top' ? 'top silkscreen' : 'bottom silkscreen')
  lines.push('%ADD10C,0.1500*%')
  lines.push('D10*')
  for (const fp of doc.footprints) {
    if (footprintSide(fp) !== layer) continue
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

// 钻孔：plated=true 输出 PTH（过孔、焊盘孔、plated 的自定义孔）；false 输出 NPTH
function buildDrillFile(doc: PcbDocument, plated: boolean): string {
  const diameters = new Set<number>()
  const pushHole = (x: number, y: number, d: number): void => {
    diameters.add(round2(d))
  }
  for (const d of doc.drills) if (d.plated === plated) pushHole(d.x, d.y, d.diameter)
  if (plated) {
    for (const v of doc.vias) pushHole(v.x, v.y, v.drill)
    for (const fp of doc.footprints) {
      for (const p of fp.pads) if (p.drill) pushHole(fp.x, fp.y, p.drill)
    }
  }
  const sorted = [...diameters].sort((a, b) => a - b)
  const toolOf = new Map<number, number>()
  sorted.forEach((d, i) => toolOf.set(d, i + 1))
  const groups = new Map<number, string[]>()
  const push = (x: number, y: number, d: number): void => {
    const t = toolOf.get(round2(d))
    if (!t) return
    const arr = groups.get(t) ?? []
    arr.push('X' + x.toFixed(3) + 'Y' + (-y).toFixed(3))
    groups.set(t, arr)
  }
  for (const d of doc.drills) if (d.plated === plated) push(d.x, d.y, d.diameter)
  if (plated) {
    for (const v of doc.vias) push(v.x, v.y, v.drill)
    for (const fp of doc.footprints) {
      for (const p of fp.pads) {
        if (p.drill) {
          const pos = fpPoint(fp, { x: p.x, y: p.y })
          push(pos.x, pos.y, p.drill)
        }
      }
    }
  }
  const lines = ['M48', '; DRILL file (Minihub EDA)', '; FORMAT={-:-/ absolute / metric / decimal}', 'FMAT,2', 'METRIC']
  sorted.forEach((d, i) => lines.push('T' + (i + 1) + 'C' + d.toFixed(3)))
  lines.push('%', 'G90', 'G05')
  for (let t = 1; t <= sorted.length; t++) {
    const arr = groups.get(t)
    if (!arr || arr.length === 0) continue
    lines.push('T' + t)
    lines.push(...arr)
  }
  lines.push('T0', 'M30')
  return lines.join('\n') + '\n'
}

function hasPth(doc: PcbDocument): boolean {
  return doc.vias.length > 0 || doc.footprints.some((f) => f.pads.some((p) => !!p.drill)) || doc.drills.some((d) => d.plated)
}

function hasNpth(doc: PcbDocument): boolean {
  return doc.drills.some((d) => !d.plated)
}

function csvCell(v: string): string {
  const s = String(v ?? '')
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

function refSortKey(ref: string): [string, number] {
  const m = /^([A-Za-z_]+)(\d+)$/.exec(ref)
  return m ? [m[1].toUpperCase(), parseInt(m[2], 10)] : [ref.toUpperCase(), 0]
}

export function exportBom(doc: PcbDocument): string {
  const rows = ['Reference,Value,Footprint,Side,Description']
  const fps = [...doc.footprints].sort((a, b) => {
    const ka = refSortKey(a.ref)
    const kb = refSortKey(b.ref)
    return ka[0] === kb[0] ? ka[1] - kb[1] : ka[0] < kb[0] ? -1 : 1
  })
  for (const fp of fps) {
    rows.push([fp.ref, fp.value, fp.libraryId ?? '', footprintSide(fp) === 'bottom' ? 'Bottom' : 'Top', fp.desc ?? ''].map(csvCell).join(','))
  }
  return rows.join('\r\n') + '\r\n'
}

export function exportCpl(doc: PcbDocument): string {
  const rows = ['Designator,Val,Package,Mid X,Mid Y,Rotation,Layer']
  for (const fp of [...doc.footprints].sort((a, b) => {
    const ka = refSortKey(a.ref)
    const kb = refSortKey(b.ref)
    return ka[0] === kb[0] ? ka[1] - kb[1] : ka[0] < kb[0] ? -1 : 1
  })) {
    const rot = ((fp.rotation % 360) + 360) % 360
    rows.push([
      fp.ref,
      fp.value,
      fp.libraryId ?? 'Custom',
      fp.x.toFixed(3),
      (-fp.y).toFixed(3),
      rot.toFixed(1),
      footprintSide(fp) === 'bottom' ? 'Bottom' : 'Top'
    ]
      .map(csvCell)
      .join(','))
  }
  return rows.join('\r\n') + '\r\n'
}

export function exportNetlist(doc: PcbDocument): string {
  const rows = ['Net,Reference,Pin,Footprint,Side']
  const list: { net: string; ref: string; pin: string; fp: string; side: string }[] = []
  for (const fp of doc.footprints) {
    for (const pad of fp.pads) {
      const net = String(pad.net ?? '').trim()
      if (!net) continue
      list.push({ net, ref: fp.ref, pin: pad.pin ?? '', fp: fp.libraryId ?? '', side: footprintSide(fp) === 'bottom' ? 'Bottom' : 'Top' })
    }
  }
  list.sort((a, b) => {
    if (a.net !== b.net) return a.net < b.net ? -1 : 1
    const ka = refSortKey(a.ref)
    const kb = refSortKey(b.ref)
    if (ka[0] !== kb[0]) return ka[0] < kb[0] ? -1 : 1
    if (ka[1] !== kb[1]) return ka[1] - kb[1]
    const pa = parseInt(a.pin, 10)
    const pb = parseInt(b.pin, 10)
    if (!Number.isNaN(pa) && !Number.isNaN(pb) && pa !== pb) return pa - pb
    return a.pin < b.pin ? -1 : a.pin > b.pin ? 1 : 0
  })
  for (const r of list) rows.push([r.net, r.ref, r.pin, r.fp, r.side].map(csvCell).join(','))
  return rows.join('\r\n') + '\r\n'
}

function buildReadme(doc: PcbDocument, format: 'x1' | 'x2'): string {
  const base = sanitizeName(doc.name)
  const stack = layersOf(doc)
  const copperList = stack.map((l) => (l === 'top' ? base + '.GTL 顶层铜层' : l === 'bottom' ? base + '.GBL 底层铜层' : base + '.G' + l.replace('inner', '') + ' 内层铜层 ' + l))
  const lines = [
    'Minihub EDA 制造文件包',
    '板名: ' + doc.name,
    'Gerber 版本: ' + (format === 'x2' ? 'Gerber X2 (RS-274X)' : 'RS-274X (X1)'),
    '单位: mm，坐标格式 FSLAX34Y34（Y 向上），板框为 ' + base + '.GKO 的闭合轮廓（Profile,NP，线宽 0.127mm）。',
    '',
    '文件清单:',
    ...copperList.map((s) => '  ' + s),
    '  ' + base + '.GTS 顶层阻焊（开窗图形，单边外扩 ' + MASK_EXPAND.toFixed(2) + 'mm）',
    '  ' + base + '.GBS 底层阻焊（开窗图形，单边外扩 ' + MASK_EXPAND.toFixed(2) + 'mm）',
    '  ' + base + '.GTP 顶层钢网（仅非通孔贴片焊盘，1:1 开孔）',
    '  ' + base + '.GBP 底层钢网（仅非通孔贴片焊盘，1:1 开孔）',
    '  ' + base + '.GTO 顶层丝印 / ' + base + '.GBO 底层丝印',
    '  ' + base + '.TXT 金属化钻孔（PTH）+ 若存在非金属化孔则另有 ' + base + '-NPTH.TXT（NPTH）',
    '  ' + base + '-NETLIST.csv 网表（Net,Reference,Pin,Footprint,Side；由 PCB 焊盘的网络标注导出）',
    '  ' + base + '-BOM.csv 物料清单（Reference,Value,Footprint,Side,Description）',
    '  ' + base + '-CPL.csv 贴片坐标（Designator,Val,Package,Mid X,Mid Y,Rotation,Layer；Y 与 Gerber 同向）',
    '  FlyingProbeTesting.json 飞针测试文件（元件位号/层/坐标 + 引脚坐标/焊盘尺寸/钻孔/网络，单位 mm，Y 与 Gerber 同向；重新导入本包时会自动还原位号与网络）',
    '',
    '工艺约定:',
    '  - 过孔盖油：过孔不开阻焊窗；通孔焊盘（含钻孔）正反两面均开阻焊窗与铜环。',
    '  - 底层元件（属 Bottom 面）的焊盘/丝印/IPC 坐标已按从正面看镜像输出。',
    '  - 贴片坐标 Rotation 为逆时针角度（0~360），原点与 Gerber 相同（板坐标左下为原点）。',
    '  - 下单前请用制造前检查确认网络连通性/间距，并与板厂确认工艺能力（最小线宽/间距/孔径）。',
    ''
  ]
  return lines.join('\r\n')
}

export function exportGerber(doc: PcbDocument, format: 'x1' | 'x2'): ExportFile[] {
  const base = sanitizeName(doc.name)
  const x2 = format === 'x2'
  const stack = layersOf(doc)
  const copperFiles: ExportFile[] = stack.map((layer) => ({
    name: base + (layer === 'top' ? '.GTL' : layer === 'bottom' ? '.GBL' : '.G' + layer.replace('inner', '')),
    content: buildCopperFile(doc, layer, x2)
  }))
  const files: ExportFile[] = [
    ...copperFiles,
    { name: base + '.GTS', content: buildMaskFile(doc, 'top', x2) },
    { name: base + '.GBS', content: buildMaskFile(doc, 'bottom', x2) },
    { name: base + '.GTP', content: buildPasteFile(doc, 'top', x2) },
    { name: base + '.GBP', content: buildPasteFile(doc, 'bottom', x2) },
    { name: base + '.GTO', content: buildSilkFile(doc, 'top', x2) },
    { name: base + '.GBO', content: buildSilkFile(doc, 'bottom', x2) },
    { name: base + '.GKO', content: buildOutlineFile(doc, x2) }
  ]
  if (hasPth(doc)) files.push({ name: base + '.TXT', content: buildDrillFile(doc, true) })
  if (hasNpth(doc)) files.push({ name: base + '-NPTH.TXT', content: buildDrillFile(doc, false) })
  return files
}

export function exportManufacturing(doc: PcbDocument, format: 'x1' | 'x2'): ExportFile[] {
  const base = sanitizeName(doc.name)
  return [
    ...exportGerber(doc, format),
    { name: base + '-NETLIST.csv', content: exportNetlist(doc) },
    { name: base + '-BOM.csv', content: exportBom(doc) },
    { name: base + '-CPL.csv', content: exportCpl(doc) },
    // 飞针文件：位号/层/引脚坐标/焊盘/钻孔/网络，便于导入回来或做飞针测试
    { name: 'FlyingProbeTesting.json', content: buildFlyingProbeJson(doc) },
    { name: 'README.txt', content: buildReadme(doc, format) }
  ]
}
