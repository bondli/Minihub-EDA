// 用途：PCB 3D 视图（编辑器内切换的只读立体预览）：不依赖第三方库，Canvas 2D 手写轴测投影 —— 板子厚度、走线、焊盘、丝印、过孔、元件立体盒与位号；
// 鼠标拖动旋转、滚轮缩放、双击复位。
import { useEffect, useRef, useState } from 'react'
import type { PcbDocument, Point } from '@/types/pcb'
import { fpPoint } from '@/lib/geo'
import { findComponent } from '@/library/catalog'
import { layersOf, layerColor, layerLabel } from '@/types/layers'

interface Board3DViewProps {
  doc: PcbDocument
  /** 不传则跟随 <html data-theme>（广场查看器里用） */
  theme?: 'dark' | 'light'
}

const BOARD_T = 1.6 // 板厚 mm
const DEF = { yaw: -0.62, pitch: 0.96, zoom: 1, side: 'top' as 'top' | 'bottom' } // pitch≈55°
const D = 900 // 相机距离（mm），用于轻微透视

type P3 = { x: number; y: number; z: number }
type Prim = { depth: number; draw: () => void }

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v))
}

export default function Board3DView({ doc, theme }: Board3DViewProps): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef({ ...DEF })
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null)
  const [side, setSide] = useState<'top' | 'bottom'>('top')
  const [, setTick] = useState(0)
  const redraw = (): void => setTick((t) => (t + 1) % 1_000_000)

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const v = viewRef.current
      v.zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.0012), 0.35, 6)
      redraw()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    const ro = new ResizeObserver(() => redraw())
    ro.observe(wrap)
    return () => {
      canvas.removeEventListener('wheel', onWheel)
      ro.disconnect()
    }
  }, [])

  const draw = (): void => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(1, wrap.clientWidth)
    const h = Math.max(1, wrap.clientHeight)
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = w + 'px'
      canvas.style.height = h + 'px'
    }
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const dark = (theme ?? (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light')) === 'dark'
    const grad = ctx.createLinearGradient(0, 0, 0, h)
    if (dark) { grad.addColorStop(0, '#101a28'); grad.addColorStop(1, '#070c14') } else { grad.addColorStop(0, '#eef2f7'); grad.addColorStop(1, '#d8e0ea') }
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    // ---- 板子范围 ----
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    const add = (x: number, y: number): void => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y }
    for (const poly of doc.outline) for (const p of poly) add(p.x, p.y)
    if (!isFinite(minX)) {
      for (const f of doc.footprints) { add(f.x, f.y); for (const p of f.pads) { const q = fpPoint(f, p); add(q.x, q.y) } }
      for (const t of doc.traces) for (const p of t.points) add(p.x, p.y)
    }
    if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 40; maxY = 30 }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2
    const v = viewRef.current
    const cosY = Math.cos(v.yaw), sinY = Math.sin(v.yaw), cosP = Math.cos(v.pitch), sinP = Math.sin(v.pitch)
    const raw = (p: P3): { x: number; y: number; depth: number } => {
      const x0 = p.x - cx, y0 = p.y - cy
      const X1 = x0 * cosY - y0 * sinY
      const Y1 = x0 * sinY + y0 * cosY
      const sy = Y1 * cosP - p.z * sinP
      const depth = Y1 * sinP + p.z * cosP
      const persp = D / (D - depth * 0.85)
      return { x: X1 * persp, y: sy * persp, depth }
    }
    // 自适应缩放：把板子的 8 个角投影后取包围盒
    let pmnX = Infinity, pmnY = Infinity, pmxX = -Infinity, pmxY = -Infinity
    for (const px of [minX, maxX]) for (const py of [minY, maxY]) for (const pz of [-BOARD_T, 3.2]) {
      const r = raw({ x: px, y: py, z: pz })
      pmnX = Math.min(pmnX, r.x); pmxX = Math.max(pmxX, r.x); pmnY = Math.min(pmnY, r.y); pmxY = Math.max(pmxY, r.y)
    }
    const bw = Math.max(pmxX - pmnX, 1), bh = Math.max(pmxY - pmnY, 1)
    const scale = Math.min((w - 90) / bw, (h - 100) / bh) * v.zoom
    const ox = w / 2 - ((pmnX + pmxX) / 2) * scale, oy = h / 2 - ((pmnY + pmxY) / 2) * scale + 6
    const flip = v.side === 'bottom'
    const T = (p: P3): P3 => (flip ? { x: p.x, y: 2 * cy - p.y, z: -p.z } : p)
    const S = (p: P3): { x: number; y: number; depth: number } => { const r = raw(T(p)); return { x: ox + r.x * scale, y: oy + r.y * scale, depth: r.depth } }

    const pathPoly = (pts: { x: number; y: number }[], close = true): void => {
      if (pts.length === 0) return
      ctx.beginPath()
      ctx.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
      if (close) ctx.closePath()
    }
    const circlePts = (c: { x: number; y: number }, r: number, n = 16): { x: number; y: number }[] => {
      const out: { x: number; y: number }[] = []
      for (let i = 0; i < n; i++) { const a = (Math.PI * 2 * i) / n; out.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r }) }
      return out
    }

    // ---- 板子本体（底面 + 侧壁 + 顶面） ----
    const topColor = dark ? '#1d6a46' : '#2e8f5e'
    const sideBase = dark ? '#134a32' : '#1f6b46'
    const surfZ = flip ? 0 : BOARD_T
    const backZ = flip ? BOARD_T : 0
    for (const poly of doc.outline) {
      if (poly.length < 3) continue
      const bot = poly.map((p) => S({ x: p.x, y: p.y, z: backZ }))
      const top = poly.map((p) => S({ x: p.x, y: p.y, z: surfZ }))
      pathPoly(bot)
      ctx.fillStyle = dark ? '#0c2c1d' : '#184a33'; ctx.globalAlpha = 0.9; ctx.fill(); ctx.globalAlpha = 1
      const walls: Prim[] = []
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length]
        const q = [S({ x: a.x, y: a.y, z: backZ }), S({ x: b.x, y: b.y, z: backZ }), S({ x: b.x, y: b.y, z: surfZ }), S({ x: a.x, y: a.y, z: surfZ })]
        const depth = (q[0].depth + q[1].depth + q[2].depth + q[3].depth) / 4
        const shade = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(i * 1.7 + 0.6))
        walls.push({ depth, draw: () => { pathPoly(q); ctx.fillStyle = sideBase; ctx.globalAlpha = shade; ctx.fill(); ctx.globalAlpha = 1 } })
      }
      walls.sort((p, q) => p.depth - q.depth).forEach((p) => p.draw())
      pathPoly(top)
      const tg = ctx.createLinearGradient(0, Math.min(...top.map((p) => p.y)), 0, Math.max(...top.map((p) => p.y)))
      tg.addColorStop(0, dark ? '#2a8558' : '#43a876'); tg.addColorStop(1, dark ? '#1a5c3c' : '#2a8455')
      ctx.fillStyle = tg; ctx.fill()
      ctx.strokeStyle = dark ? '#3fa972' : '#2c7d55'; ctx.lineWidth = 1.2; ctx.stroke()
    }

    const prims: Prim[] = []
    // 元件/焊盘所在的可视表面：正面 = 顶面(z=BOARD_T)，背面 = 底面(z=0)；Z_TOP 沿“朝相机”方向偏移一点
    const Z_TOP = flip ? surfZ - 0.05 : surfZ + 0.05

    // ---- 铜层走线与铜区（全部层都画在顶面上方，按层色区分） ----
    for (const layer of layersOf(doc)) {
      const color = layerColor(layer) || '#e07a5f'
      for (const tr of doc.traces.filter((t) => t.layer === layer)) {
        const pts = tr.points.map((p) => S({ x: p.x, y: p.y, z: Z_TOP }))
        if (pts.length < 2) continue
        const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
        prims.push({ depth, draw: () => {
          ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.3, tr.width * scale * 0.9); ctx.lineCap = 'round'; ctx.lineJoin = 'round'
          pathPoly(pts, false); ctx.stroke()
        } })
      }
      for (const r of doc.copper[layer] ?? []) {
        if (r.shape === 'polygon' && r.points.length >= 3) {
          const pts = r.points.map((p) => S({ x: p.x, y: p.y, z: Z_TOP }))
          const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
          prims.push({ depth, draw: () => { pathPoly(pts); ctx.fillStyle = color; ctx.globalAlpha = 0.72; ctx.fill(); ctx.globalAlpha = 1 } })
        } else if (r.shape === 'trace' && r.points.length >= 2) {
          const pts = r.points.map((p) => S({ x: p.x, y: p.y, z: Z_TOP }))
          const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
          prims.push({ depth, draw: () => { ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.3, (r.width ?? r.w ?? 0.2) * scale * 0.9); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; pathPoly(pts, false); ctx.stroke() } })
        } else if (r.points[0]) {
          const c = S({ x: r.points[0].x, y: r.points[0].y, z: Z_TOP })
          const rw = (r.w ?? 0.4), rh = (r.h ?? r.w ?? 0.4)
          prims.push({ depth: c.depth, draw: () => {
            ctx.fillStyle = color; ctx.globalAlpha = 0.85
            if (r.shape === 'circle') { pathPoly(circlePts(c, (rw / 2) * scale)); ctx.fill() }
            else { const rx = (rw / 2) * scale, ry = (rh / 2) * scale * Math.max(0.35, cosP); ctx.beginPath(); ctx.ellipse(c.x, c.y, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2); ctx.fill() }
            ctx.globalAlpha = 1
          } })
        }
      }
    }

    // ---- 过孔 / 钻孔 ----
    for (const via of doc.vias) {
      const c = S({ x: via.x, y: via.y, z: Z_TOP })
      prims.push({ depth: c.depth, draw: () => {
        pathPoly(circlePts(c, Math.max((via.diameter / 2) * scale, 1.4)))
        ctx.fillStyle = '#d8b26a'; ctx.fill()
        pathPoly(circlePts(c, Math.max((via.drill / 2) * scale, 0.7)))
        ctx.fillStyle = '#0b1622'; ctx.fill()
      } })
    }
    for (const d of doc.drills ?? []) {
      const c = S({ x: d.x, y: d.y, z: Z_TOP })
      prims.push({ depth: c.depth, draw: () => {
        pathPoly(circlePts(c, Math.max((d.diameter / 2) * scale, 0.8)))
        ctx.fillStyle = '#0b1622'; ctx.fill()
        ctx.strokeStyle = '#8a93a0'; ctx.lineWidth = 0.8; ctx.stroke()
      } })
    }

    // ---- 元件：焊盘 + 丝印 + 立体盒 + 位号 ----
    for (const fp of doc.footprints) {
      // 焊盘
      for (const pad of fp.pads) {
        const c = fpPoint(fp, { x: pad.x, y: pad.y })
        if (fp.rotation) { /* 已由 fpPoint 旋转 */ }
        const hw = pad.w / 2, hh = pad.h / 2
        let pts: { x: number; y: number; depth: number }[]
        if (pad.shape === 'circle') {
          pts = circlePts({ x: pad.x, y: pad.y }, Math.min(pad.w, pad.h) / 2).map((q) => S({ ...fpPoint(fp, q), z: Z_TOP + 0.02 }))
        } else if (pad.shape === 'oval') {
          pts = circlePts({ x: pad.x, y: pad.y }, Math.min(pad.w, pad.h) / 2, 14).map((q) => { const dx = (q.x - pad.x) / Math.max(Math.min(pad.w, pad.h) / 2, 1e-6); const dy = (q.y - pad.y) / Math.max(Math.min(pad.w, pad.h) / 2, 1e-6); return S({ ...fpPoint(fp, { x: pad.x + dx * hw, y: pad.y + dy * hh }), z: Z_TOP + 0.02 }) })
        } else {
          const corners = [{ x: pad.x - hw, y: pad.y - hh }, { x: pad.x + hw, y: pad.y - hh }, { x: pad.x + hw, y: pad.y + hh }, { x: pad.x - hw, y: pad.y + hh }]
          pts = corners.map((q) => S({ ...fpPoint(fp, q), z: Z_TOP + 0.02 }))
        }
        const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
        prims.push({ depth: depth + 0.001, draw: () => {
          pathPoly(pts); ctx.fillStyle = '#e3b558'; ctx.fill()
          ctx.strokeStyle = 'rgba(120,80,20,0.55)'; ctx.lineWidth = 0.6; ctx.stroke()
          if (pad.drill && pad.drill > 0) { const cc = S({ ...fpPoint(fp, { x: pad.x, y: pad.y }), z: Z_TOP + 0.03 }); pathPoly(circlePts(cc, Math.max((pad.drill / 2) * scale, 0.7))); ctx.fillStyle = '#0b1622'; ctx.fill() }
        } })
      }
      // 丝印（白线，仅正面显示）
      if (!flip) for (const silk of fp.silkscreen ?? []) {
        if (!silk.points || silk.points.length < 2) continue
        const pts = silk.points.map((q) => S({ ...fpPoint(fp, q), z: Z_TOP + 0.03 }))
        const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
        prims.push({ depth, draw: () => { ctx.strokeStyle = dark ? '#e6edf5' : '#f4f7fa'; ctx.lineWidth = Math.max(1, 0.14 * scale); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; pathPoly(pts, false); ctx.stroke() } })
      }
      // 立体盒 + 位号（仅正面显示；背面只画焊盘/过孔）
      if (flip) continue
      let bx1 = Infinity, by1 = Infinity, bx2 = -Infinity, by2 = -Infinity
      for (const pad of fp.pads) { bx1 = Math.min(bx1, pad.x - pad.w / 2); bx2 = Math.max(bx2, pad.x + pad.w / 2); by1 = Math.min(by1, pad.y - pad.h / 2); by2 = Math.max(by2, pad.y + pad.h / 2) }
      for (const silk of fp.silkscreen ?? []) for (const q of silk.points) { bx1 = Math.min(bx1, q.x); bx2 = Math.max(bx2, q.x); by1 = Math.min(by1, q.y); by2 = Math.max(by2, q.y) }
      if (!isFinite(bx1)) continue
      const lib = fp.libraryId ? findComponent(fp.libraryId) : undefined
      const bodyH = lib ? (fp.pads.length > 8 ? 2.6 : fp.pads.length > 3 ? 1.8 : 1.1) : 1.3
      const cornersLocal = [{ x: bx1, y: by1 }, { x: bx2, y: by1 }, { x: bx2, y: by2 }, { x: bx1, y: by2 }]
      const wc = cornersLocal.map((q) => fpPoint(fp, q))
      const topPts = wc.map((q) => S({ x: q.x, y: q.y, z: BOARD_T + bodyH }))
      const botPts = wc.map((q) => S({ x: q.x, y: q.y, z: BOARD_T }))
      const bodyDepth = [...topPts, ...botPts].reduce((s, p) => s + p.depth, 0) / 8
      prims.push({ depth: bodyDepth, draw: () => {
        const faces: Prim[] = []
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4
          const q = [botPts[i], botPts[j], topPts[j], topPts[i]]
          faces.push({ depth: (q[0].depth + q[1].depth + q[2].depth + q[3].depth) / 4, draw: () => {
            pathPoly(q); ctx.fillStyle = dark ? '#2c3440' : '#5b6675'; ctx.fill()
            ctx.strokeStyle = dark ? '#1a212b' : '#48525f'; ctx.lineWidth = 0.8; ctx.stroke()
          } })
        }
        faces.sort((p, q) => p.depth - q.depth).forEach((f) => f.draw())
        pathPoly(topPts); ctx.fillStyle = dark ? '#3c4655' : '#7a8697'; ctx.fill()
        ctx.strokeStyle = dark ? '#8895a8' : '#3c4655'; ctx.lineWidth = 0.8; ctx.stroke()
        const lab = S({ x: fp.x, y: fp.y, z: BOARD_T + bodyH + 0.05 })
        ctx.fillStyle = dark ? '#e8eef6' : '#1b2430'
        ctx.font = '600 ' + Math.max(9, Math.min(14, scale * 0.9)) + 'px system-ui, sans-serif'
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillText(fp.ref, lab.x, lab.y)
      } })
    }

    prims.sort((a, b) => a.depth - b.depth)
    for (const p of prims) p.draw()

    // 图例 / 提示
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    ctx.font = '12px system-ui, sans-serif'
    ctx.fillStyle = dark ? 'rgba(230,238,246,0.75)' : 'rgba(30,40,55,0.7)'
    ctx.fillText('拖动旋转 · 滚轮缩放 · 双击复位 · ' + (flip ? '背面视角' : '正面视角（顶层）') + '；走线按层色', 14, h - 16)
    let ly = 18
    for (const l of layersOf(doc)) {
      const c = layerColor(l) || '#e07a5f'
      ctx.fillStyle = c; ctx.fillRect(w - 96, ly - 4, 10, 10)
      ctx.fillStyle = dark ? 'rgba(230,238,246,0.8)' : 'rgba(30,40,55,0.8)'
      ctx.fillText(layerLabel(l), w - 82, ly + 1)
      ly += 17
    }
  }

  useEffect(() => { draw() })

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const v = viewRef.current
    dragRef.current = { x: e.clientX, y: e.clientY, yaw: v.yaw, pitch: v.pitch }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.style.cursor = 'grabbing'
  }
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const d = dragRef.current
    if (!d) return
    const v = viewRef.current
    v.yaw = d.yaw + (e.clientX - d.x) * 0.01
    v.pitch = clamp(d.pitch - (e.clientY - d.y) * 0.008, 0.18, 1.48)
    redraw()
  }
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    dragRef.current = null
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
    e.currentTarget.style.cursor = 'grab'
  }

  return (
    <div ref={wrapRef} className='relative h-full w-full overflow-hidden'>
      <canvas
        ref={canvasRef}
        className='block h-full w-full cursor-grab touch-none'
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={() => { viewRef.current = { ...DEF }; setSide('top'); redraw() }}
      />
      <div className='absolute right-3 top-3 z-10 flex items-center gap-1.5'>
        <button
          type='button'
          className='cursor-pointer rounded-md border border-border bg-[color:var(--bg-elev)] px-2.5 py-1 text-[11.5px] text-foreground shadow-sm transition hover:border-primary hover:text-primary'
          title='翻转板子，查看另一面'
          onClick={() => {
            const v = viewRef.current
            const next = v.side === 'top' ? 'bottom' : 'top'
            v.side = next
            setSide(next)
            redraw()
          }}
        >
          {side === 'top' ? '翻到背面（看底层）' : '翻回正面（看顶层）'}
        </button>
        <button
          type='button'
          className='cursor-pointer rounded-md border border-border bg-[color:var(--bg-elev)] px-2.5 py-1 text-[11.5px] text-foreground shadow-sm transition hover:border-primary hover:text-primary'
          title='复位视角（双击画布也可以）'
          onClick={() => { viewRef.current = { ...DEF }; setSide('top'); redraw() }}
        >
          复位
        </button>
      </div>
    </div>
  )
}
