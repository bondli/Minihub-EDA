// 用途：PCB 3D 视图（编辑器 & 广场查看器的只读立体预览）：Canvas 2D 手写轨道相机 —— 无死角 360° 环绕（水平无限转、俯仰可从顶面连续转到板子背面）。
// 正面视角显示元件立体盒/位号/丝印/顶层走线/焊盘；背面视角显示底层走线/铜区/过孔/钻孔（元件只在正面，背面不画并明确标注）。
import { useEffect, useRef, useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import { fpPoint } from '@/lib/geo'
import { findAnyComponent } from '@/library/custom'
import { layersOf, layerColor, layerLabel } from '@/types/layers'

interface Board3DViewProps {
  doc: PcbDocument
  /** 不传则跟随 <html data-theme> */
  theme?: 'dark' | 'light'
}

const BOARD_T = 1.6 // 板厚 mm
const DEF = { yaw: -0.62, elev: 0.62, zoom: 1 } // elev：0=水平边缘，+ = 从上方看，- = 从下方看
const D = 900 // 相机距离（mm），带来轻微透视

type P3 = { x: number; y: number; z: number }
type Prim = { depth: number; draw: () => void }

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v))
}

export default function Board3DView({ doc, theme }: Board3DViewProps): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef({ ...DEF })
  const dragRef = useRef<{ x: number; y: number; yaw: number; elev: number } | null>(null)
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
    const topView = v.elev >= 0
    const cY = Math.cos(v.yaw), sY = Math.sin(v.yaw)
    const cE = Math.cos(v.elev), sE = Math.sin(v.elev)
    // 轨道相机：先绕 Z(yaw)，再按俯仰角 elev（从水平面起算，正=上方，负=下方）投影
    const raw = (p: P3): { x: number; y: number; depth: number } => {
      const x0 = p.x - cx, y0 = p.y - cy
      const X1 = x0 * cY - y0 * sY
      const Y1 = x0 * sY + y0 * cY
      const sx = X1
      const sy = Y1 * sE - p.z * cE
      const depth = Y1 * cE + p.z * sE // 越大越靠近相机
      const persp = D / (D - depth * 0.85)
      return { x: sx * persp, y: sy * persp, depth }
    }
    // 自适应缩放：把板子 8 个角投影后取包围盒
    let pmnX = Infinity, pmnY = Infinity, pmxX = -Infinity, pmxY = -Infinity
    for (const px of [minX, maxX]) for (const py of [minY, maxY]) for (const pz of [-BOARD_T, 3.4]) {
      const r = raw({ x: px, y: py, z: pz })
      pmnX = Math.min(pmnX, r.x); pmxX = Math.max(pmxX, r.x); pmnY = Math.min(pmnY, r.y); pmxY = Math.max(pmxY, r.y)
    }
    const bw = Math.max(pmxX - pmnX, 1), bh = Math.max(pmxY - pmnY, 1)
    const scale = Math.min((w - 90) / bw, (h - 110) / bh) * v.zoom
    const ox = w / 2 - ((pmnX + pmxX) / 2) * scale, oy = h / 2 - ((pmnY + pmxY) / 2) * scale + 4
    const S = (p: P3): { x: number; y: number; depth: number } => { const r = raw(p); return { x: ox + r.x * scale, y: oy + r.y * scale, depth: r.depth } }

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

    // ---- 板子本体：远面 → 侧壁 → 可视面 ----
    const visibleZ = topView ? BOARD_T : 0
    const hiddenZ = topView ? 0 : BOARD_T
    const OFF = topView ? 1 : -1 // 往相机方向偏移的方向（z）
    const sideBase = dark ? '#134a32' : '#1f6b46'
    for (const poly of doc.outline) {
      if (poly.length < 3) continue
      const hidden = poly.map((p) => S({ x: p.x, y: p.y, z: hiddenZ }))
      const visible = poly.map((p) => S({ x: p.x, y: p.y, z: visibleZ }))
      pathPoly(hidden)
      ctx.fillStyle = dark ? '#0c2c1d' : '#184a33'; ctx.globalAlpha = 0.9; ctx.fill(); ctx.globalAlpha = 1
      const walls: Prim[] = []
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length]
        const q = [S({ x: a.x, y: a.y, z: 0 }), S({ x: b.x, y: b.y, z: 0 }), S({ x: b.x, y: b.y, z: BOARD_T }), S({ x: a.x, y: a.y, z: BOARD_T })]
        const depth = (q[0].depth + q[1].depth + q[2].depth + q[3].depth) / 4
        const shade = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(i * 1.7 + 0.6 + v.yaw))
        walls.push({ depth, draw: () => { pathPoly(q); ctx.fillStyle = sideBase; ctx.globalAlpha = shade; ctx.fill(); ctx.globalAlpha = 1 } })
      }
      walls.sort((p, q) => p.depth - q.depth).forEach((p) => p.draw())
      pathPoly(visible)
      const ys = visible.map((p) => p.y)
      const tg = ctx.createLinearGradient(0, Math.min(...ys), 0, Math.max(...ys))
      if (topView) { tg.addColorStop(0, dark ? '#2a8558' : '#43a876'); tg.addColorStop(1, dark ? '#1a5c3c' : '#2a8455') }
      else { tg.addColorStop(0, dark ? '#1d5a52' : '#3d8c84'); tg.addColorStop(1, dark ? '#143f3a' : '#2a6b64') }
      ctx.fillStyle = tg; ctx.fill()
      ctx.strokeStyle = topView ? (dark ? '#3fa972' : '#2c7d55') : (dark ? '#3ea39a' : '#2f7a73'); ctx.lineWidth = 1.2; ctx.stroke()
    }

    const prims: Prim[] = []
    const zTraces = visibleZ + OFF * 0.05
    const zSilk = visibleZ + OFF * 0.07
    const zVias = visibleZ + OFF * 0.08

    // ---- 当前可视面的走线 / 铜区（正面=top 层，背面=bottom 层） ----
    const wantLayer = topView ? 'top' : 'bottom'
    const layerColorOf = (layer: string): string => layerColor(layer) || (layer === 'top' ? '#e07a5f' : '#4ea8a0')
    for (const layer of layersOf(doc)) {
      if (layer !== wantLayer) continue
      const color = layerColorOf(layer)
      for (const tr of doc.traces.filter((t) => t.layer === layer)) {
        const pts = tr.points.map((p) => S({ x: p.x, y: p.y, z: zTraces }))
        if (pts.length < 2) continue
        const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
        prims.push({ depth, draw: () => {
          ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.3, tr.width * scale * 0.9); ctx.lineCap = 'round'; ctx.lineJoin = 'round'
          pathPoly(pts, false); ctx.stroke()
        } })
      }
      for (const r of doc.copper[layer] ?? []) {
        if (r.shape === 'polygon' && r.points.length >= 3) {
          const pts = r.points.map((p) => S({ x: p.x, y: p.y, z: zTraces }))
          const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
          prims.push({ depth, draw: () => { pathPoly(pts); ctx.fillStyle = color; ctx.globalAlpha = 0.72; ctx.fill(); ctx.globalAlpha = 1 } })
        } else if (r.shape === 'trace' && r.points.length >= 2) {
          const pts = r.points.map((p) => S({ x: p.x, y: p.y, z: zTraces }))
          const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
          prims.push({ depth, draw: () => { ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.3, (r.width ?? r.w ?? 0.2) * scale * 0.9); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; pathPoly(pts, false); ctx.stroke() } })
        } else if (r.points[0]) {
          const c = S({ x: r.points[0].x, y: r.points[0].y, z: zTraces })
          const rw = (r.w ?? 0.4), rh = (r.h ?? r.w ?? 0.4)
          prims.push({ depth: c.depth, draw: () => {
            ctx.fillStyle = color; ctx.globalAlpha = 0.85
            if (r.shape === 'circle') { pathPoly(circlePts(c, (rw / 2) * scale)); ctx.fill() }
            else { const rx = (rw / 2) * scale, ry = (rh / 2) * scale * Math.max(0.35, Math.abs(cE)); ctx.beginPath(); ctx.ellipse(c.x, c.y, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2); ctx.fill() }
            ctx.globalAlpha = 1
          } })
        }
      }
    }

    // ---- 过孔 / 钻孔（正反两面都可见） ----
    for (const via of doc.vias) {
      const c = S({ x: via.x, y: via.y, z: zVias })
      prims.push({ depth: c.depth, draw: () => {
        pathPoly(circlePts(c, Math.max((via.diameter / 2) * scale, 1.4)))
        ctx.fillStyle = '#d8b26a'; ctx.fill()
        pathPoly(circlePts(c, Math.max((via.drill / 2) * scale, 0.7)))
        ctx.fillStyle = '#0b1622'; ctx.fill()
      } })
    }
    for (const d of doc.drills ?? []) {
      const c = S({ x: d.x, y: d.y, z: zVias })
      prims.push({ depth: c.depth, draw: () => {
        pathPoly(circlePts(c, Math.max((d.diameter / 2) * scale, 0.8)))
        ctx.fillStyle = '#0b1622'; ctx.fill()
        ctx.strokeStyle = '#8a93a0'; ctx.lineWidth = 0.8; ctx.stroke()
      } })
    }

    // ---- 元件（只装在正面 / 顶层）：只在正面视角绘制；背面视角不画（避免分不清正反面） ----
    if (topView) {
      for (const fp of doc.footprints) {
        for (const pad of fp.pads) {
          const hw = pad.w / 2, hh = pad.h / 2
          let pts: { x: number; y: number; depth: number }[]
          if (pad.shape === 'circle') {
            pts = circlePts({ x: pad.x, y: pad.y }, Math.min(pad.w, pad.h) / 2).map((q) => S({ ...fpPoint(fp, q), z: visibleZ + 0.02 }))
          } else if (pad.shape === 'oval') {
            pts = circlePts({ x: pad.x, y: pad.y }, Math.min(pad.w, pad.h) / 2, 14).map((q) => {
              const r = Math.max(Math.min(pad.w, pad.h) / 2, 1e-6)
              const dx = (q.x - pad.x) / r, dy = (q.y - pad.y) / r
              return S({ ...fpPoint(fp, { x: pad.x + dx * hw, y: pad.y + dy * hh }), z: visibleZ + 0.02 })
            })
          } else {
            const corners = [{ x: pad.x - hw, y: pad.y - hh }, { x: pad.x + hw, y: pad.y - hh }, { x: pad.x + hw, y: pad.y + hh }, { x: pad.x - hw, y: pad.y + hh }]
            pts = corners.map((q) => S({ ...fpPoint(fp, q), z: visibleZ + 0.02 }))
          }
          const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
          prims.push({ depth: depth + 0.001, draw: () => {
            pathPoly(pts); ctx.fillStyle = '#e3b558'; ctx.fill()
            ctx.strokeStyle = 'rgba(120,80,20,0.55)'; ctx.lineWidth = 0.6; ctx.stroke()
            if (pad.drill && pad.drill > 0) { const cc = S({ ...fpPoint(fp, { x: pad.x, y: pad.y }), z: visibleZ + 0.03 }); pathPoly(circlePts(cc, Math.max((pad.drill / 2) * scale, 0.7))); ctx.fillStyle = '#0b1622'; ctx.fill() }
          } })
        }
        for (const silk of fp.silkscreen ?? []) {
          if (!silk.points || silk.points.length < 2) continue
          const pts = silk.points.map((q) => S({ ...fpPoint(fp, q), z: zSilk }))
          const depth = pts.reduce((s, p) => s + p.depth, 0) / pts.length
          prims.push({ depth, draw: () => { ctx.strokeStyle = dark ? '#e6edf5' : '#f4f7fa'; ctx.lineWidth = Math.max(1, 0.14 * scale); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; pathPoly(pts, false); ctx.stroke() } })
        }
        // 立体盒：外接框（焊盘 + 丝印）向上拉伸
        let bx1 = Infinity, by1 = Infinity, bx2 = -Infinity, by2 = -Infinity
        for (const pad of fp.pads) { bx1 = Math.min(bx1, pad.x - pad.w / 2); bx2 = Math.max(bx2, pad.x + pad.w / 2); by1 = Math.min(by1, pad.y - pad.h / 2); by2 = Math.max(by2, pad.y + pad.h / 2) }
        for (const silk of fp.silkscreen ?? []) for (const q of silk.points) { bx1 = Math.min(bx1, q.x); bx2 = Math.max(bx2, q.x); by1 = Math.min(by1, q.y); by2 = Math.max(by2, q.y) }
        if (!isFinite(bx1)) continue
        const lib = fp.libraryId ? findAnyComponent(fp.libraryId) : undefined
        const bodyH = lib ? (fp.pads.length > 8 ? 2.6 : fp.pads.length > 3 ? 1.8 : 1.1) : 1.3
        const wc = [{ x: bx1, y: by1 }, { x: bx2, y: by1 }, { x: bx2, y: by2 }, { x: bx1, y: by2 }].map((q) => fpPoint(fp, q))
        const topPts = wc.map((q) => S({ x: q.x, y: q.y, z: BOARD_T + bodyH }))
        const botPts = wc.map((q) => S({ x: q.x, y: q.y, z: BOARD_T }))
        const bodyDepth = [...topPts, ...botPts].reduce((s, p) => s + p.depth, 0) / 8
        prims.push({ depth: bodyDepth + 0.002, draw: () => {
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
    }

    prims.sort((a, b) => a.depth - b.depth)
    for (const p of prims) p.draw()

    // 板面角标：TOP / BOTTOM（贴在可视面上）
    ctx.save()
    ctx.globalAlpha = 0.55
    const mark = S({ x: minX + (maxX - minX) * 0.06, y: minY + (maxY - minY) * 0.1, z: visibleZ + OFF * 0.02 })
    ctx.fillStyle = topView ? '#ffffff' : '#d8eef0'
    ctx.font = '700 12px system-ui, sans-serif'
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    ctx.fillText(topView ? 'TOP · 元件面' : 'BOTTOM · 焊接面', mark.x, mark.y)
    ctx.restore()

    // 方向坐标轴（右下角）
    const ax = (x: number, y: number, z: number): { x: number; y: number } => ({ x: x * cY - y * sY, y: (x * sY + y * cY) * sE - z * cE })
    const abX = w - 64, abY = h - 72
    const axes: [number, number, number, string, string][] = [[1, 0, 0, '#f87171', 'X'], [0, 1, 0, '#4ade80', 'Y'], [0, 0, 1, '#60a5fa', 'Z']]
    ctx.lineWidth = 1.8; ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    for (const [x, y, z, col, name] of axes) {
      const d = ax(x, y, z)
      const ex = abX + d.x * 24, ey = abY + d.y * 24
      ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(abX, abY); ctx.lineTo(ex, ey); ctx.stroke()
      ctx.fillStyle = col; ctx.fillText(name, abX + d.x * 34, abY + d.y * 34)
    }

    // 底部提示 + 当前面
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    ctx.font = '12px system-ui, sans-serif'
    ctx.fillStyle = dark ? 'rgba(230,238,246,0.75)' : 'rgba(30,40,55,0.7)'
    ctx.fillText('拖动旋转（上下可越过边缘转到背面，水平 360°）· 滚轮缩放 · 双击复位', 14, h - 16)
    // 图例：本面可见的铜层
    ctx.fillStyle = layerColorOf(wantLayer)
    ctx.fillRect(w - 126, h - 34, 10, 10)
    ctx.fillStyle = dark ? 'rgba(230,238,246,0.85)' : 'rgba(30,40,55,0.85)'
    ctx.fillText('本面铜层：' + layerLabel(wantLayer), w - 112, h - 29)
  }

  useEffect(() => { draw() })

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const v = viewRef.current
    dragRef.current = { x: e.clientX, y: e.clientY, yaw: v.yaw, elev: v.elev }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.style.cursor = 'grabbing'
  }
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const d = dragRef.current
    if (!d) return
    const v = viewRef.current
    v.yaw = d.yaw + (e.clientX - d.x) * 0.012
    v.elev = clamp(d.elev - (e.clientY - d.y) * 0.008, -1.53, 1.53)
    redraw()
  }
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    dragRef.current = null
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
    e.currentTarget.style.cursor = 'grab'
  }
  const isTop = viewRef.current.elev >= 0

  return (
    <div ref={wrapRef} className='relative h-full w-full overflow-hidden'>
      <canvas
        ref={canvasRef}
        className='block h-full w-full cursor-grab touch-none'
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={() => { viewRef.current = { ...DEF }; redraw() }}
      />
      <div className='pointer-events-none absolute left-3 top-3 flex flex-col gap-1'>
        <div className={'w-fit rounded-md px-2.5 py-1 text-[11.5px] font-medium shadow-sm backdrop-blur ' + (isTop ? 'bg-[#1d6a46]/90 text-white' : 'bg-[#1d5a52]/90 text-white')}>
          {isTop ? '正面视角 · 顶层（元件在这一面）' : '背面视角 · 底层（元件在正面，这一面没有元件）'}
        </div>
      </div>
      <div className='absolute right-3 top-3 z-10 flex items-center gap-1.5'>
        <button
          type='button'
          className='cursor-pointer rounded-md border border-border bg-[color:var(--bg-elev)] px-2.5 py-1 text-[11.5px] text-foreground shadow-sm transition hover:border-primary hover:text-primary'
          title='复位视角（双击画布也可以）'
          onClick={() => { viewRef.current = { ...DEF }; redraw() }}
        >
          复位视角
        </button>
      </div>
    </div>
  )
}
