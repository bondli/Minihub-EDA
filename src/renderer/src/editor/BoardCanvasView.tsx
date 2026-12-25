// 用途：只读 PCB 画布查看器（广场预览 / 全屏查看）——直接复用编辑器的 canvasRenderer（相同配色 / 网格 / 走线 / 焊盘 / 丝印 / 标尺），
// 悬停命中元件/走线/过孔时显示与编辑器相同的「名称 + 简介」提示（只读，无选择/编辑交互）。
import { useEffect, useRef, useState } from 'react'
import type { PcbDocument, Point } from '@/types/pcb'
import { renderPcb, documentBounds, type ViewState, type LayerVis } from './canvasRenderer'
import { hitTest } from './tools'
import { hoverInfoFor } from './hoverInfo'
import { layersOf } from '@/types/layers'

export interface BoardCanvasViewProps {
  doc: PcbDocument
  /** 'all'（默认）或某个铜层 id（top / bottom / inner1…） */
  layer?: string
  showOutline?: boolean
  showDrill?: boolean
}

export default function BoardCanvasView({ doc, layer = 'all', showOutline = true, showDrill = true }: BoardCanvasViewProps): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef({ doc, layer, showOutline, showDrill })
  propsRef.current = { doc, layer, showOutline, showDrill }
  const viewRef = useRef<ViewState>({ scale: 8, offsetX: 40, offsetY: 30 })
  const hoverRef = useRef<Point | null>(null)
  const fitRef = useRef<() => void>(() => {})
  const [tip, setTip] = useState<{ x: number; y: number; title: string; desc: string } | null>(null)
  const tipKeyRef = useRef('')

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement
    const wrap = wrapRef.current as HTMLDivElement
    const fit = (): void => {
      const p = propsRef.current
      const W = Math.max(1, wrap.clientWidth)
      const H = Math.max(1, wrap.clientHeight)
      const b = documentBounds(p.doc)
      const padPx = 26
      if (!b) { viewRef.current = { scale: 8, offsetX: W / 2, offsetY: H / 2 }; return }
      const bw = Math.max(b.maxX - b.minX, 0.1)
      const bh = Math.max(b.maxY - b.minY, 0.1)
      const sc = Math.max(0.2, Math.min((W - padPx * 2) / bw, (H - padPx * 2) / bh))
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
      fit()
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
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [])

  // 切换了查看的项目 / 层后重新适配视图
  useEffect(() => { fitRef.current() }, [doc])

  const toWorld = (clientX: number, clientY: number): Point => {
    const canvas = canvasRef.current as HTMLCanvasElement
    const rect = canvas.getBoundingClientRect()
    const v = viewRef.current
    return { x: (clientX - rect.left - v.offsetX) / v.scale, y: (clientY - rect.top - v.offsetY) / v.scale }
  }

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = propsRef.current
    const canvas = canvasRef.current
    if (!canvas) return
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

  return (
    <div ref={wrapRef} className='relative h-full w-full overflow-hidden'>
      <canvas
        ref={canvasRef}
        className='block h-full w-full cursor-crosshair'
        onPointerMove={onMove}
        onPointerLeave={() => { hoverRef.current = null; if (tipKeyRef.current) { tipKeyRef.current = ''; setTip(null) } }}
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
