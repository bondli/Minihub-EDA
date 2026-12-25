// 用途：只读 PCB 画布查看器（广场预览 / 全屏查看）——复用编辑器的 canvasRenderer（同配色 / 网格 / 走线 / 焊盘 / 丝印 / 标尺），
// 支持以鼠标为中心滚轮缩放、按住拖动平移、双击/适配复位；悬停命中元件/走线/过孔显示与编辑器相同的「名称 + 简介」。
import { useEffect, useRef, useState } from 'react'
import type { PcbDocument, Point } from '@/types/pcb'
import { renderPcb, documentBounds, type ViewState, type LayerVis } from './canvasRenderer'
import { hitTest } from './tools'
import { hoverInfoFor } from './hoverInfo'
import { layersOf } from '@/types/layers'

const MIN_SCALE = 0.5
const MAX_SCALE = 400

export interface BoardCanvasViewProps {
  doc: PcbDocument
  /** 'all'（默认）或某个铜层 id（top / bottom / inner1…） */
  layer?: string
  showOutline?: boolean
  showDrill?: boolean
  /** 变化时重新适配视图（工具栏「适配」按钮用） */
  fitSignal?: number
  /** false 时只做显示与悬停提示（预览卡片用，不拦截页面滚动/点击）；默认 true */
  interactive?: boolean
}

