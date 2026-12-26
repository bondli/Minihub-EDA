// 用途：PCB 渲染：网格、板框、走线、过孔、焊盘/元件、选中高亮、走线预览、标尺；documentBounds 等。
import type { PcbDocument, Point, Footprint, CopperRegion } from '@/types/pcb'
import { fpPoint, footprintSide } from '@/lib/geo'
import { layersOf, layerColor } from '@/types/layers'
import { getPcbConnectivity } from '@/netlist/connectivity'

export interface ViewState {
  scale: number
  offsetX: number
  offsetY: number
}

export interface LayerVis {
  copper: Record<string, boolean>
  silkscreen: boolean
  outline: boolean
  drill: boolean
}

export interface RenderOpts {
  theme: 'dark' | 'light'
  selection: Set<string>
  hover: Point | null
  ghost: Footprint | null
  rubber: Point[] | null
  preview?: Point[] | null
  previewWidth?: number
  draftOutline: Point[] | null
  draftClosed?: boolean
  /** 构图中的草稿层（给出时用该铜层颜色画预览：铺铜） */
  draftLayer?: string
  routeStart: Point | null
  /** 是否绘制未连通网络的飞线（默认不画） */
  showRatlines?: boolean
}

const PALETTE = {
  dark: {
    top: '#e07a5f',
    bottom: '#4ea8a0',
    silk: '#d7dbe0',
    outline: '#f2f3f5',
    drill: '#8a93a0',
    bg: '#101319',
    grid: '#191e27',
    gridStrong: '#222935',
    axis: '#39414f',
    select: '#40f0d0',
    hover: '#ffffff',
    ratline: '#e6b566'
  },
  light: {
    top: '#d4653f',
    bottom: '#2e8f85',
    silk: '#34393f',
    outline: '#1b1f26',
    drill: '#7a828e',
    bg: '#eef0f4',
    grid: '#e3e6eb',
    gridStrong: '#d6dbe2',
    axis: '#c2c9d4',
    select: '#0e7f73',
    hover: '#111418',
    ratline: '#c9821f'
  }
}

const GRID_STEPS = [10, 5, 2.5, 1, 0.5, 0.25, 0.1, 0.05, 0.025]

export function renderPcb(
  ctx: CanvasRenderingContext2D,
  doc: PcbDocument,
  view: ViewState,
  layers: LayerVis,
  opts: RenderOpts
): void {
  const pal = PALETTE[opts.theme]
  const dpr = window.devicePixelRatio || 1
  const W = ctx.canvas.width / dpr
  const H = ctx.canvas.height / dpr
  const bgAttr = document.documentElement.getAttribute('data-bg') || 'black'
  const bgFill = opts.theme === 'dark'
    ? (bgAttr === 'black' ? pal.bg : bgAttr === 'glass' ? 'rgba(16, 25, 36, 0.20)' : 'rgba(16, 22, 32, 0.48)')
    : (bgAttr === 'black' ? pal.bg : bgAttr === 'glass' ? 'rgba(240, 243, 248, 0.34)' : 'rgba(240, 243, 248, 0.64)')
  const sx = (x: number): number => view.offsetX + x * view.scale
  const sy = (y: number): number => view.offsetY + y * view.scale

  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = bgFill
  ctx.fillRect(0, 0, W, H)

  drawGrid(ctx, view, pal, W, H)

  // origin axes
  ctx.strokeStyle = pal.axis
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(sx(-2), sy(0))
  ctx.lineTo(sx(2), sy(0))
  ctx.moveTo(sx(0), sy(-2))
  ctx.lineTo(sx(0), sy(2))
  ctx.stroke()

  if (layers.outline) drawOutline(ctx, doc, sx, sy, pal, opts)
  if (layers.drill) drawDrills(ctx, doc, sx, sy, pal)
  const stack = layersOf(doc)
  // 先画内层再到外层：自下而上
  for (const l of [...stack].reverse()) {
    if (layers.copper[l] === false) continue
    drawCopper(ctx, doc.copper[l] ?? [], l, sx, sy, pal, opts)
  }
  for (const l of stack) {
    if (layers.copper[l] === false) continue
    drawTraces(ctx, doc, l, sx, sy, pal, opts)
  }
  drawVias(ctx, doc, sx, sy, pal, opts)
  drawFootprints(ctx, doc, sx, sy, view, pal, opts, layers)
  if (opts.showRatlines) drawRatlines(ctx, doc, sx, sy, pal)

  drawGhost(ctx, opts.ghost, opts.hover, sx, sy, view, pal)
  drawPreview(ctx, opts, sx, sy, pal)
  drawRubber(ctx, opts, sx, sy, pal)
  drawRulers(ctx, view, W, H, opts.theme)
}


