// 用途：PCB 画布交互：选择/拖动/走线/过孔/焊盘/板框的指针逻辑，缩放平移，右键菜单，走线顶点与端头拖动重布，fit/zoomTo。
import { useEffect, useRef, useState } from 'react'
import type { Point, Footprint, PcbDocument } from '@/types/pcb'
import type { LibraryComponent } from '@/types/library'
import { renderPcb, documentBounds, type ViewState, type LayerVis } from './canvasRenderer'
import { layersOf } from '@/types/layers'
import { hitTest, findPadAt, bend45, nextNet } from './tools'
import { snapPoint, uid, dist } from '@/lib/geo'
import { isTypingTarget } from '@/lib/dom'
import { instantiateFootprint, type PcbAction } from '@/store/pcbStore'
import { hoverInfoFor } from './hoverInfo'
import { Button } from '@/components/ui/button'
import { Minus, Plus, Scan, Trash2, X, UserPlus } from 'lucide-react'

export type Tool = 'select' | 'place' | 'route' | 'via' | 'pad' | 'outlineRect' | 'outlinePoly' | 'pourRect' | 'pourPoly'
export type RouteMode = '45' | '90' | 'any'

const ZOOM_MIN = 2
const ZOOM_MAX = 400
const ZOOM_BASE = 16

function bendByMode(a: Point, b: Point, mode: RouteMode): Point[] {
  if (mode === 'any') return [b]
  if (mode === '90') {
    if (Math.abs(b.x - a.x) < 1e-9 || Math.abs(b.y - a.y) < 1e-9) return [b]
    return [{ x: b.x, y: a.y }, b]
  }
  return bend45(a, b)
}

function expandPath(anchors: Point[], mode: RouteMode): Point[] {
  const out: Point[] = [anchors[0]]
  for (let i = 1; i < anchors.length; i++) {
    const from = out[out.length - 1]
    for (const p of bendByMode(from, anchors[i], mode)) out.push(p)
  }
  return out
}

function rectPoly(a: Point, b: Point): Point[] {
  const x1 = Math.min(a.x, b.x)
  const x2 = Math.max(a.x, b.x)
  const y1 = Math.min(a.y, b.y)
  const y2 = Math.max(a.y, b.y)
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 }
  ]
}

interface EditorCanvasProps {
  doc: PcbDocument
  dispatch: (a: PcbAction, opts?: { coalesce?: string }) => void
  tool: Tool
  grid: number
  layers: LayerVis
  theme: 'dark' | 'light'
  placeComponent: LibraryComponent | null
  routeLayer: string
  routeMode: RouteMode
  padOpts: { shape: 'rect' | 'circle' | 'oval'; w: number; h: number; drill: number }
  selection: Set<string>
  setSelection: (s: Set<string>) => void
  requestRef: (prefix: string) => string
  onRoutingChange: (routing: boolean) => void
  onToolChange: (t: Tool) => void
  fitSignal?: number
  zoomRequest?: { points: Point[]; key: number } | null
  /** 是否显示未连通网络的飞线 */
  showRatlines?: boolean
  /** 铺铜所属网络（新建铺铜时使用） */
  pourNet?: string
  /** 右键元件「加入个人元件库」（传入 footprint.libraryId） */
  onAddToPersonal?: (libId: string) => void
}