export default function BoardCanvasView({ doc, layer = 'all', showOutline = true, showDrill = true, fitSignal = 0, interactive = true }: BoardCanvasViewProps): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef({ doc, layer, showOutline, showDrill, interactive })
  propsRef.current = { doc, layer, showOutline, showDrill, interactive }
  const viewRef = useRef<ViewState>({ scale: 8, offsetX: 40, offsetY: 30 })
  const hoverRef = useRef<Point | null>(null)
  const autoFitRef = useRef(true)
  const panRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)
  const fitRef = useRef<() => void>(() => {})
  const [tip, setTip] = useState<{ x: number; y: number; title: string; desc: string } | null>(null)
  const tipKeyRef = useRef('')
  const clearTip = (): void => {
    if (!tipKeyRef.current) return
    tipKeyRef.current = ''
    setTip(null)
  }

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement
    const wrap = wrapRef.current as HTMLDivElement
    const fit = (): void => {
      const p = propsRef.current
      const W = Math.max(1, wrap.clientWidth)
      const H = Math.max(1, wrap.clientHeight)
      const b = documentBounds(p.doc)
      autoFitRef.current = true
      if (!b) { viewRef.current = { scale: 8, offsetX: W / 2, offsetY: H / 2 }; return }
      const bw = Math.max(b.maxX - b.minX, 1)
      const bh = Math.max(b.maxY - b.minY, 1)
      const sc = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(W / (bw * 1.18), H / (bh * 1.18))))
      viewRef.current = { scale: sc, offsetX: W / 2 - ((b.minX + b.maxX) / 2) * sc, offsetY: H / 2 - ((b.minY + b.maxY) / 2) * sc }
    }
    fitRef.current = fit
    const resize = (): void => {
      const dpr = window.devicePixelRatio || 1
      const w = Math.max(1, wrap.clientWidth)
      const h = Math.max(1, wrap.clientHeight)
      const pw = Math.max(1, Math.round(w * dpr))
      const ph = Math.max(1, Math.round(h * dpr))
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; canvas.style.width = w + 'px'; canvas.style.height = h + 'px' }
      canvas.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (autoFitRef.current) fit()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)
    let raf = 0
    const loop = (): void => {
      const p = propsRef.current
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
      const dpr = window.devicePixelRatio || 1
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const theme: 'dark' | 'light' = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
      const stack = layersOf(p.doc)
      const vis: LayerVis = { copper: {}, silkscreen: true, outline: p.showOutline, drill: p.showDrill }
      for (const l of stack) vis.copper[l] = p.layer === 'all' || p.layer === l
      renderPcb(ctx, p.doc, viewRef.current, vis, { theme, selection: new Set(), hover: hoverRef.current, ghost: null, rubber: null, draftOutline: null, routeStart: null })
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    // 以鼠标位置为中心滚轮缩放（与编辑器画布一致）
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const sx = e.clientX - rect.left
      const sy = e.clientY - rect.top
      const v = viewRef.current
      const factor = Math.exp(-e.deltaY * 0.0016)
      const ns = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor))
      const wx = (sx - v.offsetX) / v.scale
      const wy = (sy - v.offsetY) / v.scale
      v.offsetX = sx - wx * ns
      v.offsetY = sy - wy * ns
      v.scale = ns
      autoFitRef.current = false
      hoverRef.current = { x: wx, y: wy }
      if (tipKeyRef.current) { tipKeyRef.current = ''; setTip(null) }
    }
    const wheelOn = propsRef.current.interactive
    if (wheelOn) canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => { cancelAnimationFrame(raf); ro.disconnect(); if (wheelOn) canvas.removeEventListener('wheel', onWheel) }
  }, [])

  // 切换查看的项目 / 点「适配」后重新适配视图
  useEffect(() => { fitRef.current() }, [doc, fitSignal])

  const toWorld = (clientX: number, clientY: number): Point => {
    const canvas = canvasRef.current as HTMLCanvasElement
    const rect = canvas.getBoundingClientRect()
    const v = viewRef.current
    return { x: (clientX - rect.left - v.offsetX) / v.scale, y: (clientY - rect.top - v.offsetY) / v.scale }
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!propsRef.current.interactive) return
    if (e.button !== 0 && e.button !== 1) return
    panRef.current = { sx: e.clientX, sy: e.clientY, ox: viewRef.current.offsetX, oy: viewRef.current.offsetY }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.style.cursor = 'grabbing'
    clearTip()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = propsRef.current
    const canvas = canvasRef.current
    if (!canvas) return
    if (panRef.current) {
      const pan = panRef.current
      viewRef.current.offsetX = pan.ox + (e.clientX - pan.sx)
      viewRef.current.offsetY = pan.oy + (e.clientY - pan.sy)
      autoFitRef.current = false
      return
    }
    const w = toWorld(e.clientX, e.clientY)
    hoverRef.current = w
    const hit = hitTest(p.doc, w, 12 / viewRef.current.scale)
    const info = hit ? hoverInfoFor(p.doc, hit.kind, hit.id) : null
    const rect = canvas.getBoundingClientRect()
    const tx = Math.round((e.clientX - rect.left + 14) / 4) * 4
    const ty = Math.round((e.clientY - rect.top + 14) / 4) * 4
    const key = info ? (hit ? hit.kind + ':' + hit.id : '') + '|' + info.title + '|' + info.desc + '|' + tx + '|' + ty : ''
    if (key !== tipKeyRef.current) {
      tipKeyRef.current = key
      setTip(info ? { x: tx, y: ty, title: info.title, desc: info.desc } : null)
    }
  }

  const endPan = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!panRef.current) return
    panRef.current = null
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
    e.currentTarget.style.cursor = 'crosshair'
  }

  return (
    <div ref={wrapRef} className='relative h-full w-full overflow-hidden'>
      <canvas
        ref={canvasRef}
        className={'block h-full w-full ' + (interactive ? 'cursor-crosshair' : 'cursor-pointer')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onDoubleClick={() => fitRef.current()}
        onPointerLeave={() => { hoverRef.current = null; clearTip() }}
      />
      {tip && (
        <div
          className='pointer-events-none absolute z-20 max-w-[280px] rounded-md border border-border bg-[color:var(--bg-elev)] px-2.5 py-1.5 text-[11.5px] leading-snug text-foreground shadow-lg'
          style={{ left: tip.x, top: tip.y }}
        >
          <div className='font-semibold'>{tip.title}</div>
          {tip.desc && <div className='mt-0.5 whitespace-pre-wrap text-muted-foreground'>{tip.desc}</div>}
        </div>
      )}
    </div>
  )
}
