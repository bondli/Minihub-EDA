// 用途：原理图画布：符号与引脚绘制、导线（正交拐角+引脚吸附）、网络标签、选择/拖动、导线顶点与端头拖动、缩放平移、标尺。
import { useEffect, useRef, useState } from 'react'
import type { SchDocument, SchKind, SchPoint, SchComponent, SchLabel } from '@/types/sch'
import { findSymbol } from './symbols'
import type { SchAction } from './schStore'
import { instantiateSchComp } from './schStore'
import { snapPoint, uid } from '@/lib/geo'
import { drawRulers } from '@/editor/canvasRenderer'
import { Button } from '@/components/ui/button'
import { Trash2, X } from 'lucide-react'

export type SchTool = 'select' | 'place' | 'wire' | 'label'

interface SchCanvasProps {
  doc: SchDocument
  dispatch: (a: SchAction) => void
  tool: SchTool
  placement: SchKind | null
  labelText: string
  grid: number
  theme: 'dark' | 'light'
  selection: Set<string>
  setSelection: (s: Set<string>) => void
  requestRef: (prefix: string) => string
  onToolChange: (t: SchTool) => void
  fitSignal: number
  /** 只读成员：不弹右键删除菜单 */
  readOnly?: boolean
}

const PAL = {
  dark: { bg: '#101319', grid: '#191e27', axis: '#39414f', wire: '#5cba8c', comp: '#e8eaed', pin: '#9aa3af', text: '#e8eaed', dim: '#8a93a0', sel: '#40f0d0' },
  light: { bg: '#f2f4f7', grid: '#e4e8ee', axis: '#c2c9d4', wire: '#2f8a5e', comp: '#1b1f26', pin: '#5b6470', text: '#1b1f26', dim: '#5b6470', sel: '#0e7f73' }
}

function bboxOf(kind: SchKind): { w: number; h: number } {
  const custom = findSymbol(kind)
  if (custom && !['resistor', 'capacitor', 'inductor', 'diode', 'led', 'gnd', 'vcc', 'ic', 'connector2', 'connector4', 'switch', 'crystal', 'testpoint'].includes(kind)) {
    let w = custom.width
    let h = custom.height
    for (const p of custom.pins) {
      w = Math.max(w, 2 * Math.abs(p.x))
      h = Math.max(h, 2 * Math.abs(p.y))
    }
    return { w, h }
  }
  switch (kind) {
    case 'ic': return { w: 22, h: 26 }
    case 'connector2': return { w: 15, h: 10 }
    case 'connector4': return { w: 15, h: 18 }
    case 'gnd': return { w: 8, h: 7 }
    case 'vcc': return { w: 6, h: 7 }
    case 'led': return { w: 15, h: 7 }
    case 'crystal': return { w: 15, h: 7 }
    default: return { w: 15, h: 6 }
  }
}

function rot(p: SchPoint, deg: number): SchPoint {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }
}

