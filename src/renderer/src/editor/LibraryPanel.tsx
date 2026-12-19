// 用途：元件库面板：搜索、分类、封装缩略 SVG；自定义元件编辑器（画布上自己画封装：放焊盘 / 拖拽 / 画丝印 / 数值微调）。
import { useEffect, useMemo, useRef, useState } from 'react'
import { LIBRARY } from '@/library/catalog'
import { CATEGORIES, categoryName } from '@/library/schema'
import type { LibraryComponent, LibraryPadSpec } from '@/types/library'
import type { Point } from '@/types/pcb'

interface LibraryPanelProps {
  onPick: (c: LibraryComponent) => void
  activeId: string | null
}

const STORE_KEY = 'minihub.custom.components'

function loadCustom(): LibraryComponent[] {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    const arr = raw ? (JSON.parse(raw) as LibraryComponent[]) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

function saveCustom(list: LibraryComponent[]): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(list))
}

function ComponentIcon({ comp }: { comp: LibraryComponent }): JSX.Element {
  const { pads, silkscreen } = comp.footprint
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const eat = (x: number, y: number): void => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  for (const p of pads) {
    eat(p.x - p.w / 2, p.y - p.h / 2)
    eat(p.x + p.w / 2, p.y + p.h / 2)
  }
  for (const poly of silkscreen) for (const pt of poly) eat(pt.x, pt.y)
  if (!isFinite(minX)) {
    minX = -1
    minY = -1
    maxX = 1
    maxY = 1
  }
  const pad = Math.max(maxX - minX, maxY - minY) * 0.1 + 0.25
  const vx = minX - pad
  const vy = minY - pad
  const vw = maxX - minX + pad * 2
  const vh = maxY - minY + pad * 2
  return (
    <svg className="lib-icon" width="36" height="36" viewBox={vx + ' ' + vy + ' ' + vw + ' ' + vh} preserveAspectRatio="xMidYMid meet">
      {pads.map((p, i) =>
        p.shape === 'circle' ? (
          <circle key={i} cx={p.x} cy={p.y} r={p.w / 2} className="lib-pad" />
        ) : (
          <rect key={i} x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} rx={Math.min(p.w, p.h) * 0.18} className="lib-pad" />
        )
      )}
      {silkscreen.map((poly, i) => (
        <polyline
          key={'s' + i}
          points={poly.map((pt) => pt.x + ',' + pt.y).join(' ')}
          className="lib-silk"
          vectorEffect="non-scaling-stroke"
          strokeWidth={1.3}
        />
      ))}
    </svg>
  )
}

interface PadRow {
  shape: 'rect' | 'circle' | 'oval'
  w: number
  h: number
  x: number
  y: number
  drill: number
}

const padSnap = (v: number, g = 0.25): number => Math.round(v / g) * g

function distToSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  let t = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

type DrawTool = 'select' | 'pad' | 'line' | 'rect' | 'circle' | 'poly' | 'silk'
type DragKind = 'line' | 'rect' | 'circle'

function shapePoints(kind: DragKind, a: Point, b: Point): Point[] {
  if (kind === 'line') return [a, b]
  if (kind === 'rect') {
    const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y)
    return [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }, { x: x1, y: y1 }]
  }
  // circle / ellipse (由拖拽矩形决定长短轴)
  const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, rx = Math.abs(b.x - a.x) / 2, ry = Math.abs(b.y - a.y) / 2
  const n = 36
  const pts: Point[] = []
  for (let i = 0; i <= n; i++) {
    const t = (Math.PI * 2 * i) / n
    pts.push({ x: Math.round((cx + rx * Math.cos(t)) * 100) / 100, y: Math.round((cy + ry * Math.sin(t)) * 100) / 100 })
  }
  return pts
}