function drawRatlines(ctx: CanvasRenderingContext2D, doc: PcbDocument, sx: (n: number) => number, sy: (n: number) => number, pal: Record<string, string>): void {
  const conn = getPcbConnectivity(doc)
  if (conn.ratlines.length === 0) return
  ctx.save()
  ctx.strokeStyle = pal.ratline
  ctx.lineWidth = 1
  ctx.setLineDash([5, 4])
  ctx.globalAlpha = 0.9
  ctx.beginPath()
  for (const r of conn.ratlines) {
    ctx.moveTo(sx(r.a.x), sy(r.a.y))
    ctx.lineTo(sx(r.b.x), sy(r.b.y))
  }
  ctx.stroke()
  ctx.restore()
}

export function drawRulers(ctx: CanvasRenderingContext2D, view: ViewState, W: number, H: number, theme: 'dark' | 'light'): void {
  const top = 18
  const left = 30
  const dark = theme === 'dark'
  const bg = dark ? 'rgba(15, 18, 24, 0.88)' : 'rgba(240, 242, 246, 0.94)'
  const tick = dark ? '#5b6470' : '#8a93a0'
  const text = dark ? '#9aa3af' : '#5b6470'
  const border = dark ? 'rgba(38, 44, 55, 0.9)' : 'rgba(200, 205, 212, 0.9)'
  ctx.save()
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, top)
  ctx.fillRect(0, 0, left, H)
  ctx.strokeStyle = border
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, top + 0.5)
  ctx.lineTo(W, top + 0.5)
  ctx.moveTo(left + 0.5, 0)
  ctx.lineTo(left + 0.5, H)
  ctx.stroke()
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500]
  let step = 1000
  for (const s of steps) {
    if (s * view.scale >= 46) {
      step = s
      break
    }
  }
  const minor = step / 5
  ctx.strokeStyle = tick
  ctx.fillStyle = text
  ctx.font = '10px system-ui, sans-serif'
  const fmt = (v: number): string => (Math.abs(v) < 1e-9 ? '0' : step >= 1 ? String(Math.round(v)) : v.toFixed(1))
  const wx0 = (0 - view.offsetX) / view.scale
  const wx1 = (W - view.offsetX) / view.scale
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  const x0 = Math.ceil(wx0 / minor) * minor
  for (let t = x0; t <= wx1; t += minor) {
    const px = view.offsetX + t * view.scale
    if (px < left) continue
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6
    ctx.beginPath()
    ctx.moveTo(Math.round(px) + 0.5, top - (major ? 7 : 3))
    ctx.lineTo(Math.round(px) + 0.5, top - 0.5)
    ctx.stroke()
    if (major) ctx.fillText(fmt(t), px, 2)
  }
  const wy0 = (0 - view.offsetY) / view.scale
  const wy1 = (H - view.offsetY) / view.scale
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const y0 = Math.ceil(wy0 / minor) * minor
  for (let t = y0; t <= wy1; t += minor) {
    const py = view.offsetY + t * view.scale
    if (py < top) continue
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6
    ctx.beginPath()
    ctx.moveTo(left - (major ? 7 : 3), Math.round(py) + 0.5)
    ctx.lineTo(left - 0.5, Math.round(py) + 0.5)
    ctx.stroke()
    if (major) ctx.fillText(fmt(t), 2, py)
  }
  ctx.fillStyle = text
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('mm', left / 2, top / 2 + 1)
  ctx.restore()
}

