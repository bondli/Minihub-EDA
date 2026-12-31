// 用途：元件库面板：搜索、分类、封装缩略 SVG；自定义元件编辑器（画布上自己画封装：放焊盘 / 拖拽 / 画丝印 / 数值微调）。
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { LIBRARY } from '@/library/catalog'
import { addCustomComponents, getCustomComponents, getProjectComponents, getProjectLibraryPid, isBoardDerivedComponent, refreshCustomComponents, refreshProjectLibrary, removeCustomComponents, removeProjectComponents, subscribeCustomComponents, subscribeProjectComponents } from '@/library/custom'
import { CATEGORIES, categoryName } from '@/library/schema'
import type { LibraryComponent, LibraryPadSpec } from '@/types/library'
import type { Point } from '@/types/pcb'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Plus, Minus, X, Trash2, Undo2, Search, PanelLeftClose, RefreshCw, UserPlus, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'

interface LibraryPanelProps {
  onPick: (c: LibraryComponent) => void
  activeId: string | null
  onCollapse?: () => void
  /** 右键「加入个人元件库」（传入元件 id） */
  onAddToPersonal?: (libId: string) => void
  /** 只读成员：不能删除项目元件库条目 */
  readOnly?: boolean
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

function PadShapeSelect({ value, onChange }: { value: PadRow['shape']; onChange: (v: PadRow['shape']) => void }): JSX.Element {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as PadRow['shape'])}>
      <SelectTrigger className='h-7 w-[84px] px-2 text-xs'><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value='rect'>矩形</SelectItem>
        <SelectItem value='circle'>圆形</SelectItem>
        <SelectItem value='oval'>椭圆</SelectItem>
      </SelectContent>
    </Select>
  )
}