export default function EditorCanvas(props: EditorCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef(props)
  propsRef.current = props

  const view = useRef<ViewState>({ scale: 16, offsetX: 240, offsetY: 160 })
  const hover = useRef<Point | null>(null)
  const ghost = useRef<Footprint | null>(null)
  const anchors = useRef<Point[] | null>(null)
  const routeMeta = useRef<{ net: string; layer: string } | null>(null)
  const draft = useRef<Point[] | null>(null)
  const rectStart = useRef<Point | null>(null)
  const drag = useRef<{ ids: string[]; last: Point } | null>(null)
  const pointDrag = useRef<{ id: string; index: number } | null>(null)
  const routeDrag = useRef<{ sx: number; sy: number; moved: boolean } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; kind: string } | null>(null)
  const panning = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)
  const autoFitRef = useRef(true)
  const [zoomPct, setZoomPct] = useState(100)
  const [tip, setTip] = useState<{ x: number; y: number; title: string; desc: string } | null>(null)
  const tipKeyRef = useRef('')
  // 一次拖拽手势（按下 → 松开）合并为一条撤销记录
  const gestureSeq = useRef(0)
  const gestureRef = useRef<string | null>(null)
  const hitOpts = (p: EditorCanvasProps): { layers: LayerVis; activeLayer: string } => ({ layers: p.layers, activeLayer: p.routeLayer })

  const syncZoom = (): void => {
    setZoomPct(Math.round((view.current.scale / ZOOM_BASE) * 100))
  }

  const applyZoom = (sx: number, sy: number, nextScale: number): void => {
    const v = view.current
    const ns = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, nextScale))
    const wx = (sx - v.offsetX) / v.scale
    const wy = (sy - v.offsetY) / v.scale
    v.offsetX = sx - wx * ns
    v.offsetY = sy - wy * ns
    v.scale = ns
    autoFitRef.current = false
    syncZoom()
  }

  const zoomBy = (factor: number): void => {
    const canvas = canvasRef.current
    const W = canvas?.clientWidth || 800
    const H = canvas?.clientHeight || 600
    applyZoom(W / 2, H / 2, view.current.scale * factor)
  }

  const resetZoom = (): void => {
    const canvas = canvasRef.current
    const W = canvas?.clientWidth || 800
    const H = canvas?.clientHeight || 600
    applyZoom(W / 2, H / 2, ZOOM_BASE)
  }

  const fitToDoc = (): void => {
    const canvas = canvasRef.current
    if (!canvas) return
    const b = documentBounds(propsRef.current.doc)
    const W = canvas.clientWidth || 800
    const H = canvas.clientHeight || 600
    if (!b) {
      view.current = { scale: ZOOM_BASE, offsetX: W / 2, offsetY: H / 2 }
      syncZoom()
      return
    }
    const bw = Math.max(b.maxX - b.minX, 1)
    const bh = Math.max(b.maxY - b.minY, 1)
    const s = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.min(W / (bw * 1.18), H / (bh * 1.18))))
    view.current = {
      scale: s,
      offsetX: W / 2 - ((b.minX + b.maxX) / 2) * s,
      offsetY: H / 2 - ((b.minY + b.maxY) / 2) * s
    }
    syncZoom()
  }

  const toWorld = (clientX: number, clientY: number): Point => {
    const canvas = canvasRef.current as HTMLCanvasElement
    const rect = canvas.getBoundingClientRect()
    return {
      x: (clientX - rect.left - view.current.offsetX) / view.current.scale,
      y: (clientY - rect.top - view.current.offsetY) / view.current.scale
    }
  }

  const resetRoute = (): void => {
    anchors.current = null
    routeMeta.current = null
    props.onRoutingChange(false)
  }

  const cancel = (): void => {
    resetRoute()
    routeDrag.current = null
    draft.current = null
    rectStart.current = null
    ghost.current = null
  }

  const snapNearPad = (w: Point): Point => {
    const p = propsRef.current
    const ph = findPadAt(p.doc, w, 10 / view.current.scale)
    if (ph) return ph.at
    return snapPoint(w, p.grid)
  }

  const commitRoute = (final?: Point): void => {
    const p = propsRef.current
    if (routeMeta.current && anchors.current) {
      let pts = anchors.current
      if (final) {
        const last = pts[pts.length - 1]
        if (Math.abs(final.x - last.x) > 1e-6 || Math.abs(final.y - last.y) > 1e-6) pts = [...pts, final]
      }
      if (pts.length >= 2) {
        p.dispatch({
          type: 'add-trace',
          trace: {
            id: uid('t-'),
            net: routeMeta.current.net,
            layer: routeMeta.current.layer,
            width: p.doc.rules.defaultTraceWidth,
            points: expandPath(pts, p.routeMode)
          }
        })
      }
    }
    resetRoute()
  }

  const commitPour = (pts: Point[]): void => {
    const p = propsRef.current
    if (pts.length < 3) return
    p.dispatch({
      type: 'add-copper',
      region: { id: uid('cu-'), layer: p.routeLayer, shape: 'polygon', points: pts, net: (p.pourNet ?? '').trim() || undefined }
    })
  }

  const commitOutlinePoly = (): void => {
    const p = propsRef.current
    if (draft.current && draft.current.length >= 3) {
      p.dispatch({ type: 'set-outline', polys: [...p.doc.outline, draft.current] })
    }
    draft.current = null
  }

  const finish = (): void => {
    const p = propsRef.current
    if (p.tool === 'route') {
      commitRoute(routeMeta.current && hover.current ? snapNearPad(hover.current) : undefined)
    } else if (p.tool === 'outlinePoly') {
      commitOutlinePoly()
      if (p.tool === 'outlinePoly') p.onToolChange('select')
    } else if (p.tool === 'outlineRect') {
      rectStart.current = null
      draft.current = null
    } else if (p.tool === 'pourPoly') {
      if (draft.current && draft.current.length >= 3) commitPour(draft.current)
      draft.current = null
      p.onToolChange('select')
    } else if (p.tool === 'pourRect') {
      rectStart.current = null
      draft.current = null
    } else if (p.tool === 'place') {
      ghost.current = null
      p.onToolChange('select')
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current as HTMLCanvasElement
    let lastW = 0
    let lastH = 0
    const resize = (): void => {
      const parent = canvas.parentElement as HTMLElement
      const w = Math.max(1, parent.clientWidth)
      const h = Math.max(1, parent.clientHeight)
      const dpr = window.devicePixelRatio || 1
      const pw = Math.max(1, Math.round(w * dpr))
      const ph = Math.max(1, Math.round(h * dpr))
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
        canvas.style.width = w + 'px'
        canvas.style.height = h + 'px'
        const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      if (lastW > 0 && lastH > 0 && (w !== lastW || h !== lastH)) {
        if (autoFitRef.current) {
          fitToDoc()
        } else {
          view.current.offsetX += (w - lastW) / 2
          view.current.offsetY += (h - lastH) / 2
        }
      }
      lastW = w
      lastH = h
    }
    resize()
    fitToDoc()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas.parentElement as HTMLElement)

    let raf = 0
    const loop = (): void => {
      const p = propsRef.current
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
      let preview: Point[] | null = null
      if (routeMeta.current && anchors.current && hover.current) {
        const hw = hover.current
        const ph = findPadAt(p.doc, hw, 10 / view.current.scale)
        preview = expandPath([...anchors.current, ph ? ph.at : snapPoint(hw, p.grid)], p.routeMode)
      }
      renderPcb(ctx, p.doc, view.current, p.layers, {
        theme: p.theme,
        selection: p.selection,
        hover: hover.current,
        ghost: ghost.current,
        rubber: null,
        preview,
        previewWidth: p.doc.rules.defaultTraceWidth,
        draftOutline: draft.current,
        draftClosed: rectStart.current !== null || p.tool === 'pourPoly',
        draftLayer: p.tool === 'pourPoly' || p.tool === 'pourRect' ? p.routeLayer : undefined,
        routeStart: null,
        showRatlines: p.showRatlines
      })
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)

    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const sx = e.clientX - rect.left
      const sy = e.clientY - rect.top
      const factor = Math.exp(-e.deltaY * 0.0016)
      applyZoom(sx, sy, view.current.scale * factor)
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })

    const onKey = (e: KeyboardEvent): void => {
      if (isTypingTarget(e.target)) return
      if (e.key === 'Escape') {
        cancel()
        setMenu(null)
      } else if (e.key === 'Enter') {
        finish()
      } else if ((e.key === 'w' || e.key === 'W') && !e.ctrlKey && !e.metaKey && routeMeta.current && anchors.current) {
        const p = propsRef.current
        const cur = anchors.current
        const last = cur[cur.length - 1]
        if (cur.length >= 2) {
          p.dispatch({
            type: 'add-trace',
            trace: { id: uid('t-'), net: routeMeta.current.net, layer: routeMeta.current.layer, width: p.doc.rules.defaultTraceWidth, points: expandPath(cur, p.routeMode) }
          })
        }
        p.dispatch({
          type: 'add-via',
          via: { id: uid('v-'), net: routeMeta.current.net, x: last.x, y: last.y, drill: p.doc.rules.defaultViaDrill, diameter: p.doc.rules.defaultViaDiameter }
        })
        {
          const stack = layersOf(p.doc)
          const idx = stack.indexOf(routeMeta.current.layer)
          const next = stack[(idx + 1) % stack.length] ?? 'top'
          routeMeta.current = { net: routeMeta.current.net, layer: next }
        }
        anchors.current = [last]
      } else if (e.key === 'Backspace' && routeMeta.current && anchors.current) {
        e.preventDefault()
        if (anchors.current.length > 1) anchors.current = anchors.current.slice(0, -1)
        else resetRoute()
      } else if (e.key === 'r' || e.key === 'R') {
        if (!e.ctrlKey && !e.metaKey && propsRef.current.tool === 'place' && ghost.current) {
          ghost.current = { ...ghost.current, rotation: (ghost.current.rotation + 90) % 360 }
        }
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

  useEffect(() => {
    cancel()
  }, [props.tool])

  useEffect(() => {
    autoFitRef.current = true
    fitToDoc()
  }, [props.fitSignal])

  useEffect(() => {
    const req = props.zoomRequest
    if (!req || req.points.length === 0) return
    const canvas = canvasRef.current
    if (!canvas) return
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const p of req.points) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
    }
    const W = canvas.clientWidth || 800
    const H = canvas.clientHeight || 600
    const bw = Math.max(maxX - minX, 10)
    const bh = Math.max(maxY - minY, 10)
    const s = Math.min(120, Math.max(4, Math.min(W / (bw * 2.2), H / (bh * 2.2))))
    view.current = {
      scale: s,
      offsetX: W / 2 - ((minX + maxX) / 2) * s,
      offsetY: H / 2 - ((minY + maxY) / 2) * s
    }
    autoFitRef.current = false
    syncZoom()
  }, [props.zoomRequest?.key])

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = propsRef.current
    setMenu(null)
    if (e.button === 2) {
      routeDrag.current = null
      if (p.tool === 'select') {
        const w = toWorld(e.clientX, e.clientY)
        const hit = hitTest(p.doc, w, 12 / view.current.scale, hitOpts(p))
        if (hit) {
          p.setSelection(new Set([hit.id]))
          const rect = (canvasRef.current as HTMLCanvasElement).getBoundingClientRect()
          setMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top, id: hit.id, kind: hit.kind })
        }
        return
      }
      finish()
      return
    }
    if (e.button === 1) {
      autoFitRef.current = false
      panning.current = { sx: e.clientX, sy: e.clientY, ox: view.current.offsetX, oy: view.current.offsetY }
      return
    }
    if (e.button !== 0) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    const w = toWorld(e.clientX, e.clientY)
    const sp = snapPoint(w, p.grid)
    const tol = 8 / view.current.scale

    switch (p.tool) {
      case 'select': {
        // Ctrl/⌘/Shift 点击加选（多选）；不按修饰键点已选中的对象则保留整组选区并一起拖动
        const additive = e.ctrlKey || e.metaKey || e.shiftKey
        const hit = hitTest(p.doc, w, tol, hitOpts(p))
        gestureRef.current = 'g' + ++gestureSeq.current
        if (hit) {
          if (additive) {
            const next = new Set(p.selection)
            if (next.has(hit.id)) next.delete(hit.id)
            else next.add(hit.id)
            p.setSelection(next)
            drag.current = null
            pointDrag.current = null
            break
          }
          const hitIsTrace =
            hit.kind === 'trace' ||
            (hit.kind === 'copper' && Object.values(p.doc.copper).some((arr) => arr.some((r) => r.id === hit.id && r.shape === 'trace')))
          // 命中的已在多选选区内：保留选区、整组拖动可移动对象
          const keepGroup = p.selection.has(hit.id) && p.selection.size > 1
          const movable = (id: string): boolean => {
            if (p.doc.traces.some((t) => t.id === id)) return false
            const cr = Object.values(p.doc.copper).flat().find((r) => r.id === id)
            return !cr || cr.shape !== 'trace'
          }
          const dragIds = keepGroup ? [...p.selection].filter(movable) : hitIsTrace ? [] : [hit.id]
          drag.current = dragIds.length > 0 ? { ids: dragIds, last: sp } : null
          pointDrag.current = null
          const tr = hit.kind === 'trace' ? p.doc.traces.find((t) => t.id === hit.id) : undefined
          if (tr) {
            const ht = 10 / view.current.scale
            for (let i = tr.points.length - 1; i >= 1; i--) {
              if (dist(w, tr.points[i]) <= ht) {
                pointDrag.current = { id: tr.id, index: i }
                break
              }
            }
          }
          p.setSelection(keepGroup ? p.selection : new Set([hit.id]))
        } else {
          p.setSelection(new Set())
          drag.current = null
          pointDrag.current = null
        }
        break
      }

      case 'place': {
        if (p.placeComponent) {
          const ref = p.requestRef(p.placeComponent.refPrefix)
          p.dispatch({
            type: 'add-footprint',
            fp: instantiateFootprint(p.placeComponent, sp.x, sp.y, ghost.current?.rotation ?? 0, ref)
          })
          ghost.current = null
          p.onToolChange('select')
        }
        break
      }
      case 'route': {
        if (routeMeta.current) {
          const at = snapNearPad(w)
          const cur = anchors.current as Point[]
          const lastA = cur[cur.length - 1]
          if (Math.abs(at.x - lastA.x) > 1e-6 || Math.abs(at.y - lastA.y) > 1e-6) anchors.current = [...cur, at]
        } else {
          const padHit = findPadAt(p.doc, w, 10 / view.current.scale)
          const net = padHit ? padHit.pad.net ?? nextNet(p.doc) : nextNet(p.doc)
          const start = padHit ? padHit.at : snapNearPad(w)
          routeMeta.current = { net, layer: p.routeLayer }
          anchors.current = [start]
          p.onRoutingChange(true)
        }
        routeDrag.current = { sx: e.clientX, sy: e.clientY, moved: false }
        break
      }
      case 'via': {
        const padHit = findPadAt(p.doc, w, 10 / view.current.scale)
        p.dispatch({
          type: 'add-via',
          via: {
            id: uid('v-'),
            net: padHit ? padHit.pad.net ?? '' : '',
            x: sp.x,
            y: sp.y,
            drill: p.doc.rules.defaultViaDrill,
            diameter: p.doc.rules.defaultViaDiameter
          }
        })
        break
      }
      case 'pad': {
        const o = p.padOpts
        p.dispatch({
          type: 'add-footprint',
          fp: {
            id: uid('fp-'),
            ref: p.requestRef('PAD'),
            value: '',
            x: sp.x,
            y: sp.y,
            rotation: 0,
            pads: [
              {
                id: uid('pad-'),
                shape: o.shape,
                x: 0,
                y: 0,
                w: o.w,
                h: o.h,
                drill: o.drill > 0 ? o.drill : undefined,
                pin: '1'
              }
            ],
            silkscreen: []
          }
        })
        break
      }
      case 'outlineRect': {
        rectStart.current = sp
        draft.current = rectPoly(sp, sp)
        break
      }
      case 'outlinePoly': {
        if (!draft.current) draft.current = []
        const last = draft.current[draft.current.length - 1]
        if (!last || last.x !== sp.x || last.y !== sp.y) {
          draft.current = [...draft.current, sp]
        }
        break
      }
      case 'pourRect': {
        rectStart.current = sp
        draft.current = rectPoly(sp, sp)
        break
      }
      case 'pourPoly': {
        if (!draft.current) draft.current = []
        const last = draft.current[draft.current.length - 1]
        if (!last || last.x !== sp.x || last.y !== sp.y) {
          draft.current = [...draft.current, sp]
        }
        break
      }
    }
  }

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = propsRef.current
    const w = toWorld(e.clientX, e.clientY)
    hover.current = w
    // 悬停提示：选择工具且没在拖拽时，命中元件/导线/过孔就显示「名称 + 简介」
    if (p.tool === 'select' && !drag.current && !pointDrag.current && !panning.current && !routeDrag.current && canvasRef.current) {
      const hit = hitTest(p.doc, w, 8 / view.current.scale, hitOpts(p))
      const info = hit ? hoverInfoFor(p.doc, hit.kind, hit.id) : null
      const rect = canvasRef.current.getBoundingClientRect()
      const tx = Math.round((e.clientX - rect.left + 14) / 4) * 4
      const ty = Math.round((e.clientY - rect.top + 14) / 4) * 4
      const key = info ? hit!.kind + ':' + hit!.id + '|' + info.title + '|' + info.desc + '|' + tx + '|' + ty : ''
      if (key !== tipKeyRef.current) {
        tipKeyRef.current = key
        setTip(info ? { x: tx, y: ty, title: info.title, desc: info.desc } : null)
      }
    } else if (tipKeyRef.current) {
      tipKeyRef.current = ''
      setTip(null)
    }
    if (routeDrag.current && !routeDrag.current.moved) {
      if (Math.abs(e.clientX - routeDrag.current.sx) > 4 || Math.abs(e.clientY - routeDrag.current.sy) > 4) {
        routeDrag.current.moved = true
      }
    }
    if (panning.current) {
      view.current.offsetX = panning.current.ox + (e.clientX - panning.current.sx)
      view.current.offsetY = panning.current.oy + (e.clientY - panning.current.sy)
      return
    }
    const sp = snapPoint(w, p.grid)
    if (drag.current && p.tool === 'select') {
      const dx = sp.x - drag.current.last.x
      const dy = sp.y - drag.current.last.y
      if (dx !== 0 || dy !== 0) {
        p.dispatch({ type: 'translate-ids', ids: drag.current.ids, dx, dy }, { coalesce: gestureRef.current ?? undefined })
        drag.current.last = sp
      }
    }
    if (p.tool === 'place' && p.placeComponent) {
      if (!ghost.current) ghost.current = instantiateFootprint(p.placeComponent, 0, 0, 0, '?')
    } else if (p.tool !== 'place') {
      ghost.current = null
    }
    if ((p.tool === 'outlineRect' || p.tool === 'pourRect') && rectStart.current) {
      draft.current = rectPoly(rectStart.current, sp)
    }
    if (p.tool === 'select' && pointDrag.current) {
      const tr = p.doc.traces.find((t) => t.id === pointDrag.current!.id)
      if (tr && tr.points.length >= 3 && pointDrag.current.index === tr.points.length - 1) {
        const anchor = tr.points[tr.points.length - 3]
        const tail = bendByMode(anchor, sp, p.routeMode)
        const keep = tr.points.length - 2
        p.dispatch({ type: 'reshape-trace-tail', id: tr.id, keep, points: tail }, { coalesce: gestureRef.current ?? undefined })
        pointDrag.current.index = keep + tail.length - 1
      } else {
        p.dispatch({ type: 'set-trace-point', id: pointDrag.current.id, index: pointDrag.current.index, point: sp }, { coalesce: gestureRef.current ?? undefined })
      }
    }
  }

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const p = propsRef.current
    if (p.tool === 'route' && routeDrag.current) {
      const moved = routeDrag.current.moved
      routeDrag.current = null
      if (moved && routeMeta.current) {
        const w = toWorld(e.clientX, e.clientY)
        commitRoute(snapNearPad(w))
      }
    }
    if (p.tool === 'outlineRect' && rectStart.current) {
      const sp = snapPoint(toWorld(e.clientX, e.clientY), p.grid)
      const poly = rectPoly(rectStart.current, sp)
      const w = poly[1].x - poly[0].x
      const h = poly[2].y - poly[0].y
      if (w > 1e-6 && h > 1e-6) {
        p.dispatch({ type: 'set-outline', polys: [...p.doc.outline, poly] })
        p.onToolChange('select')
      }
      rectStart.current = null
      draft.current = null
    }
    if (p.tool === 'pourRect' && rectStart.current) {
      const sp = snapPoint(toWorld(e.clientX, e.clientY), p.grid)
      const poly = rectPoly(rectStart.current, sp)
      const w = poly[1].x - poly[0].x
      const h = poly[2].y - poly[0].y
      if (w > 1e-6 && h > 1e-6) {
        commitPour(poly)
        p.onToolChange('select')
      }
      rectStart.current = null
      draft.current = null
    }
    drag.current = null
    pointDrag.current = null
    panning.current = null
    gestureRef.current = null
  }

  const onDblClick = (): void => {
    const p = propsRef.current
    if (p.tool === 'route' || p.tool === 'outlinePoly' || p.tool === 'pourPoly') finish()
  }

  return (
    <div className="canvas-layer">
      <canvas
        ref={canvasRef}
        className="editor-canvas"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => { if (tipKeyRef.current) { tipKeyRef.current = ''; setTip(null) } }}
        onDoubleClick={onDblClick}
        onContextMenu={(e) => e.preventDefault()}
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
      <div className='absolute bottom-3 right-3 z-10 flex items-center gap-0.5 rounded-lg border border-border bg-[color:var(--bg-elev)] p-1 shadow-md'>
        <Button variant='ghost' size='icon' className='h-7 w-7 p-0' title='缩小' aria-label='缩小' onClick={() => zoomBy(1 / 1.25)}>
          <Minus className='h-3.5 w-3.5' />
        </Button>
        <button
          type='button'
          onClick={resetZoom}
          title='重置为 100%'
          aria-label='重置缩放'
          className='min-w-[44px] cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-center text-[11px] tabular-nums text-muted-foreground transition hover:bg-[color:var(--chip-bg)] hover:text-foreground'
        >
          {zoomPct}%
        </button>
        <Button variant='ghost' size='icon' className='h-7 w-7 p-0' title='放大' aria-label='放大' onClick={() => zoomBy(1.25)}>
          <Plus className='h-3.5 w-3.5' />
        </Button>
        <div className='mx-0.5 h-4 w-px bg-border' />
        <Button
          variant='ghost'
          size='icon'
          className='h-7 w-7 p-0'
          title='适应画布 (F)'
          aria-label='适应画布'
          onClick={() => {
            autoFitRef.current = true
            fitToDoc()
          }}
        >
          <Scan className='h-3.5 w-3.5' />
        </Button>
      </div>
      {menu && (
        <div className='absolute z-40 min-w-[168px] rounded-lg border border-border bg-popover p-1 shadow-xl animate-fade-in' style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <div className='px-2.5 pb-1 pt-1.5 text-[11px] text-muted-foreground'>{menu.kind === 'trace' ? '走线' : menu.kind === 'footprint' ? '元件' : menu.kind === 'via' ? '过孔' : menu.kind === 'outline' ? '板框' : '铜区'}</div>
          {menu.kind === 'footprint' && (() => {
            const fp = props.doc.footprints.find((f) => f.id === menu.id)
            if (!fp || !fp.libraryId) return null
            const libId = fp.libraryId
            return (
              <Button
                variant='ghost'
                size='sm'
                className='w-full justify-between'
                onClick={() => {
                  setMenu(null)
                  propsRef.current.onAddToPersonal?.(libId)
                }}
              >
                <span className='flex items-center gap-1.5'><UserPlus className='h-3.5 w-3.5' />加入个人元件库</span>
              </Button>
            )
          })()}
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
            <span className='text-[11px] text-muted-foreground'>Delete</span>
          </Button>
          <Button variant='ghost' size='sm' className='w-full justify-between' onClick={() => setMenu(null)}>
            <span className='flex items-center gap-1.5'><X />取消</span>
            <span className='text-[11px] text-muted-foreground'>Esc</span>
          </Button>
        </div>
      )}
    </div>
  )
}