function drawGrid(ctx: CanvasRenderingContext2D, view: ViewState, pal: Record<string, string>, W: number, H: number): void {
  let step = GRID_STEPS[GRID_STEPS.length - 1]
  for (const s of GRID_STEPS) {
    if (s * view.scale >= 6) { step = s; break }
  }
  const px = step * view.scale
  const x0 = ((-view.offsetX / view.scale) % step + step) % step
  const y0 = ((-view.offsetY / view.scale) % step + step) % step
  ctx.strokeStyle = pal.grid
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = x0 * view.scale; x < W; x += px) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, H)
  }
  for (let y = y0 * view.scale; y < H; y += px) {
    ctx.moveTo(0, y)
    ctx.lineTo(W, y)
  }
  ctx.stroke()
}

function drawOutline(ctx: CanvasRenderingContext2D, doc: PcbDocument, sx: (n: number) => number, sy: (n: number) => number, pal: Record<string, string>, opts: RenderOpts): void {
  for (let i = 0; i < doc.outline.length; i++) {
    const poly = doc.outline[i]
    if (poly.length < 2) continue
    const sel = opts.selection.has('outline:' + i)
    ctx.strokeStyle = sel ? pal.select : pal.outline
    ctx.lineWidth = Math.max(1.4, 0.15 * (sx(1) - sx(0))) + (sel ? 1.5 : 0)
    ctx.beginPath()
    ctx.moveTo(sx(poly[0].x), sy(poly[0].y))
    for (let k = 1; k < poly.length; k++) ctx.lineTo(sx(poly[k].x), sy(poly[k].y))
    ctx.closePath()
    ctx.stroke()
  }
  if (opts.draftOutline && opts.draftOutline.length > 0) {
    const draftColor = opts.draftLayer ? (opts.draftLayer === 'top' ? pal.top : opts.draftLayer === 'bottom' ? pal.bottom : layerColor(opts.draftLayer)) : pal.outline
    ctx.strokeStyle = draftColor
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    ctx.moveTo(sx(opts.draftOutline[0].x), sy(opts.draftOutline[0].y))
    for (let i = 1; i < opts.draftOutline.length; i++) ctx.lineTo(sx(opts.draftOutline[i].x), sy(opts.draftOutline[i].y))
    if (opts.draftClosed) {
      ctx.closePath()
      ctx.globalAlpha = 0.22
      ctx.fillStyle = draftColor
      ctx.fill()
      ctx.globalAlpha = 1
    } else if (opts.hover) {
      ctx.lineTo(sx(opts.hover.x), sy(opts.hover.y))
    }
    ctx.stroke()
    ctx.setLineDash([])
  }
}