function MiniNum({ label, value, onChange, className }: { label: string; value: number; onChange: (v: number) => void; className?: string }): JSX.Element {
  return (
    <label className='inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground'>
      {label}
      <Input
        type='number'
        step={0.1}
        value={value}
        className={cn('h-7 w-[56px] px-1.5 text-xs', className)}
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      />
    </label>
  )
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

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent
        className='sm:max-w-[920px]'
        onEscapeKeyDown={(e) => {
          if (draft.length > 0 || drawing || menu) {
            e.preventDefault()
            setDraft([])
            setDrawing(null)
            setMenu(null)
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>自定义元件（自己画封装）</DialogTitle>
          <DialogDescription>
            在画布上直接画：焊盘、直线、矩形、圆/椭圆、多边形、折线都能画。图形画在丝印层；保存后在元件库「自定义」里，拖到 PCB 上就是你的元件。滚轮可缩放；右键点焊盘或图形可删除；按 Esc 取消草稿。
          </DialogDescription>
        </DialogHeader>

        <div className='flex flex-wrap items-end gap-2.5'>
          <div className='grid min-w-[180px] flex-1 gap-1.5'>
            <Label htmlFor='custom-name'>名称</Label>
            <Input id='custom-name' value={name} placeholder='例如 我的传感器' onChange={(e) => setName(e.target.value)} />
          </div>
          <div className='grid w-[90px] gap-1.5'>
            <Label htmlFor='custom-prefix'>位号前缀</Label>
            <Input id='custom-prefix' value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </div>
          <div className='grid w-[120px] gap-1.5'>
            <Label htmlFor='custom-value'>默认值</Label>
            <Input id='custom-value' value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
        </div>

        <div className='flex flex-wrap items-center gap-2'>
          <span className='text-[11.5px] text-muted-foreground'>工具</span>
          <Tabs
            value={tool}
            onValueChange={(v) => {
              setTool(v as DrawTool)
              setDraft([])
              setDrawing(null)
            }}
          >
            <TabsList className='h-auto flex-wrap justify-start p-0.5'>
              <TabsTrigger value='select' className='h-6 px-2 text-xs'>选择/拖动</TabsTrigger>
              <TabsTrigger value='pad' className='h-6 px-2 text-xs'>放焊盘</TabsTrigger>
              <TabsTrigger value='line' className='h-6 px-2 text-xs'>直线</TabsTrigger>
              <TabsTrigger value='rect' className='h-6 px-2 text-xs'>矩形</TabsTrigger>
              <TabsTrigger value='circle' className='h-6 px-2 text-xs'>圆/椭圆</TabsTrigger>
              <TabsTrigger value='poly' className='h-6 px-2 text-xs'>多边形</TabsTrigger>
              <TabsTrigger value='silk' className='h-6 px-2 text-xs'>折线</TabsTrigger>
            </TabsList>
          </Tabs>
          {tool === 'pad' && (
            <>
              <PadShapeSelect value={newPad.shape} onChange={(shape) => setNewPad({ ...newPad, shape })} />
              <MiniNum label='宽' value={newPad.w} onChange={(w) => setNewPad({ ...newPad, w })} />
              <MiniNum label='高' value={newPad.h} onChange={(h) => setNewPad({ ...newPad, h })} />
              <MiniNum label='孔' value={newPad.drill} onChange={(drill) => setNewPad({ ...newPad, drill })} />
            </>
          )}
          {(tool === 'line' || tool === 'rect' || tool === 'circle') && <span className='text-[11.5px] text-muted-foreground'>按住左键从起点拖到终点</span>}
          {tool === 'poly' && <span className='text-[11.5px] text-muted-foreground'>逐点点击 · 双击/右键闭合多边形</span>}
          {tool === 'silk' && <span className='text-[11.5px] text-muted-foreground'>逐点点击 · 双击/右键结束一条折线</span>}
          <div className='flex-1' />
          <Button variant='outline' size='sm' disabled={shapes.length === 0 && draft.length === 0} title='撤销上一笔' onClick={undoShape}><Undo2 />撤销上一笔</Button>
          <Button variant='outline' size='sm' disabled={shapes.length === 0} title='清空所有图形' onClick={() => setShapes([])}><Trash2 />清空图形</Button>
          <Button variant='outline' size='icon' className='h-7 w-7' title='缩小' onClick={() => zoomBy(1 / 1.25)}><Minus /></Button>
          <span className='w-10 text-center text-[11.5px] text-muted-foreground'>{Math.round(zoom * 100)}%</span>
          <Button variant='outline' size='icon' className='h-7 w-7' title='放大' onClick={() => zoomBy(1.25)}><Plus /></Button>
        </div>

        <div className='relative'>
          <svg
            ref={svgRef}
            viewBox={(-W / 2) + ' ' + (-H / 2) + ' ' + W + ' ' + H}
            className='mt-2 block aspect-[3/2] w-full rounded-lg border border-border bg-[var(--bg-panel)]'
            style={{ cursor: tool === 'select' ? 'default' : 'crosshair', userSelect: 'none' }}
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
            <div className='absolute z-30 min-w-[140px] rounded-lg border border-border bg-popover p-1 shadow-xl animate-fade-in' style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
              <Button variant='ghost' size='sm' className='w-full justify-start' onClick={menuDelete}><Trash2 />{menu.kind === 'pad' ? '删除焊盘 #' + (menu.idx + 1) : '删除图形'}</Button>
              <Button variant='ghost' size='sm' className='w-full justify-start' onClick={() => setMenu(null)}><X />取消</Button>
            </div>
          )}
        </div>

        <div>
          <div className='mb-1.5 flex items-center justify-between'>
            <span className='text-[13px] font-medium'>焊盘（{pads.length}）· 数值微调</span>
            <Button variant='outline' size='sm' onClick={() => { const i = pads.length; setSel(i); setPads((ps) => [...ps, { shape: newPad.shape, w: newPad.w, h: newPad.h, x: 0, y: 0, drill: newPad.drill }]) }}><Plus />焊盘</Button>
          </div>
          <div className='max-h-[150px] space-y-1 overflow-y-auto'>
            {pads.map((p, i) => (
              <div
                key={i}
                className={cn('flex cursor-pointer flex-wrap items-center gap-2 rounded-md border px-2 py-1.5 transition-colors', sel === i ? 'border-primary bg-[color:var(--accent-soft)]' : 'border-transparent hover:bg-[color:var(--chip-bg)]')}
                onClick={() => setSel(i)}
              >
                <span className='w-7 text-xs text-muted-foreground'>#{i + 1}</span>
                <PadShapeSelect value={p.shape} onChange={(shape) => setPad(i, { shape })} />
                <MiniNum label='宽' value={p.w} onChange={(w) => setPad(i, { w })} />
                <MiniNum label='高' value={p.h} onChange={(h) => setPad(i, { h })} />
                <MiniNum label='X' value={p.x} onChange={(x) => setPad(i, { x })} />
                <MiniNum label='Y' value={p.y} onChange={(y) => setPad(i, { y })} />
                <MiniNum label='孔' value={p.drill} onChange={(drill) => setPad(i, { drill })} />
                <Button variant='ghost' size='icon' className='h-6 w-6' disabled={pads.length <= 1} title='删除焊盘' onClick={(e) => { e.stopPropagation(); setPads((ps) => ps.filter((_, j) => j !== i)); setSel(null) }}><X /></Button>
              </div>
            ))}
          </div>
        </div>

        {err && <Alert variant='destructive'>{err}</Alert>}

        <DialogFooter>
          <Button variant='outline' onClick={onClose}>取消</Button>
          <Button onClick={save}>保存到元件库</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type LibSource = 'builtin' | 'project' | 'personal'
const SOURCE_TABS: { id: 'all' | LibSource; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'builtin', label: '内置' },
  { id: 'project', label: '项目' },
  { id: 'personal', label: '个人' }
]

export default function LibraryPanel({ onPick, activeId, onCollapse, onAddToPersonal, readOnly = false }: LibraryPanelProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState('all')
  const [source, setSource] = useState<'all' | LibSource>('all')
  const [menu, setMenu] = useState<{ x: number; y: number; c: LibraryComponent; src: LibSource } | null>(null)
  const customs = useSyncExternalStore(subscribeCustomComponents, getCustomComponents)
  const projects = useSyncExternalStore(subscribeProjectComponents, getProjectComponents)
  const [modal, setModal] = useState(false)
  const [del, setDel] = useState<{ c: LibraryComponent; src: LibSource } | null>(null)
  const [delBusy, setDelBusy] = useState(false)
  const [delErr, setDelErr] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    void refreshCustomComponents()
  }, [])

  // 同 id 优先级：内置 > 项目 > 个人（与 findAnyComponent 一致）
  const all = useMemo(() => {
    const out: { c: LibraryComponent; src: LibSource }[] = []
    const seen = new Set<string>()
    for (const c of LIBRARY) { out.push({ c, src: 'builtin' }); seen.add(c.id) }
    for (const c of projects) if (!seen.has(c.id)) { out.push({ c, src: 'project' }); seen.add(c.id) }
    for (const c of customs) if (!seen.has(c.id)) { out.push({ c, src: 'personal' }); seen.add(c.id) }
    return out
  }, [projects, customs])

  const counts = useMemo<Record<LibSource, number>>(
    () => ({ builtin: LIBRARY.length, project: projects.length, personal: customs.length }),
    [projects, customs]
  )

  // 「全部」按内置 > 项目 > 个人去重展示；单独切到某个库时显示该库自己的全部条目（同一封装加入个人库后仍能在「个人」里看到）
  const sourceItems = useMemo<{ c: LibraryComponent; src: LibSource }[]>(() => {
    if (source === 'builtin') return LIBRARY.map((c) => ({ c, src: 'builtin' }))
    if (source === 'project') return projects.map((c) => ({ c, src: 'project' }))
    if (source === 'personal') return customs.map((c) => ({ c, src: 'personal' }))
    return all
  }, [source, all, projects, customs])

  const items = useMemo(() => {
    let list = sourceItems
    if (cat !== 'all') list = list.filter((it) => it.c.category === cat)
    const q = query.trim().toLowerCase()
    if (q) {
      list = list.filter(
        ({ c }) =>
          c.name.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q)) ||
          c.id.includes(q) ||
          c.footprint.name.toLowerCase().includes(q)
      )
    }
    return list
  }, [query, cat, sourceItems])

  const refreshLibs = (): void => {
    void refreshCustomComponents()
    const pid = getProjectLibraryPid()
    if (pid) void refreshProjectLibrary(pid)
  }

  const addCustom = (c: LibraryComponent): void => {
    void addCustomComponents([c])
    setModal(false)
  }

  const canDelete = (c: LibraryComponent, src: LibSource): boolean =>
    src === 'personal' || (src === 'project' && !isBoardDerivedComponent(c.id) && !readOnly)

  const askDelete = (c: LibraryComponent, src: LibSource): void => {
    setNotice('')
    setDelErr('')
    setDel({ c, src })
  }

  const confirmDelete = async (): Promise<void> => {
    if (!del) return
    const { c, src } = del
    setDelBusy(true)
    setDelErr('')
    if (src === 'personal') {
      const res = await removeCustomComponents([c.id])
      setDelBusy(false)
      setDel(null)
      setNotice(res.cloudOk ? '已从个人元件库删除「' + c.name + '」' : '已从本机个人元件库移除「' + c.name + '」，但未同步到账号：' + (res.error ?? '未知原因'))
      return
    }
    if (src === 'project') {
      const pid = getProjectLibraryPid()
      if (!pid) {
        setDelErr('当前没有打开的项目')
        setDelBusy(false)
        return
      }
      const res = await removeProjectComponents(pid, [c.id])
      setDelBusy(false)
      if (!res.ok) {
        setDelErr(res.error ?? '删除失败')
        return
      }
      setDel(null)
      setNotice('已从项目元件库删除「' + c.name + '」')
    }
  }

  return (
    <div className='flex h-full min-h-0 flex-1 flex-col'>
      <div className='flex h-9 shrink-0 items-center justify-between border-b border-border pl-3 pr-1.5 text-xs font-semibold text-muted-foreground'>
        <span>元件库</span>
        <div className='flex items-center gap-0.5'>
          <Button variant='ghost' size='icon' className='h-6 w-6 p-0 text-muted-foreground' title='刷新元件库（个人 + 项目）' aria-label='刷新元件库' onClick={refreshLibs}>
            <RefreshCw className='h-3 w-3' />
          </Button>
        {onCollapse && (
          <Button
            variant='ghost'
            size='icon'
            className='h-6 w-6 p-0 text-muted-foreground'
            title='收拢元件库'
            aria-label='收拢元件库'
            onClick={onCollapse}
          >
            <PanelLeftClose className='h-3.5 w-3.5' />
          </Button>
        )}
        </div>
      </div>
      <div className='flex gap-2 p-2.5 pb-2'>
        <div className='relative min-w-0 flex-1'>
          <Search className='pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground' />
          <Input className='pl-7' placeholder='搜索元件…' value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select value={cat} onValueChange={setCat}>
          <SelectTrigger className='w-[96px]'><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部分类</SelectItem>
            {CATEGORIES.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
            ))}
            <SelectItem value="custom">自定义</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className='flex items-center gap-1 px-2.5 pb-2'>
        {SOURCE_TABS.map((t) => (
          <button
            key={t.id}
            type='button'
            onClick={() => setSource(t.id)}
            className={cn(
              'flex-1 whitespace-nowrap rounded-md border px-1 py-1 text-[11px] transition-colors',
              source === t.id ? 'border-primary bg-[color:var(--accent-soft)] text-foreground' : 'border-border text-muted-foreground hover:text-foreground'
            )}
            title={t.id === 'all' ? '全部元件' : t.id === 'builtin' ? '软件内置元件' : t.id === 'project' ? '项目元件库：随项目保存，团队成员共用' : '个人元件库：跟着你的账号走' }
          >
            {t.label}
            {t.id !== 'all' && <span className='ml-1 tabular-nums opacity-70'>{counts[t.id]}</span>}
          </button>
        ))}
      </div>
      <div className='px-2.5 pb-2'>
        <Button variant='outline' size='sm' className='w-full' onClick={() => setModal(true)}><Plus />自定义元件（个人库）</Button>
      </div>
      <div className='flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-2.5 pb-2.5'>
        {items.map(({ c, src }) => {
          const derived = src === 'project' && isBoardDerivedComponent(c.id)
          const deletable = src !== 'builtin' && canDelete(c, src)
          return (
            <div
              key={c.id}
              className={cn(
                'group relative flex w-full items-stretch rounded-lg border transition-colors',
                activeId === c.id ? 'border-primary bg-[color:var(--accent-soft)]' : 'border-border bg-card hover:border-primary'
              )}
            >
              <button
                type='button'
                className='flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-2.5 text-left'
                onClick={() => onPick(c)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setMenu({ x: e.clientX, y: e.clientY, c, src })
                }}
              >
                <ComponentIcon comp={c} />
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center justify-between gap-1.5">
                    <span className="truncate text-[13px] font-semibold leading-tight">{c.name}</span>
                    <span className='flex shrink-0 items-center gap-1 pr-0.5 group-hover:pr-5'>
                      {src === 'project' && (
                        <Badge className='shrink-0 px-1.5 py-0 text-[10px]' title={derived ? '板上已放置的元件，自动归入项目元件库（团队成员共用）' : '项目元件库：团队成员共用'}>
                          {derived ? '项目·在用' : '项目'}
                        </Badge>
                      )}
                      {src === 'personal' && <Badge variant='secondary' className='shrink-0 px-1.5 py-0 text-[10px]' title='个人元件库：仅你的账号可见'>个人</Badge>}
                      <Badge variant='outline' className='shrink-0 px-1.5 py-0 text-[10px] font-normal'>{categoryName(c.category)}</Badge>
                    </span>
                  </div>
                  <div className="text-[11.5px] text-muted-foreground">{c.footprint.name} · {c.params['封装'] ?? c.params['类型'] ?? ''}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{Object.entries(c.params).map(([k, v]) => k + ' ' + v).join(' · ')}</div>
                </div>
              </button>
              {deletable && (
                <button
                  type='button'
                  className='absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-card/95 text-muted-foreground opacity-0 shadow-sm transition-colors hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100'
                  title={src === 'project' ? '从项目元件库删除' : '从个人元件库删除'}
                  aria-label={src === 'project' ? '从项目元件库删除' : '从个人元件库删除'}
                  onClick={(e) => {
                    e.stopPropagation()
                    askDelete(c, src)
                  }}
                >
                  <Trash2 className='h-3.5 w-3.5' />
                </button>
              )}
            </div>
          )
        })}
        {items.length === 0 && (
          <div className="py-5 text-center text-xs text-muted-foreground">
            {source === 'project' && projects.length === 0
              ? '这个项目还没有元件：板上已放置的非内置元件会自动归入这里，导入 Gerber 反推出的封装也会放在这里'
              : '没有匹配的元件'}
          </div>
        )}
      </div>
      {notice && <div className='border-t border-border px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground'>{notice}</div>}
      <div className='border-t border-border px-2.5 py-1.5 text-[11px] text-muted-foreground'>右键可加入个人库 / 删除自定义条目</div>
      {menu && (
        <>
          <div className='fixed inset-0 z-40' onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null) }} />
          <div className='fixed z-50 min-w-[180px] rounded-lg border border-border bg-popover p-1 shadow-xl animate-fade-in' style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
            <div className='px-2.5 pb-1 pt-1.5 text-[11px] text-muted-foreground'>
              {menu.c.name} · {menu.src === 'builtin' ? '内置' : menu.src === 'project' ? '项目元件库' : '个人元件库'}
            </div>
            <Button
              variant='ghost'
              size='sm'
              className='w-full justify-start gap-1.5'
              onClick={() => {
                const id = menu.c.id
                setMenu(null)
                onAddToPersonal?.(id)
              }}
            >
              <UserPlus className='h-3.5 w-3.5' />加入个人元件库
            </Button>
            {menu.src !== 'builtin' && canDelete(menu.c, menu.src) && (
              <Button
                variant='ghost'
                size='sm'
                className='w-full justify-start gap-1.5 text-destructive hover:text-destructive'
                onClick={() => {
                  const c = menu.c
                  const s = menu.src
                  setMenu(null)
                  askDelete(c, s)
                }}
              >
                <Trash2 className='h-3.5 w-3.5' />{menu.src === 'project' ? '从项目元件库删除' : '从个人元件库删除'}
              </Button>
            )}
            {menu.src === 'project' && isBoardDerivedComponent(menu.c.id) && (
              <div className='max-w-[230px] px-2.5 pb-1.5 pt-0.5 text-[11px] leading-snug text-muted-foreground'>
                来自板上已放置的元件，随项目自动归入项目元件库（团队共用）；把板上对应元件全部移除后自动消失。
              </div>
            )}
            {menu.src === 'project' && !isBoardDerivedComponent(menu.c.id) && readOnly && (
              <div className='max-w-[230px] px-2.5 pb-1.5 pt-0.5 text-[11px] leading-snug text-muted-foreground'>
                你是只读成员，不能删除项目元件库条目。
              </div>
            )}
            <Button variant='ghost' size='sm' className='w-full justify-start gap-1.5' onClick={() => setMenu(null)}>
              <X className='h-3.5 w-3.5' />取消
            </Button>
          </div>
        </>
      )}
      {modal && <CustomModal onSave={addCustom} onClose={() => setModal(false)} existingNames={customs.map((c) => c.name)} />}
      <Dialog open={!!del} onOpenChange={(o) => { if (!o && !delBusy) { setDel(null); setDelErr('') } }}>
        <DialogContent className='sm:max-w-[440px]'>
          <DialogHeader>
            <DialogTitle>{del?.src === 'project' ? '从项目元件库删除' : '从个人元件库删除'}</DialogTitle>
            <DialogDescription>
              {del?.src === 'project'
                ? '确定从本项目的项目元件库删除「' + (del?.c.name ?? '') + '」吗？团队成员将不再在项目元件库中看到它，板上已放置的元件不受影响。'
                : '确定从你的个人元件库删除「' + (del?.c.name ?? '') + '」吗？会同时从账号云端和本机缓存移除，其它项目里已放置的元件不受影响。'}
            </DialogDescription>
          </DialogHeader>
          {delErr && (
            <Alert variant='warning'>
              <AlertTriangle />
              <span>{delErr}</span>
            </Alert>
          )}
          <DialogFooter>
            <Button variant='outline' disabled={delBusy} onClick={() => { setDel(null); setDelErr('') }}>取消</Button>
            <Button variant='destructive' disabled={delBusy} onClick={() => void confirmDelete()}>{delBusy ? '删除中…' : '确认删除'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