function drawSymbolBody(ctx: CanvasRenderingContext2D, kind: SchKind, k: number, def?: { width: number; height: number; pins: { name: string; x: number; y: number }[] }): void {
  ctx.lineWidth = 1.6 / k
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const ln = (x1: number, y1: number, x2: number, y2: number): void => {
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }
  const bx = (x: number, y: number, w: number, h: number): void => {
    ctx.strokeRect(x, y, w, h)
  }
  const ci = (x: number, y: number, r: number): void => {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  switch (kind) {
    case 'resistor':
      bx(-4, -1.75, 8, 3.5)
      break
    case 'capacitor':
      ln(-0.9, -2.4, -0.9, 2.4)
      ln(0.9, -2.4, 0.9, 2.4)
      break
    case 'inductor':
      for (let i = 0; i < 4; i++) {
        ctx.beginPath()
        ctx.arc(-3 + i * 2, 0, 1, Math.PI, 0)
        ctx.stroke()
      }
      break
    case 'diode':
    case 'led':
      ctx.beginPath()
      ctx.moveTo(-2, -2)
      ctx.lineTo(-2, 2)
      ctx.lineTo(2, 0)
      ctx.closePath()
      ctx.stroke()
      ln(2, -2, 2, 2)
      if (kind === 'led') {
        ln(-1.6, 1.2, -1.6, 3)
        ln(0.6, 1.2, 0.6, 3)
      }
      break
    case 'gnd':
      ln(0, -2.5, 0, 0)
      ln(-3, 0, 3, 0)
      ln(-2, 1.1, 2, 1.1)
      ln(-1, 2.2, 1, 2.2)
      break
    case 'vcc':
      ln(0, 2.5, 0, -0.6)
      ci(0, -1.8, 1.2)
      break
    case 'ic':
      bx(-7, -11, 14, 22)
      for (const y of [-9, -3, 3, 9]) {
        ln(-10, y, -7, y)
        ln(10, y, 7, y)
      }
      break
    case 'connector2':
      bx(-3, -4, 6, 8)
      ln(-6.5, -3, -3, -3)
      ln(-6.5, 3, -3, 3)
      break
    case 'connector4':
      bx(-3, -8, 6, 16)
      for (const y of [-6, -2, 2, 6]) ln(-6.5, y, -3, y)
      break
    case 'switch':
      ci(-2.5, 0, 0.7)
      ci(2.5, 0, 0.7)
      ln(-2.1, -0.5, 2.3, -1.6)
      break
    case 'crystal':
      bx(-1.5, -2.5, 3, 5)
      ln(-3.2, -2.8, -3.2, 2.8)
      ln(3.2, -2.8, 3.2, 2.8)
      break
    case 'testpoint':
      ci(0, 0, 1.2)
      break
    default: {
      // 自定义元件：矩形本体 + 引脚引线（引脚伸出本体的部分画成线）
      if (!def) break
      bx(-def.width / 2, -def.height / 2, def.width, def.height)
      for (const pin of def.pins) {
        if (Math.abs(pin.x) > def.width / 2 + 1e-6) ln(Math.sign(pin.x) * (def.width / 2), pin.y, pin.x, pin.y)
        else if (Math.abs(pin.y) > def.height / 2 + 1e-6) ln(pin.x, Math.sign(pin.y) * (def.height / 2), pin.x, pin.y)
      }
      break
    }
  }
}

export default function SchCanvas(props: SchCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef(props)
  propsRef.current = props
  const view = useRef({ scale: 10, offsetX: 400, offsetY: 300 })
  const hover = useRef<SchPoint | null>(null)
  const anchors = useRef<SchPoint[] | null>(null)
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null)
  const panning = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)
  const wireDrag = useRef<{ sx: number; sy: number; moved: boolean } | null>(null)
  const pointDrag = useRef<{ id: string; index: number } | null>(null)
  const labelDrag = useRef<{ id: string } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; kind: 'component' | 'wire' | 'label' } | null>(null)

  const toWorld = (cx: number, cy: number): SchPoint => {
    const r = (canvasRef.current as HTMLCanvasElement).getBoundingClientRect()
    return { x: (cx - r.left - view.current.offsetX) / view.current.scale, y: (cy - r.top - view.current.offsetY) / view.current.scale }
  }

  const pinAt = (w: SchPoint): SchPoint | null => {
    const p = propsRef.current
    const tol = 10 / view.current.scale
    for (const c of p.doc.components) {
      for (const pin of c.pins) {
        const rp = rot(pin, c.rotation)
        const wx = c.x + rp.x
        const wy = c.y + rp.y
        if (Math.hypot(w.x - wx, w.y - wy) <= tol) return { x: wx, y: wy }
      }
    }
    return null
  }

  const snap = (w: SchPoint): SchPoint => {
    const p = pinAt(w)
    if (p) return p
    return snapPoint(w, propsRef.current.grid)
  }

  // 标签命中区：锚点在左中，文字向右延伸
  const labelAt = (w: SchPoint): SchLabel | null => {
    for (const l of propsRef.current.doc.labels) {
      const lw = Math.max(2, l.text.length * 0.95)
      if (w.x >= l.x - 0.5 && w.x <= l.x + lw && Math.abs(w.y - l.y) <= 1.4) return l
    }
    return null
  }

  // 标签锚点吸附：优先引脚 → 线段上最近点（保持导线连接精确）→ 栅格
  const snapLabel = (w: SchPoint): SchPoint => {
    const p = propsRef.current
    const pin = pinAt(w)
    if (pin) return pin
    const tol = 8 / view.current.scale
    let best: SchPoint | null = null
    let bestD = tol
    for (const ww of p.doc.wires) {
      for (let i = 0; i < ww.points.length - 1; i++) {
        const a = ww.points[i]
        const b = ww.points[i + 1]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const l2 = dx * dx + dy * dy
        let t = l2 === 0 ? 0 : ((w.x - a.x) * dx + (w.y - a.y) * dy) / l2
        t = Math.max(0, Math.min(1, t))
        const q = { x: a.x + t * dx, y: a.y + t * dy }
        const d = Math.hypot(w.x - q.x, w.y - q.y)
        if (d < bestD) { bestD = d; best = q }
      }
    }
    return best ?? snapPoint(w, p.grid)
  }

  const fit = (): void => {
    const canvas = canvasRef.current
    if (!canvas) return
    const p = propsRef.current
    const W = canvas.clientWidth || 800
    const H = canvas.clientHeight || 600
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    const eat = (x: number, y: number, r: number): void => { if (x - r < minX) minX = x - r; if (x + r > maxX) maxX = x + r; if (y - r < minY) minY = y - r; if (y + r > maxY) maxY = y + r }
    for (const c of p.doc.components) { const b = bboxOf(c.kind); eat(c.x, c.y, Math.max(b.w, b.h) / 2) }
    for (const w of p.doc.wires) for (const pt of w.points) eat(pt.x, pt.y, 0)
    for (const l of p.doc.labels) eat(l.x, l.y, 4)
    if (!isFinite(minX)) { view.current = { scale: 10, offsetX: W / 2, offsetY: H / 2 }; return }
    const bw = Math.max(maxX - minX, 10), bh = Math.max(maxY - minY, 10)
    const s = Math.min(40, Math.max(2, Math.min(W / (bw * 1.25), H / (bh * 1.25))))
    view.current = { scale: s, offsetX: W / 2 - ((minX + maxX) / 2) * s, offsetY: H / 2 - ((minY + maxY) / 2) * s }
  }

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement
    const resize = (): void => {
      const parent = canvas.parentElement as HTMLElement
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.max(1, parent.clientWidth * dpr)
      canvas.height = Math.max(1, parent.clientHeight * dpr)
      canvas.style.width = parent.clientWidth + 'px'
      canvas.style.height = parent.clientHeight + 'px'
      ;(canvas.getContext('2d') as CanvasRenderingContext2D).setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    fit()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas.parentElement as HTMLElement)

    let raf = 0
    const loop = (): void => {
      const p = propsRef.current
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
      const pal = PAL[p.theme]
      const W = canvas.width / (window.devicePixelRatio || 1)
      const H = canvas.height / (window.devicePixelRatio || 1)
      const v = view.current
      const sx = (x: number): number => v.offsetX + x * v.scale
      const sy = (y: number): number => v.offsetY + y * v.scale
      const bgAttr = document.documentElement.getAttribute('data-bg') || 'black'
      const bgFill = p.theme === 'dark'
    ? (bgAttr === 'black' ? pal.bg : bgAttr === 'glass' ? 'rgba(16, 25, 36, 0.20)' : 'rgba(16, 22, 32, 0.48)')
    : (bgAttr === 'black' ? pal.bg : bgAttr === 'glass' ? 'rgba(240, 243, 248, 0.34)' : 'rgba(240, 243, 248, 0.64)')
      ctx.clearRect(0, 0, W, H)
      ctx.fillStyle = bgFill
      ctx.fillRect(0, 0, W, H)
      // grid
      let step = 10
      for (const g of [20, 10, 5, 2.5]) { if (g * v.scale >= 8) { step = g; break } step = g }
      ctx.strokeStyle = pal.grid
      ctx.lineWidth = 1
      ctx.beginPath()
      const gx0 = ((-v.offsetX / v.scale) % step + step) % step
      const gy0 = ((-v.offsetY / v.scale) % step + step) % step
      for (let x = gx0 * v.scale; x < W; x += step * v.scale) { ctx.moveTo(x, 0); ctx.lineTo(x, H) }
      for (let y = gy0 * v.scale; y < H; y += step * v.scale) { ctx.moveTo(0, y); ctx.lineTo(W, y) }
      ctx.stroke()

      // wires
      for (const w of p.doc.wires) {
        ctx.strokeStyle = p.selection.has(w.id) ? pal.sel : pal.wire
        ctx.lineWidth = Math.max(1.5, 0.38 * v.scale)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.beginPath()
        if (w.points.length) ctx.moveTo(sx(w.points[0].x), sy(w.points[0].y))
        for (let i = 1; i < w.points.length; i++) ctx.lineTo(sx(w.points[i].x), sy(w.points[i].y))
        ctx.stroke()
        if (p.selection.has(w.id)) {
          for (let i = 0; i < w.points.length; i++) {
            const px = sx(w.points[i].x)
            const py = sy(w.points[i].y)
            ctx.beginPath()
            if (i === 0) {
              ctx.arc(px, py, 4, 0, Math.PI * 2)
              ctx.fillStyle = pal.bg
              ctx.fill()
              ctx.lineWidth = 1.6
              ctx.strokeStyle = pal.sel
              ctx.stroke()
              ctx.beginPath()
              ctx.moveTo(px - 2.5, py)
              ctx.lineTo(px + 2.5, py)
              ctx.stroke()
            } else {
              ctx.arc(px, py, 4.5, 0, Math.PI * 2)
              ctx.fillStyle = pal.sel
              ctx.fill()
            }
          }
        }
      }

      // labels：重叠去杂。多个标签压在一起时只画第一个（选中的始终画），其余只留锚点，
      // 避免满屏重复的「N1」把元件和导线盖住；数据本身不动。
      const labelBoxes: number[][] = []
      for (const l of p.doc.labels) {
        const sel = p.selection.has(l.id)
        const color = sel ? pal.sel : pal.wire
        const tx = sx(l.x)
        const ty = sy(l.y)
        const fs = Math.max(11, 1.25 * v.scale)
        ctx.font = fs + 'px system-ui, sans-serif'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        const w = ctx.measureText(l.text).width
        const box = [tx, ty - fs * 0.62, tx + w, ty + fs * 0.62]
        const pad = fs * 0.15
        const overlaps = labelBoxes.some((b) => box[0] < b[2] + pad && box[2] > b[0] - pad && box[1] < b[3] + pad * 0.5 && box[3] > b[1] - pad * 0.5)
        if (sel || !overlaps) {
          // 底色描边：标签贴在导线上时文字仍可读
          ctx.lineWidth = 4
          ctx.lineJoin = 'round'
          ctx.strokeStyle = pal.bg
          ctx.strokeText(l.text, tx, ty)
          ctx.fillStyle = color
          ctx.fillText(l.text, tx, ty)
          labelBoxes.push(box)
        } else {
          labelBoxes.push([tx, ty - 2, tx + 2, ty + 2])
        }
        // 锚点圆点：标明标签实际吸附位置（画在文字上层）
        ctx.beginPath()
        ctx.arc(tx, ty, sel ? 3.2 : overlaps ? 1.6 : 2.2, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.fill()
      }

      // components
      for (const c of p.doc.components) {
        const sel = p.selection.has(c.id)
        const symDef = findSymbol(c.kind)
        ctx.save()
        ctx.translate(sx(c.x), sy(c.y))
        ctx.rotate((c.rotation * Math.PI) / 180)
        ctx.scale(v.scale, v.scale)
        ctx.strokeStyle = sel ? pal.sel : pal.comp
        // pin stubs for 2-pin devices
        ctx.lineWidth = 1.6 / v.scale
        for (const pin of c.pins) {
          const half: Record<string, number> = { resistor: 4, capacitor: 0.9, inductor: 4, diode: 2, led: 2, switch: 2.5, crystal: 3.2, testpoint: 1.2 }
          if (half[c.kind] !== undefined && pin.y === 0) {
            ctx.beginPath()
            ctx.moveTo(pin.x, 0)
            ctx.lineTo(Math.sign(pin.x) * half[c.kind], 0)
            ctx.stroke()
          }
        }
        drawSymbolBody(ctx, c.kind, v.scale, symDef)
        // pin dots
        ctx.fillStyle = sel ? pal.sel : pal.pin
        for (const pin of c.pins) {
          ctx.beginPath()
          ctx.arc(pin.x, pin.y, 0.35, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
        // texts (unrotated)
        const b = bboxOf(c.kind)
        ctx.fillStyle = sel ? pal.sel : pal.text
        ctx.font = Math.max(11, 1.15 * v.scale) + 'px system-ui, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'bottom'
        ctx.fillText(c.ref, sx(c.x), sy(c.y - b.h / 2 - 0.6))
        ctx.fillStyle = pal.dim
        ctx.textBaseline = 'top'
        ctx.fillText(c.value, sx(c.x), sy(c.y + b.h / 2 + 0.6))
        if (sel) {
          ctx.strokeStyle = pal.sel
          ctx.lineWidth = 1.5
          ctx.strokeRect(sx(c.x - b.w / 2), sy(c.y - b.h / 2), b.w * v.scale, b.h * v.scale)
        }
      }

      // ghost for placing
      if (p.tool === 'place' && p.placement && hover.current) {
        const def = findSymbol(p.placement)
        if (def) {
          const hp = snap(hover.current)
          const ghostComp: SchComponent = { id: 'ghost', kind: def.kind, ref: def.refPrefix + '?', value: def.value, x: hp.x, y: hp.y, rotation: 0, pins: def.pins.map((pn, i) => ({ id: 'gp' + i, name: pn.name, x: pn.x, y: pn.y })) }
          ctx.save()
          ctx.globalAlpha = 0.55
          ctx.translate(sx(ghostComp.x), sy(ghostComp.y))
          ctx.scale(v.scale, v.scale)
          ctx.strokeStyle = pal.comp
          ctx.fillStyle = pal.comp
          ctx.lineWidth = 1.6 / v.scale
          for (const pin of ghostComp.pins) {
            const half: Record<string, number> = { resistor: 4, capacitor: 0.9, inductor: 4, diode: 2, led: 2, switch: 2.5, crystal: 3.2, testpoint: 1.2 }
            if (half[ghostComp.kind] !== undefined && pin.y === 0) {
              ctx.beginPath(); ctx.moveTo(pin.x, 0); ctx.lineTo(Math.sign(pin.x) * half[ghostComp.kind], 0); ctx.stroke()
            }
          }
          drawSymbolBody(ctx, ghostComp.kind, v.scale, def)
          ctx.restore()
          ctx.globalAlpha = 1
        }
      }

      // wire preview
      if (p.tool === 'wire' && anchors.current && anchors.current.length > 0 && hover.current) {
        const hw = snap(hover.current)
        const last = anchors.current[anchors.current.length - 1]
        ctx.strokeStyle = pal.wire
        ctx.globalAlpha = 0.75
        ctx.lineWidth = Math.max(1.5, 0.38 * v.scale)
        ctx.setLineDash([6, 4])
        ctx.beginPath()
        ctx.moveTo(sx(last.x), sy(last.y))
        if (last.x !== hw.x && last.y !== hw.y) ctx.lineTo(sx(hw.x), sy(last.y))
        ctx.lineTo(sx(hw.x), sy(hw.y))
        ctx.stroke()
        ctx.setLineDash([])
        ctx.globalAlpha = 1
      }
      // label ghost：放置前显示吸附后的实际位置
      if (p.tool === 'label' && hover.current && !p.readOnly) {
        const hp = snapLabel(hover.current)
        ctx.save()
        ctx.globalAlpha = 0.7
        ctx.fillStyle = pal.sel
        ctx.font = Math.max(11, 1.3 * v.scale) + 'px system-ui, sans-serif'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(p.labelText, sx(hp.x), sy(hp.y))
        ctx.beginPath()
        ctx.arc(sx(hp.x), sy(hp.y), 3.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
      drawRulers(ctx, v, W, H, p.theme)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)

    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const r = canvas.getBoundingClientRect()
      const px = e.clientX - r.left, py = e.clientY - r.top
      const v = view.current
      const ns = Math.min(80, Math.max(2, v.scale * Math.exp(-e.deltaY * 0.0016)))
      const wx = (px - v.offsetX) / v.scale, wy = (py - v.offsetY) / v.scale
      v.offsetX = px - wx * ns
      v.offsetY = py - wy * ns
      v.scale = ns
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        anchors.current = null
        wireDrag.current = null
        setMenu(null)
        propsRef.current.onToolChange('select')
      } else if (e.key === 'Enter') {
        commitWire(hover.current ? snap(hover.current) : undefined)
      } else if (e.key === 'Backspace' && propsRef.current.tool === 'wire' && anchors.current) {
        e.preventDefault()
        if (anchors.current.length > 1) anchors.current = anchors.current.slice(0, -1)
        else anchors.current = null
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      canvas.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  useEffect(() => { fit() }, [props.fitSignal])

  const commitWire = (final?: SchPoint): void => {
    const p = propsRef.current
    if (anchors.current) {
      let a = anchors.current
      if (final) {
        const last = a[a.length - 1]
        if (Math.abs(final.x - last.x) > 1e-6 || Math.abs(final.y - last.y) > 1e-6) a = [...a, final]
      }
      if (a.length >= 2) {
        const pts: SchPoint[] = [a[0]]
        for (let i = 1; i < a.length; i++) {
          const p0 = a[i - 1], b = a[i]
          if (p0.x !== b.x && p0.y !== b.y) pts.push({ x: b.x, y: p0.y })
          pts.push(b)
        }
        p.dispatch({ type: 'add-wire', wire: { id: uid('sw-'), points: pts } })
      }
    }
    anchors.current = null
  }

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = propsRef.current
    setMenu(null)
    if (e.button === 2) {
      // 正在画导线时，右键先完成当前导线
      if (p.tool === 'wire' && anchors.current) { commitWire(hover.current ? snap(hover.current) : undefined); return }
      if (!p.readOnly) {
        const w = toWorld(e.clientX, e.clientY)
        const r = (canvasRef.current as HTMLCanvasElement).getBoundingClientRect()
        const at = { x: Math.max(4, Math.min(e.clientX - r.left, r.width - 180)), y: Math.max(4, Math.min(e.clientY - r.top, r.height - 92)) }
        // 命中已有对象就弹删除菜单 —— 不管当前是选择 / 放置 / 导线工具（放置后 tool 仍停在 place，以前右键只退出放置，删不掉）
        // 标签文字区域小且常压在元件/导线上，优先命中标签
        const lb0 = labelAt(w)
        if (lb0) {
          p.setSelection(new Set([lb0.id]))
          if (p.tool === 'place') p.onToolChange('select')
          setMenu({ x: at.x, y: at.y, id: lb0.id, kind: 'label' })
          return
        }
        for (const c of p.doc.components) {
          const b = bboxOf(c.kind)
          const d = rot({ x: w.x - c.x, y: w.y - c.y }, -c.rotation)
          if (Math.abs(d.x) <= b.w / 2 && Math.abs(d.y) <= b.h / 2) {
            p.setSelection(new Set([c.id]))
            if (p.tool === 'place') p.onToolChange('select')
            setMenu({ x: at.x, y: at.y, id: c.id, kind: 'component' })
            return
          }
        }
        for (const ww of p.doc.wires) {
          for (let i = 0; i < ww.points.length - 1; i++) {
            if (segDist(w, ww.points[i], ww.points[i + 1]) <= 10 / view.current.scale) {
              p.setSelection(new Set([ww.id]))
              if (p.tool === 'place') p.onToolChange('select')
              setMenu({ x: at.x, y: at.y, id: ww.id, kind: 'wire' })
              return
            }
          }
        }
      }
      // 右键没命中任何对象：退出放置 / 结束导线
      if (p.tool === 'place') { p.onToolChange('select'); return }
      if (p.tool === 'wire') { commitWire(hover.current ? snap(hover.current) : undefined); return }
      return
    }
    if (e.button === 1) { panning.current = { sx: e.clientX, sy: e.clientY, ox: view.current.offsetX, oy: view.current.offsetY }; return }
    if (e.button !== 0) return
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    const w = toWorld(e.clientX, e.clientY)
    if (p.tool === 'place' && p.placement) {
      const def = findSymbol(p.placement)
      if (def) {
        const sp = snapPoint(w, p.grid)
        const ref = p.requestRef(def.refPrefix)
        p.dispatch({ type: 'add-component', comp: instantiateSchComp(def, sp.x, sp.y, 0, ref) })
      }
      return
    }
    if (p.tool === 'wire') {
      const sp = snap(w)
      if (!anchors.current) anchors.current = [sp]
      else {
        const last = anchors.current[anchors.current.length - 1]
        if (last.x !== sp.x || last.y !== sp.y) anchors.current = [...anchors.current, sp]
      }
      wireDrag.current = { sx: e.clientX, sy: e.clientY, moved: false }
      return
    }
    if (p.tool === 'label') {
      if (p.readOnly) return
      const sp = snapLabel(w)
      p.dispatch({ type: 'add-label', label: { id: uid('sl-'), text: p.labelText, x: sp.x, y: sp.y } })
      return
    }
    // select: 标签优先（文字区域小，可能压在元件引脚附近）
    const lb = labelAt(w)
    if (lb) {
      p.setSelection(new Set([lb.id]))
      labelDrag.current = { id: lb.id }
      return
    }
    // select: wire vertex handles (index 0 = root locked, like PCB)
    pointDrag.current = null
    for (const ww of p.doc.wires) {
      const ht = 10 / view.current.scale
      for (let i = ww.points.length - 1; i >= 1; i--) {
        if (Math.hypot(w.x - ww.points[i].x, w.y - ww.points[i].y) <= ht) {
          p.setSelection(new Set([ww.id]))
          pointDrag.current = { id: ww.id, index: i }
          return
        }
      }
    }
    for (const c of p.doc.components) {
      const b = bboxOf(c.kind)
      const d = rot({ x: w.x - c.x, y: w.y - c.y }, -c.rotation)
      if (Math.abs(d.x) <= b.w / 2 && Math.abs(d.y) <= b.h / 2) {
        p.setSelection(new Set([c.id]))
        drag.current = { id: c.id, dx: c.x - w.x, dy: c.y - w.y }
        return
      }
    }
    for (const ww of p.doc.wires) {
      for (let i = 0; i < ww.points.length - 1; i++) {
        if (segDist(w, ww.points[i], ww.points[i + 1]) <= 8 / view.current.scale) {
          p.setSelection(new Set([ww.id]))
          return
        }
      }
    }
    p.setSelection(new Set())
  }

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = propsRef.current
    const w = toWorld(e.clientX, e.clientY)
    hover.current = w
    if (wireDrag.current && !wireDrag.current.moved) {
      if (Math.abs(e.clientX - wireDrag.current.sx) > 4 || Math.abs(e.clientY - wireDrag.current.sy) > 4) wireDrag.current.moved = true
    }
    if (panning.current) {
      view.current.offsetX = panning.current.ox + (e.clientX - panning.current.sx)
      view.current.offsetY = panning.current.oy + (e.clientY - panning.current.sy)
      return
    }
    if (labelDrag.current) {
      const sp = snapLabel(w)
      p.dispatch({ type: 'move-label', id: labelDrag.current.id, x: sp.x, y: sp.y })
    }
    if (drag.current) {
      const sp = snapPoint(w, p.grid)
      p.dispatch({ type: 'move-component', id: drag.current.id, x: sp.x + drag.current.dx, y: sp.y + drag.current.dy })
    }
    if (pointDrag.current) {
      const sp = snap(w)
      const ww = p.doc.wires.find((x) => x.id === pointDrag.current!.id)
      if (ww && ww.points.length >= 3 && pointDrag.current.index === ww.points.length - 1) {
        const anchor = ww.points[ww.points.length - 3]
        const tail: SchPoint[] = []
        if (anchor.x !== sp.x && anchor.y !== sp.y) tail.push({ x: sp.x, y: anchor.y })
        tail.push(sp)
        const keep = ww.points.length - 2
        p.dispatch({ type: 'reshape-wire-tail', id: ww.id, keep, points: tail })
        pointDrag.current.index = keep + tail.length - 1
      } else {
        p.dispatch({ type: 'set-wire-point', id: pointDrag.current.id, index: pointDrag.current.index, point: sp })
      }
    }
  }

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = propsRef.current
    if (p.tool === 'wire' && wireDrag.current) {
      const moved = wireDrag.current.moved
      wireDrag.current = null
      if (moved && anchors.current) commitWire(snap(toWorld(e.clientX, e.clientY)))
    }
    drag.current = null
    pointDrag.current = null
    labelDrag.current = null
    panning.current = null
  }

  const onDbl = (): void => {
    if (propsRef.current.tool === 'wire') commitWire(hover.current ? snap(hover.current) : undefined)
  }

  return (
    <div className="canvas-layer">
      <canvas
        ref={canvasRef}
        className="editor-canvas"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onDoubleClick={onDbl}
        onContextMenu={(e) => e.preventDefault()}
      />
      {menu && !props.readOnly && (
        <div className='absolute z-40 min-w-[168px] rounded-lg border border-border bg-popover p-1 shadow-xl animate-fade-in' style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <div className='px-2.5 pb-1 pt-1.5 text-xs text-muted-foreground'>{menu.kind === 'component' ? '元件' : menu.kind === 'wire' ? '导线' : '网络标签'}</div>
          <Button
            variant='ghost'
            size='sm'
            className='w-full justify-between'
            onClick={() => {
              propsRef.current.dispatch({ type: 'delete-ids', ids: [menu.id] })
              propsRef.current.setSelection(new Set())
              setMenu(null)
            }}
          >
            <span className='flex items-center gap-1.5'><Trash2 />删除</span>
            <span className='text-xs text-muted-foreground'>Delete</span>
          </Button>
          <Button variant='ghost' size='sm' className='w-full justify-between' onClick={() => setMenu(null)}>
            <span className='flex items-center gap-1.5'><X />取消</span>
            <span className='text-xs text-muted-foreground'>Esc</span>
          </Button>
        </div>
      )}
    </div>
  )
}

function segDist(p: SchPoint, a: SchPoint, b: SchPoint): number {
  const l2 = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y)
  if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)))
}