function drawDrills(ctx: CanvasRenderingContext2D, doc: PcbDocument, sx: (n: number) => number, sy: (n: number) => number, pal: Record<string, string>): void {
  ctx.fillStyle = pal.drill
  for (const d of doc.drills) {
    ctx.beginPath()
    ctx.arc(sx(d.x), sy(d.y), Math.max(1.5, (d.diameter / 2) * (sx(1) - sx(0))), 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawCopper(ctx: CanvasRenderingContext2D, regions: CopperRegion[], layer: string, sx: (n: number) => number, sy: (n: number) => number, pal: Record<string, string>, opts: RenderOpts): void {
  const color = layer === 'top' ? pal.top : layer === 'bottom' ? pal.bottom : layerColor(layer)
  for (const r of regions) {
    const sel = opts.selection.has(r.id)
    ctx.strokeStyle = sel ? pal.select : color
    ctx.fillStyle = sel ? pal.select : color
    if (r.shape === 'trace') {
      const width = (r.width ?? r.w ?? 0.2) * (sx(1) - sx(0))
      ctx.lineWidth = Math.max(1, width)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      if (r.points.length > 0) ctx.moveTo(sx(r.points[0].x), sy(r.points[0].y))
      for (let i = 1; i < r.points.length; i++) ctx.lineTo(sx(r.points[i].x), sy(r.points[i].y))
      ctx.stroke()
    } else if (r.shape === 'circle') {
      const d = (r.w ?? 0.4) * (sx(1) - sx(0))
      ctx.globalAlpha = 0.55
      ctx.beginPath()
      ctx.arc(sx(r.points[0].x), sy(r.points[0].y), d / 2, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
      if (sel) {
        ctx.lineWidth = 1.6
        ctx.strokeStyle = pal.select
        ctx.stroke()
      }
    } else if (r.shape === 'rect') {
      const w = (r.w ?? 0.4) * (sx(1) - sx(0))
      const h = (r.h ?? r.w ?? 0.4) * (sx(1) - sx(0))
      ctx.globalAlpha = 0.55
      ctx.fillRect(sx(r.points[0].x) - w / 2, sy(r.points[0].y) - h / 2, w, h)
      ctx.globalAlpha = 1
    } else if (r.shape === 'oval') {
      const w = (r.w ?? 0.4) * (sx(1) - sx(0))
      const h = (r.h ?? r.w ?? 0.4) * (sx(1) - sx(0))
      ctx.globalAlpha = 0.55
      ctx.beginPath()
      ctx.ellipse(sx(r.points[0].x), sy(r.points[0].y), w / 2, h / 2, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    } else {
      // polygon
      if (r.points.length < 3) continue
      ctx.globalAlpha = 0.55
      ctx.beginPath()
      ctx.moveTo(sx(r.points[0].x), sy(r.points[0].y))
      for (let i = 1; i < r.points.length; i++) ctx.lineTo(sx(r.points[i].x), sy(r.points[i].y))
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.lineWidth = Math.max(1, 0.1 * (sx(1) - sx(0)))
      ctx.stroke()
    }
  }
}

function drawTraces(ctx: CanvasRenderingContext2D, doc: PcbDocument, layer: string, sx: (n: number) => number, sy: (n: number) => number, pal: Record<string, string>, opts: RenderOpts): void {
  const color = layer === 'top' ? pal.top : layer === 'bottom' ? pal.bottom : layerColor(layer)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const t of doc.traces) {
    if (t.layer !== layer) continue
    const selected = opts.selection.has(t.id)
    ctx.strokeStyle = selected ? pal.select : color
    ctx.lineWidth = Math.max(1.5, t.width * (sx(1) - sx(0)))
    ctx.beginPath()
    if (t.points.length > 0) ctx.moveTo(sx(t.points[0].x), sy(t.points[0].y))
    for (let i = 1; i < t.points.length; i++) ctx.lineTo(sx(t.points[i].x), sy(t.points[i].y))
    ctx.stroke()
    if (selected) {
      for (let i = 0; i < t.points.length; i++) {
        const px = sx(t.points[i].x)
        const py = sy(t.points[i].y)
        ctx.beginPath()
        if (i === 0) {
          ctx.arc(px, py, 4, 0, Math.PI * 2)
          ctx.fillStyle = pal.bg
          ctx.fill()
          ctx.lineWidth = 1.6
          ctx.strokeStyle = pal.select
          ctx.stroke()
          ctx.beginPath()
          ctx.moveTo(px - 2.5, py)
          ctx.lineTo(px + 2.5, py)
          ctx.stroke()
        } else {
          ctx.arc(px, py, 4.5, 0, Math.PI * 2)
          ctx.fillStyle = pal.select
          ctx.fill()
        }
      }
    }
  }
}

function drawVias(ctx: CanvasRenderingContext2D, doc: PcbDocument, sx: (n: number) => number, sy: (n: number) => number, pal: Record<string, string>, opts: RenderOpts): void {
  for (const v of doc.vias) {
    const r = (v.diameter / 2) * (sx(1) - sx(0))
    const hole = (v.drill / 2) * (sx(1) - sx(0))
    ctx.beginPath()
    ctx.arc(sx(v.x), sy(v.y), Math.max(2, r), 0, Math.PI * 2)
    ctx.fillStyle = opts.selection.has(v.id) ? pal.select : pal.drill
    ctx.fill()
    ctx.beginPath()
    ctx.arc(sx(v.x), sy(v.y), Math.max(1, hole), 0, Math.PI * 2)
    ctx.fillStyle = pal.bg
    ctx.fill()
  }
}

function drawFootprints(ctx: CanvasRenderingContext2D, doc: PcbDocument, sx: (n: number) => number, sy: (n: number) => number, view: ViewState, pal: Record<string, string>, opts: RenderOpts, layers: LayerVis): void {
  const k = sx(1) - sx(0)
  for (const fp of doc.footprints) {
    const side = footprintSide(fp)
    const copperVisible = layers.copper[side] !== false
    const silkVisible = layers.silkscreen !== false
    if (!copperVisible && !silkVisible) continue
    const selected = opts.selection.has(fp.id)
    const cxp = sx(fp.x)
    const cyp = sy(fp.y)
    const padColor = side === 'bottom' ? pal.bottom : pal.top
    ctx.save()
    ctx.translate(cxp, cyp)
    ctx.rotate((fp.rotation * Math.PI) / 180)
    // 底层元件在正面视角下水平镜像（与 Gerber 顶层视角一致）
    if (side === 'bottom') ctx.scale(-1, 1)

    if (copperVisible) {
      for (const pad of fp.pads) {
        const pw = pad.w * k
        const ph = pad.h * k
        if (pad.shape === 'circle') {
          ctx.beginPath()
          ctx.arc(pad.x * k, pad.y * k, pw / 2, 0, Math.PI * 2)
          ctx.fillStyle = padColor
          ctx.fill()
          if (pad.drill) {
            ctx.beginPath()
            ctx.arc(pad.x * k, pad.y * k, (pad.drill * k) / 2, 0, Math.PI * 2)
            ctx.fillStyle = pal.bg
            ctx.fill()
          }
        } else {
          ctx.fillStyle = padColor
          ctx.fillRect(pad.x * k - pw / 2, pad.y * k - ph / 2, pw, ph)
          if (pad.drill) {
            ctx.beginPath()
            ctx.arc(pad.x * k, pad.y * k, (pad.drill * k) / 2, 0, Math.PI * 2)
            ctx.fillStyle = pal.bg
            ctx.fill()
          }
        }
      }
    }

    if (silkVisible) {
      ctx.strokeStyle = selected ? pal.select : pal.silk
      ctx.lineWidth = Math.max(1, 0.15 * k)
      for (const poly of fp.silkscreen) {
        if (poly.points.length < 2) continue
        ctx.beginPath()
        ctx.moveTo(poly.points[0].x * k, poly.points[0].y * k)
        for (let i = 1; i < poly.points.length; i++) ctx.lineTo(poly.points[i].x * k, poly.points[i].y * k)
        ctx.closePath()
        ctx.stroke()
      }
    }
    ctx.restore()

    if (view.scale >= 6) {
      ctx.fillStyle = selected ? pal.select : pal.silk
      ctx.font = Math.max(9, 1.05 * k) + 'px ' + 'Inter, system-ui, sans-serif'
      ctx.textAlign = 'left'
      ctx.fillText(fp.ref, cxp + 0.6 * k, cyp - 0.55 * k)
      ctx.fillStyle = pal.axis
      ctx.font = Math.max(8, 0.85 * k) + 'px ' + 'Inter, system-ui, sans-serif'
      ctx.fillText(fp.side === 'bottom' ? (fp.value ? fp.value + ' · B' : 'B') : fp.value, cxp + 0.6 * k, cyp + 0.75 * k)
    }
  }
}

function drawGhost(ctx: CanvasRenderingContext2D, ghost: Footprint | null, hover: Point | null, sx: (n: number) => number, sy: (n: number) => number, view: ViewState, pal: Record<string, string>): void {
  if (!ghost || !hover) return
  const k = sx(1) - sx(0)
  ctx.save()
  ctx.globalAlpha = 0.55
  ctx.translate(sx(hover.x), sy(hover.y))
  ctx.rotate((ghost.rotation * Math.PI) / 180)
  for (const pad of ghost.pads) {
    const pw = pad.w * k
    const ph = pad.h * k
    if (pad.shape === 'circle') {
      ctx.beginPath()
      ctx.arc(pad.x * k, pad.y * k, pw / 2, 0, Math.PI * 2)
      ctx.fillStyle = pal.top
      ctx.fill()
    } else {
      ctx.fillStyle = pal.top
      ctx.fillRect(pad.x * k - pw / 2, pad.y * k - ph / 2, pw, ph)
    }
  }
  ctx.strokeStyle = pal.silk
  ctx.lineWidth = Math.max(1, 0.15 * k)
  for (const poly of ghost.silkscreen) {
    if (poly.points.length < 2) continue
    ctx.beginPath()
    ctx.moveTo(poly.points[0].x * k, poly.points[0].y * k)
    for (let i = 1; i < poly.points.length; i++) ctx.lineTo(poly.points[i].x * k, poly.points[i].y * k)
    ctx.closePath()
    ctx.stroke()
  }
  ctx.restore()
  ctx.globalAlpha = 1
}

function drawPreview(ctx: CanvasRenderingContext2D, opts: RenderOpts, sx: (n: number) => number, sy: (n: number) => number, pal: Record<string, string>): void {
  const pts = opts.preview
  if (!pts || pts.length < 2) return
  const k = sx(1) - sx(0)
  ctx.strokeStyle = pal.select
  ctx.globalAlpha = 0.75
  ctx.lineWidth = Math.max(1.5, (opts.previewWidth ?? 0.3) * k)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(sx(pts[0].x), sy(pts[0].y))
  for (let i = 1; i < pts.length; i++) ctx.lineTo(sx(pts[i].x), sy(pts[i].y))
  ctx.stroke()
  // live length annotation (mm)
  let len = 0
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  ctx.globalAlpha = 1
  ctx.font = '11px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const label = len.toFixed(2) + ' mm'
  const lx = sx(pts[pts.length - 1].x) + 12
  const ly = sy(pts[pts.length - 1].y) - 12
  const tw = ctx.measureText(label).width
  ctx.fillStyle = 'rgba(18, 22, 30, 0.85)'
  ctx.fillRect(lx - 4, ly - 9, tw + 8, 18)
  ctx.fillStyle = pal.select
  ctx.fillText(label, lx, ly)
}

function drawRubber(ctx: CanvasRenderingContext2D, opts: RenderOpts, sx: (n: number) => number, sy: (n: number) => number, pal: Record<string, string>): void {
  if (!opts.rubber || opts.rubber.length === 0 || !opts.hover) return
  const last = opts.rubber[opts.rubber.length - 1]
  ctx.strokeStyle = pal.hover
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.moveTo(sx(last.x), sy(last.y))
  ctx.lineTo(sx(opts.hover.x), sy(opts.hover.y))
  ctx.stroke()
  ctx.setLineDash([])
}

export function documentBounds(doc: PcbDocument): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const eat = (x: number, y: number, r: number = 0): void => {
    if (x - r < minX) minX = x - r
    if (x + r > maxX) maxX = x + r
    if (y - r < minY) minY = y - r
    if (y + r > maxY) maxY = y + r
  }
  for (const poly of doc.outline) for (const p of poly) eat(p.x, p.y)
  for (const layer of layersOf(doc)) {
    for (const r of doc.copper[layer] ?? []) {
      if (r.shape === 'trace') {
        const w = (r.width ?? r.w ?? 0.2) / 2
        for (const p of r.points) eat(p.x, p.y, w)
      } else if (r.shape === 'polygon') {
        for (const p of r.points) eat(p.x, p.y)
      } else {
        const rad = Math.max(r.w ?? 0, r.h ?? 0) / 2
        for (const p of r.points) eat(p.x, p.y, rad)
      }
    }
  }
  for (const fp of doc.footprints) {
    for (const pad of fp.pads) {
      const at = fpPoint(fp, { x: pad.x, y: pad.y })
      eat(at.x, at.y, Math.max(pad.w, pad.h) / 2)
    }
    for (const poly of fp.silkscreen) {
      for (const pt of poly.points) {
        const at = fpPoint(fp, pt)
        eat(at.x, at.y)
      }
    }
  }
  for (const t of doc.traces) for (const p of t.points) eat(p.x, p.y, t.width / 2)
  for (const v of doc.vias) eat(v.x, v.y, v.diameter / 2)
  for (const d of doc.drills) eat(d.x, d.y, d.diameter / 2)
  if (!isFinite(minX)) return null
  return { minX, minY, maxX, maxY }
}