function CustomModal({ onSave, onClose, existingNames }: { onSave: (c: LibraryComponent) => void; onClose: () => void; existingNames: string[] }): JSX.Element {
  const [name, setName] = useState('')
  const [prefix, setPrefix] = useState('U')
  const [value, setValue] = useState('')
  const [pads, setPads] = useState<PadRow[]>([{ shape: 'rect', w: 1.5, h: 1.5, x: 0, y: 0, drill: 0 }])
  const [shapes, setShapes] = useState<Point[][]>([])   // 画出来的图形（丝印层）：直线/矩形/圆/多边形/折线
  const [tool, setTool] = useState<DrawTool>('select')
  const [sel, setSel] = useState<number | null>(0)
  const [zoom, setZoom] = useState(1)
  const [newPad, setNewPad] = useState<{ shape: PadRow['shape']; w: number; h: number; drill: number }>({ shape: 'rect', w: 1.5, h: 1.5, drill: 0 })
  const [draft, setDraft] = useState<Point[]>([])
  const [drawing, setDrawing] = useState<{ kind: DragKind; a: Point; b: Point } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; kind: 'pad' | 'shape'; idx: number } | null>(null)
  const [err, setErr] = useState('')
  const dragRef = useRef<{ idx: number; dx: number; dy: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const W = 60 / zoom
  const H = 40 / zoom

  const setPad = (i: number, patch: Partial<PadRow>): void => {
    setPads((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  }

  const toMm = (e: React.MouseEvent): Point => {
    const svg = svgRef.current
    if (!svg) return { x: 0, y: 0 }
    const r = svg.getBoundingClientRect()
    return { x: padSnap(((e.clientX - r.left) / r.width) * W - W / 2), y: padSnap(((e.clientY - r.top) / r.height) * H - H / 2) }
  }

  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (ev: WheelEvent): void => {
      ev.preventDefault()
      setZoom((z) => Math.min(4, Math.max(0.5, +(z * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)).toFixed(3))))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const tag = (document.activeElement && document.activeElement.tagName) || ''
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.key === 'Escape') { setDraft([]); setDrawing(null); setMenu(null); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null) {
        e.preventDefault()
        setPads((ps) => (ps.length > 1 ? ps.filter((_, i) => i !== sel) : ps))
        setSel(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sel])

  const finishDraft = (): void => {
    if ((tool === 'poly' || tool === 'silk') && draft.length >= 2) {
      const pts = tool === 'poly' ? [...draft, draft[0]] : draft
      setShapes((s) => [...s, pts])
    }
    setDraft([])
  }

  const onDown = (e: React.MouseEvent): void => {
    if (e.button === 2) return
    setMenu(null)
    const p = toMm(e)
    if (tool === 'pad') {
      setSel(pads.length)
      setPads((ps) => [...ps, { shape: newPad.shape, w: newPad.w, h: newPad.h, x: p.x, y: p.y, drill: newPad.drill }])
      return
    }
    if (tool === 'poly' || tool === 'silk') {
      setDraft((d) => {
        const last = d[d.length - 1]
        if (last && Math.abs(last.x - p.x) < 0.02 && Math.abs(last.y - p.y) < 0.02) return d
        return [...d, p]
      })
      return
    }
    if (tool === 'line' || tool === 'rect' || tool === 'circle') {
      setDrawing({ kind: tool, a: p, b: p })
      return
    }
    setSel(null)
  }

  const onMove = (e: React.MouseEvent): void => {
    if (drawing) {
      setDrawing({ ...drawing, b: toMm(e) })
      return
    }
    const dr = dragRef.current
    if (!dr) return
    const p = toMm(e)
    setPad(dr.idx, { x: padSnap(p.x - dr.dx), y: padSnap(p.y - dr.dy) })
  }

  const onUp = (): void => {
    if (drawing) {
      const pts = shapePoints(drawing.kind, drawing.a, drawing.b)
      const len = Math.abs(drawing.b.x - drawing.a.x) + Math.abs(drawing.b.y - drawing.a.y)
      if (drawing.kind === 'line' ? len > 0.2 : len > 0.3) setShapes((s) => [...s, pts])
      setDrawing(null)
      return
    }
    dragRef.current = null
  }

  const undoShape = (): void => {
    if (draft.length > 0) { setDraft([]); return }
    setShapes((s) => s.slice(0, -1))
  }

  const onCtx = (e: React.MouseEvent): void => {
    e.preventDefault()
    if ((tool === 'poly' || tool === 'silk') && draft.length >= 2) {
      finishDraft()
      return
    }
    const p = toMm(e)
    const svg = svgRef.current
    if (!svg) return
    const r = svg.getBoundingClientRect()
    setMenu(null)
    for (let i = pads.length - 1; i >= 0; i--) {
      const q = pads[i]
      if (Math.abs(p.x - q.x) <= q.w / 2 + 0.25 && Math.abs(p.y - q.y) <= q.h / 2 + 0.25) {
        setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, kind: 'pad', idx: i })
        return
      }
    }
    for (let i = shapes.length - 1; i >= 0; i--) {
      const pts = shapes[i]
      for (let k = 0; k < pts.length - 1; k++) {
        if (distToSeg(p, pts[k], pts[k + 1]) <= 0.45) {
          setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, kind: 'shape', idx: i })
          return
        }
      }
    }
  }

  const menuDelete = (): void => {
    if (!menu) return
    if (menu.kind === 'pad') {
      setPads((ps) => (ps.length > 1 ? ps.filter((_, i) => i !== menu.idx) : ps))
      setSel(null)
    } else {
      setShapes((s) => s.filter((_, i) => i !== menu.idx))
    }
    setMenu(null)
  }

  const save = (): void => {
    const nm = name.trim() || '自定义元件'
    if (existingNames.includes(nm)) {
      setErr('已有同名元件「' + nm + '」，请换个名字')
      return
    }
    if (pads.length === 0) {
      setErr('至少需要一个焊盘')
      return
    }
    const specs: LibraryPadSpec[] = pads.map((p, i) => ({ shape: p.shape, x: p.x, y: p.y, w: p.w, h: p.h, drill: p.drill > 0 ? p.drill : undefined, pin: String(i + 1) }))
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const p of pads) {
      minX = Math.min(minX, p.x - p.w / 2)
      maxX = Math.max(maxX, p.x + p.w / 2)
      minY = Math.min(minY, p.y - p.h / 2)
      maxY = Math.max(maxY, p.y + p.h / 2)
    }
    if (!isFinite(minX)) { minX = -1; maxX = 1; minY = -1; maxY = 1 }
    const m = 0.4
    const drawn = [...shapes, ...(draft.length >= 2 ? [tool === 'poly' ? [...draft, draft[0]] : draft] : [])]
    const silkscreen: Point[][] = drawn.length > 0 ? drawn : [[{ x: minX - m, y: minY - m }, { x: maxX + m, y: minY - m }, { x: maxX + m, y: maxY + m }, { x: minX - m, y: maxY + m }]]
    const comp: LibraryComponent = {
      id: 'custom-' + Date.now().toString(36),
      category: 'custom',
      refPrefix: prefix.trim() || 'U',
      name: nm,
      value: value.trim() || nm,
      footprint: { name: nm, pads: specs, silkscreen },
      params: { 封装: nm, 来源: '自定义', 焊盘数: String(pads.length) },
      tags: ['自定义']
    }
    onSave(comp)
  }

  const grid: JSX.Element[] = []
  for (let x = Math.ceil(-W / 2); x <= Math.floor(W / 2); x++) grid.push(<line key={'gx' + x} x1={x} y1={-H / 2} x2={x} y2={H / 2} stroke={x === 0 ? 'var(--border-strong)' : 'var(--border)'} strokeWidth={x === 0 ? 0.07 : 0.03} />)
  for (let y = Math.ceil(-H / 2); y <= Math.floor(H / 2); y++) grid.push(<line key={'gy' + y} x1={-W / 2} y1={y} x2={W / 2} y2={y} stroke={y === 0 ? 'var(--border-strong)' : 'var(--border)'} strokeWidth={y === 0 ? 0.07 : 0.03} />)
  const zoomBy = (f: number): void => setZoom((z) => Math.min(4, Math.max(0.5, +(z * f).toFixed(3))))
  const previewShapes: { pts: Point[]; accent: boolean }[] = [
    ...shapes.map((pts) => ({ pts, accent: false })),
    ...(drawing ? [{ pts: shapePoints(drawing.kind, drawing.a, drawing.b), accent: true }] : []),
    ...(draft.length >= 2 ? [{ pts: draft, accent: true }] : [])
  ]
  const toolBtn = (id: DrawTool, label: string): JSX.Element => (
    <button key={id} className={tool === id ? 'on' : ''} onClick={() => { setTool(id); setDraft([]); setDrawing(null) }}>{label}</button>
  )

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 'min(920px, 96vw)', maxHeight: '92vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <h3>自定义元件（自己画封装）</h3>
        <p className="hint">在画布上直接画：焊盘、直线、矩形、圆/椭圆、多边形、折线都能画。图形画在丝印层；保存后在元件库「自定义」里，拖到 PCB 上就是你的元件。滚轮可缩放；右键点焊盘或图形可删除；按 Esc 取消草稿。</p>
        <div className="row" style={{ gap: 10 }}>
          <div className="field" style={{ flex: 1 }}><label>名称</label><input type="text" value={name} placeholder="例如 我的传感器" onChange={(e) => setName(e.target.value)} /></div>
          <div className="field" style={{ width: 90 }}><label>位号前缀</label><input type="text" value={prefix} onChange={(e) => setPrefix(e.target.value)} /></div>
          <div className="field" style={{ width: 120 }}><label>默认值</label><input type="text" value={value} onChange={(e) => setValue(e.target.value)} /></div>
        </div>
        <div className="row" style={{ gap: 6, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="mini-lbl">工具</span>
          <div className="seg">
            {toolBtn('select', '选择/拖动')}
            {toolBtn('pad', '放焊盘')}
            {toolBtn('line', '直线')}
            {toolBtn('rect', '矩形')}
            {toolBtn('circle', '圆/椭圆')}
            {toolBtn('poly', '多边形')}
            {toolBtn('silk', '折线')}
          </div>
          {tool === 'pad' && (
            <>
              <select value={newPad.shape} onChange={(e) => setNewPad({ ...newPad, shape: e.target.value as PadRow['shape'] })}>
                <option value="rect">矩形</option><option value="circle">圆形</option><option value="oval">椭圆</option>
              </select>
              <label className="mini-lbl">宽<input type="number" step={0.1} value={newPad.w} onChange={(e) => setNewPad({ ...newPad, w: parseFloat(e.target.value) || 0 })} /></label>
              <label className="mini-lbl">高<input type="number" step={0.1} value={newPad.h} onChange={(e) => setNewPad({ ...newPad, h: parseFloat(e.target.value) || 0 })} /></label>
              <label className="mini-lbl">孔<input type="number" step={0.1} value={newPad.drill} onChange={(e) => setNewPad({ ...newPad, drill: parseFloat(e.target.value) || 0 })} /></label>
            </>
          )}
          {(tool === 'line' || tool === 'rect' || tool === 'circle') && <span className="mini-lbl">按住左键从起点拖到终点</span>}
          {tool === 'poly' && <span className="mini-lbl">逐点点击 · 双击/右键闭合多边形</span>}
          {tool === 'silk' && <span className="mini-lbl">逐点点击 · 双击/右键结束一条折线</span>}
          <div style={{ flex: 1 }} />
          <button className="btn" disabled={shapes.length === 0 && draft.length === 0} title="撤销上一笔" onClick={undoShape}>撤销上一笔</button>
          <button className="btn" disabled={shapes.length === 0} title="清空所有图形" onClick={() => setShapes([])}>清空图形</button>
          <button className="btn" title="缩小" onClick={() => zoomBy(1 / 1.25)}>－</button>
          <span className="mini-lbl">{Math.round(zoom * 100)}%</span>
          <button className="btn" title="放大" onClick={() => zoomBy(1.25)}>＋</button>
        </div>
        <div style={{ position: 'relative' }}>
        <svg
          ref={svgRef}
          viewBox={(-W / 2) + ' ' + (-H / 2) + ' ' + W + ' ' + H}
          style={{ width: '100%', aspectRatio: '3 / 2', display: 'block', marginTop: 8, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 8, cursor: tool === 'select' ? 'default' : 'crosshair', userSelect: 'none' }}
          onMouseDown={onDown}
          onMouseMove={onMove}
          onMouseUp={onUp}
          onMouseLeave={onUp}
          onDoubleClick={finishDraft}
          onContextMenu={onCtx}
        >
          {grid}
          {previewShapes.map((sp, i) => (
            <polyline key={'sh' + i} points={sp.pts.map((p) => p.x + ',' + p.y).join(' ')} fill="none" stroke={sp.accent ? 'var(--accent)' : '#cfd6df'} strokeWidth={0.18} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {draft.length === 1 && <circle cx={draft[0].x} cy={draft[0].y} r={0.3} fill="var(--accent)" />}
          {pads.map((p, i) => (
            <g
              key={i}
              style={{ cursor: tool === 'select' ? 'move' : 'inherit' }}
              onMouseDown={(ev) => {
                if (tool !== 'select') return
                ev.stopPropagation()
                setSel(i)
                const mm = toMm(ev)
                dragRef.current = { idx: i, dx: mm.x - p.x, dy: mm.y - p.y }
              }}
            >
              {p.shape === 'circle' ? (
                <circle cx={p.x} cy={p.y} r={p.w / 2} fill="#d9b16c" stroke={sel === i ? 'var(--accent)' : '#f5d79a'} strokeWidth={sel === i ? 0.24 : 0.08} />
              ) : p.shape === 'oval' ? (
                <ellipse cx={p.x} cy={p.y} rx={p.w / 2} ry={p.h / 2} fill="#d9b16c" stroke={sel === i ? 'var(--accent)' : '#f5d79a'} strokeWidth={sel === i ? 0.24 : 0.08} />
              ) : (
                <rect x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} rx={Math.min(p.w, p.h) * 0.15} fill="#d9b16c" stroke={sel === i ? 'var(--accent)' : '#f5d79a'} strokeWidth={sel === i ? 0.24 : 0.08} />
              )}
              {p.drill > 0 && <circle cx={p.x} cy={p.y} r={p.drill / 2} fill="#0b1622" pointerEvents="none" />}
              <text x={p.x} y={p.y} fontSize={0.9} textAnchor="middle" dominantBaseline="central" fill="#0b1622" fontWeight="bold" pointerEvents="none">{i + 1}</text>
            </g>
          ))}
        </svg>
        {menu && (
          <div style={{ position: 'absolute', left: menu.x, top: menu.y, zIndex: 30, background: 'var(--bg-elev)', border: '1px solid var(--border)', borderRadius: 6, padding: 4, boxShadow: '0 6px 18px rgba(0,0,0,.35)', minWidth: 120 }} onMouseDown={(e) => e.stopPropagation()}>
            <button className="btn" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={menuDelete}>{menu.kind === 'pad' ? '删除焊盘 #' + (menu.idx + 1) : '删除图形'}</button>
            <button className="btn" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => setMenu(null)}>取消</button>
          </div>
        )}
        </div>
        <div className="custom-pads" style={{ marginTop: 8 }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <b>焊盘（{pads.length}）· 数值微调</b>
            <button className="btn" onClick={() => { const i = pads.length; setSel(i); setPads((ps) => [...ps, { shape: newPad.shape, w: newPad.w, h: newPad.h, x: 0, y: 0, drill: newPad.drill }]) }}>＋ 焊盘</button>
          </div>
          <div style={{ maxHeight: 150, overflowY: 'auto' }}>
            {pads.map((p, i) => (
              <div key={i} className="row custom-pad-row" style={{ outline: sel === i ? '1px solid var(--accent)' : 'none', borderRadius: 4, cursor: 'pointer' }} onClick={() => setSel(i)}>
                <span className="prop-label" style={{ width: 40 }}>#{i + 1}</span>
                <select value={p.shape} onChange={(e) => setPad(i, { shape: e.target.value as PadRow['shape'] })}>
                  <option value="rect">矩形</option><option value="circle">圆形</option><option value="oval">椭圆</option>
                </select>
                <label className="mini-lbl">宽<input type="number" step={0.1} value={p.w} onChange={(e) => setPad(i, { w: parseFloat(e.target.value) || 0 })} /></label>
                <label className="mini-lbl">高<input type="number" step={0.1} value={p.h} onChange={(e) => setPad(i, { h: parseFloat(e.target.value) || 0 })} /></label>
                <label className="mini-lbl">X<input type="number" step={0.1} value={p.x} onChange={(e) => setPad(i, { x: parseFloat(e.target.value) || 0 })} /></label>
                <label className="mini-lbl">Y<input type="number" step={0.1} value={p.y} onChange={(e) => setPad(i, { y: parseFloat(e.target.value) || 0 })} /></label>
                <label className="mini-lbl">孔<input type="number" step={0.1} value={p.drill} onChange={(e) => setPad(i, { drill: parseFloat(e.target.value) || 0 })} /></label>
                <button className="icon-btn" disabled={pads.length <= 1} title="删除焊盘" onClick={(e) => { e.stopPropagation(); setPads((ps) => ps.filter((_, j) => j !== i)); setSel(null) }}>✕</button>
              </div>
            ))}
          </div>
        </div>
        {err && <div className="text-[12.5px] text-destructive" style={{ marginTop: 8 }}>{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" onClick={save}>保存到元件库</button>
        </div>
      </div>
    </div>
  )
}

export default function LibraryPanel({ onPick, activeId }: LibraryPanelProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState('all')
  const [customs, setCustoms] = useState<LibraryComponent[]>(() => loadCustom())
  const [modal, setModal] = useState(false)

  useEffect(() => {
    window.minihub.library
      .get()
      .then((list) => { if (Array.isArray(list)) { setCustoms(list as LibraryComponent[]); saveCustom(list as LibraryComponent[]) } })
      .catch(() => { /* 离线：先用本机缓存 */ })
  }, [])

  const all = useMemo(() => [...LIBRARY, ...customs], [customs])

  const items = useMemo(() => {
    let list = all
    if (cat !== 'all') list = list.filter((c) => c.category === cat)
    const q = query.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q)) ||
          c.id.includes(q)
      )
    }
    return list
  }, [query, cat, all])

  const addCustom = (c: LibraryComponent): void => {
    const next = [...customs, c]
    setCustoms(next)
    saveCustom(next)
    window.minihub.library.save(next).catch(() => { /* 云端失败时本机缓存仍在 */ })
    setModal(false)
  }

  return (
    <div className="panel library-panel">
      <div className="panel-title">元件库</div>
      <div className="library-controls">
        <input type="text" placeholder="搜索元件…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">全部分类</option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
          <option value="custom">自定义</option>
        </select>
      </div>
      <div className="library-controls" style={{ paddingTop: 0 }}>
        <button className="btn" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setModal(true)}>＋ 自定义元件</button>
      </div>
      <div className="library-list">
        {items.map((c) => (
          <button key={c.id} className={'lib-item' + (activeId === c.id ? ' active' : '')} onClick={() => onPick(c)}>
            <ComponentIcon comp={c} />
            <div className="lib-item-main">
              <div className="lib-item-head">
                <span className="lib-name">{c.name}</span>
                <span className="tag">{categoryName(c.category)}</span>
              </div>
              <div className="lib-sub">{c.footprint.name} · {c.params['封装'] ?? c.params['类型'] ?? ''}</div>
              <div className="lib-params">{Object.entries(c.params).map(([k, v]) => k + ' ' + v).join(' · ')}</div>
            </div>
          </button>
        ))}
        {items.length === 0 && <div className="lib-empty">没有匹配的元件</div>}
      </div>
      {modal && <CustomModal onSave={addCustom} onClose={() => setModal(false)} existingNames={customs.map((c) => c.name)} />}
    </div>
  )
}