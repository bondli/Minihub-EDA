// 用途：项目推荐（广场）：GitHub 风格列表 + 搜索；发布自己的项目（选本机项目、说明、标签、可选 Gerber）；详情（可点开的项目预览框 + 说明 + Gerber 文件查看）。
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { PcbDocument, Pad } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import { findSymbol } from '@/sch/symbols'
import type { ProjectSummary, ShowcaseAuthor, ShowcaseDetail, ShowcaseItem, ShowcasePreview, ShowcaseUserProfile } from '@/types/ipc'
import { layersOf, layerColor, layerLabel } from '@/types/layers'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Alert } from '@/components/ui/alert'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Compass, Plus, Search, ArrowLeft, Upload, FileText, Trash2, X, Eye, CircleUser, Lock, Download, AlertTriangle, UserPlus, UserCheck, Users } from 'lucide-react'
import { cn } from '@/lib/utils'

function fmtDate(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function Avatar({ name, size = 36 }: { name: string; size?: number }): JSX.Element {
  return (
    <span className='flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--accent)] to-[#14b8a6] font-bold text-white' style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

function boundsOf(doc: PcbDocument): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const add = (x: number, y: number): void => {
    if (!isFinite(x) || !isFinite(y)) return
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  for (const poly of doc.outline ?? []) for (const p of poly) add(p.x, p.y)
  for (const f of doc.footprints ?? []) {
    add(f.x, f.y)
    for (const pad of f.pads ?? []) add(f.x + pad.x, f.y + pad.y)
  }
  for (const tr of doc.traces ?? []) for (const p of tr.points ?? []) add(p.x, p.y)
  for (const v of doc.vias ?? []) add(v.x, v.y)
  for (const l of layersOf(doc)) {
    for (const r of doc.copper[l] ?? []) {
      if (!r.points || r.points.length === 0) continue
      if (r.shape === 'polygon' || r.shape === 'trace') {
        for (const p of r.points) add(p.x, p.y)
      } else {
        const rad = Math.max(r.w ?? 0, r.h ?? r.w ?? 0) / 2
        for (const p of r.points) {
          add(p.x - rad, p.y - rad)
          add(p.x + rad, p.y + rad)
        }
      }
    }
  }
  for (const d of doc.drills ?? []) add(d.x, d.y)
  if (!isFinite(minX)) return null
  return { minX, minY, maxX, maxY }
}

function PadSvg({ pad, fx, fy }: { pad: Pad; fx: number; fy: number }): JSX.Element {
  const x = fx + pad.x
  const y = fy + pad.y
  const w = Math.max(pad.w, 0.05)
  const h = Math.max(pad.h, 0.05)
  const fill = '#d9b16c'
  const drill = pad.drill && pad.drill > 0 ? <circle cx={x} cy={y} r={Math.min(pad.drill, Math.min(w, h) * 0.9) / 2} fill='#0b1622' /> : null
  if (pad.shape === 'circle') return <g><circle cx={x} cy={y} r={Math.min(w, h) / 2} fill={fill} />{drill}</g>
  if (pad.shape === 'oval') return <g><rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={Math.min(w, h) / 2} fill={fill} />{drill}</g>
  return <g><rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={Math.min(w, h) * 0.12} fill={fill} />{drill}</g>
}

// 整板 PCB 渲染（SVG）：板框、走线、焊盘、过孔、丝印、位号。用于详情页的「项目框」和大图查看。
interface BoardViewOptions {
  layer: string
  outline: boolean
  traces: boolean
  pads: boolean
  vias: boolean
  silk: boolean
  labels: boolean
}

const DEFAULT_VIEW: BoardViewOptions = { layer: 'all', outline: true, traces: true, pads: true, vias: true, silk: true, labels: true }

// 全屏只读查看层：铺满整个窗口（顶部一条工具栏 + 内容填满剩余区域），Esc 关闭。
function FullscreenOverlay({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }): JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className='fixed inset-0 z-[100] flex flex-col bg-[#070d16]' role='dialog' aria-modal='true'>
      <div className='flex h-11 shrink-0 items-center gap-2 border-b border-white/10 bg-[#0b1420] px-4 text-white'>
        <span className='min-w-0 flex-1 truncate text-[13px] font-medium'>{title}</span>
        <span className='hidden shrink-0 text-[11px] text-white/50 sm:inline'>全屏模式</span>
        <Button size='sm' variant='ghost' className='h-7 shrink-0 px-2.5 text-xs text-white hover:bg-white/10 hover:text-white' onClick={onClose}>退出全屏 (Esc)</Button>
      </div>
      <div className='relative min-h-0 flex-1 overflow-hidden'>{children}</div>
    </div>
  )
}

function BoardSvg({ doc, className, view }: { doc: PcbDocument; className?: string; view?: BoardViewOptions }): JSX.Element {
  const uid = useId().replace(/:/g, '')
  const vw = view ?? DEFAULT_VIEW
  const b = boundsOf(doc)
  if (!b) return <div className='flex h-full w-full items-center justify-center text-xs text-muted-foreground'>空板（没有图形）</div>
  const bw = Math.max(b.maxX - b.minX, 1)
  const bh = Math.max(b.maxY - b.minY, 1)
  const maxDim = Math.max(bw, bh)
  const stack = layersOf(doc)
  const pad = maxDim * 0.06 + 0.3
  const vb = (b.minX - pad) + ' ' + (b.minY - pad) + ' ' + (bw + pad * 2) + ' ' + (bh + pad * 2)
  const first = (doc.outline ?? []).find((poly) => poly.length >= 3)
  return (
    <svg viewBox={vb} preserveAspectRatio='xMidYMid meet' className={className ?? 'h-full w-full'}>
      <defs>
        <linearGradient id={'sbg-' + uid} x1='0' y1='0' x2='1' y2='1'>
          <stop offset='0' stopColor='#15263f' />
          <stop offset='0.55' stopColor='#0c1728' />
          <stop offset='1' stopColor='#091320' />
        </linearGradient>
        <linearGradient id={'sbd-' + uid} x1='0' y1='0' x2='1' y2='1'>
          <stop offset='0' stopColor='#1a3950' />
          <stop offset='1' stopColor='#0d2133' />
        </linearGradient>
      </defs>
      <rect x={b.minX - pad} y={b.minY - pad} width={bw + pad * 2} height={bh + pad * 2} fill={'url(#sbg-' + uid + ')'} />
      {vw.outline && first && <polygon points={first.map((p) => p.x + ',' + p.y).join(' ')} fill={'url(#sbd-' + uid + ')'} stroke='#9db2d0' strokeOpacity={0.6} strokeWidth={1.2} vectorEffect='non-scaling-stroke' />}
      {vw.outline && (doc.outline ?? []).slice(1).map((poly, i) => <polygon key={'o' + i} points={poly.map((p) => p.x + ',' + p.y).join(' ')} fill='none' stroke='#9db2d0' strokeOpacity={0.5} strokeWidth={1.2} vectorEffect='non-scaling-stroke' />)}
      {(doc.traces ?? []).filter((tr) => vw.traces && (vw.layer === 'all' || tr.layer === vw.layer)).map((tr, i) => (
        <polyline key={'t' + i} points={tr.points.map((p) => p.x + ',' + p.y).join(' ')} fill='none' stroke={tr.layer === 'top' ? '#f0a070' : tr.layer === 'bottom' ? '#7aa2ff' : layerColor(tr.layer)} strokeOpacity={0.92} strokeWidth={Math.max(tr.width, maxDim * 0.007)} strokeLinecap='round' strokeLinejoin='round' />
      ))}
      {stack.filter((l) => vw.layer === 'all' || vw.layer === l).map((l) => {
        const color = l === 'top' ? '#f0a070' : l === 'bottom' ? '#7aa2ff' : layerColor(l)
        return (doc.copper[l] ?? []).filter((r) => vw.traces).map((r, i) => {
          if (r.shape === 'trace') {
            return <polyline key={'cr' + l + i} points={r.points.map((p) => p.x + ',' + p.y).join(' ')} fill='none' stroke={color} strokeOpacity={0.92} strokeWidth={Math.max(r.width ?? r.w ?? 0.2, maxDim * 0.007)} strokeLinecap='round' strokeLinejoin='round' />
          }
          if (r.shape === 'polygon') {
            if (r.points.length < 3) return null
            return <polygon key={'cr' + l + i} points={r.points.map((p) => p.x + ',' + p.y).join(' ')} fill={color} fillOpacity={0.85} stroke='none' />
          }
          const p0 = r.points[0]
          if (!p0) return null
          const w = Math.max(r.w ?? 0.4, 0.05)
          const h = Math.max(r.h ?? r.w ?? 0.4, 0.05)
          if (r.shape === 'circle') return <circle key={'cr' + l + i} cx={p0.x} cy={p0.y} r={w / 2} fill={color} fillOpacity={0.92} />
          if (r.shape === 'oval') return <ellipse key={'cr' + l + i} cx={p0.x} cy={p0.y} rx={w / 2} ry={h / 2} fill={color} fillOpacity={0.92} />
          return <rect key={'cr' + l + i} x={p0.x - w / 2} y={p0.y - h / 2} width={w} height={h} fill={color} fillOpacity={0.92} />
        })
      })}
      {(doc.footprints ?? []).map((fp) => (
        <g key={fp.id} transform={'rotate(' + (fp.rotation || 0) + ' ' + fp.x + ' ' + fp.y + ')'}>
          {(vw.silk ? fp.silkscreen ?? [] : []).map((s, si) => <polyline key={si} points={(s.points ?? []).map((p) => (fp.x + p.x) + ',' + (fp.y + p.y)).join(' ')} fill='none' stroke='#c9d6e5' strokeOpacity={0.45} strokeWidth={1} vectorEffect='non-scaling-stroke' />)}
          {(vw.pads ? fp.pads ?? [] : []).map((pd) => <PadSvg key={pd.id} pad={pd} fx={fp.x} fy={fp.y} />)}
        </g>
      ))}
      {vw.vias && (doc.vias ?? []).map((v) => (
        <g key={v.id}>
          <circle cx={v.x} cy={v.y} r={Math.max(v.diameter, 0.3) / 2} fill='#d8b26a' />
          <circle cx={v.x} cy={v.y} r={Math.max(v.drill, 0.1) / 2} fill='#0b1622' />
        </g>
      ))}
      {vw.vias && (doc.drills ?? []).map((d, i) => (
        <circle key={'dr' + i} cx={d.x} cy={d.y} r={Math.max(d.diameter, 0.15) / 2} fill='#0b1622' stroke='#8a93a0' strokeWidth={Math.max(d.diameter * 0.12, 0.02)} />
      ))}
      {vw.labels && (doc.footprints ?? []).map((fp) => (
        <text key={'lbl' + fp.id} x={fp.x} y={fp.y} fontSize={maxDim * 0.036} textAnchor='middle' dominantBaseline='middle' fill='#e6eefa' style={{ pointerEvents: 'none' }}>{fp.ref}</text>
      ))}
    </svg>
  )
}

// 原理图只读渲染（SVG）：元件符号（框体 + 引脚 + 位号/型号）、导线、网络标签。用于广场详情里的原理图预览与大图观看。
function SchSvg({ sch }: { sch: SchDocument }): JSX.Element {
  const comps = sch.components ?? []
  const wires = sch.wires ?? []
  const labels = sch.labels ?? []
  if (comps.length + wires.length + labels.length === 0) {
    return <div className='flex h-full items-center justify-center text-xs text-muted-foreground'>没有可显示的原理图</div>
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const add = (x: number, y: number): void => {
    if (!isFinite(x) || !isFinite(y)) return
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  for (const c of comps) {
    const def = findSymbol(c.kind)
    const r = Math.max(def?.width ?? 8, def?.height ?? 4) / 2 + 8
    add(c.x - r, c.y - r)
    add(c.x + r, c.y + r)
  }
  for (const w of wires) for (const p of w.points ?? []) add(p.x, p.y)
  for (const l of labels) add(l.x, l.y)
  if (!isFinite(minX)) return <div className='flex h-full items-center justify-center text-xs text-muted-foreground'>没有可显示的原理图</div>
  const bw = Math.max(maxX - minX, 4)
  const bh = Math.max(maxY - minY, 4)
  const maxDim = Math.max(bw, bh)
  const pad = maxDim * 0.08 + 2
  const vb = (minX - pad) + ' ' + (minY - pad) + ' ' + (bw + pad * 2) + ' ' + (bh + pad * 2)
  const fs = maxDim * 0.03 + 0.8
  const sw = Math.max(maxDim * 0.005, 0.22)
  return (
    <svg viewBox={vb} preserveAspectRatio='xMidYMid meet' className='h-full w-full'>
      {wires.map((w) => (
        <polyline key={w.id} points={(w.points ?? []).map((p) => p.x + ',' + p.y).join(' ')} fill='none' stroke='#63d68f' strokeWidth={sw} strokeLinecap='round' strokeLinejoin='round' />
      ))}
      {comps.map((c) => {
        const def = findSymbol(c.kind)
        const w = def?.width ?? 8
        const h = def?.height ?? 4
        return (
          <g key={c.id} transform={'translate(' + c.x + ' ' + c.y + ') rotate(' + (c.rotation || 0) + ')'}>
            <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={0.4} fill='#141b26' stroke='#c9d4e2' strokeWidth={sw} />
            {(c.pins ?? []).map((p) => {
              const horizontal = Math.abs(p.x) >= Math.abs(p.y)
              const ex = horizontal ? Math.sign(p.x || 1) * (w / 2) : 0
              const ey = horizontal ? 0 : Math.sign(p.y || 1) * (h / 2)
              return (
                <g key={p.id}>
                  <line x1={p.x} y1={p.y} x2={ex} y2={ey} stroke='#9aa7b8' strokeWidth={sw} />
                  <circle cx={p.x} cy={p.y} r={Math.max(maxDim * 0.006, 0.3)} fill='#9aa7b8' />
                </g>
              )
            })}
            <text x={0} y={-h / 2 - 1.2} fontSize={fs} textAnchor='middle' fill='#e6eefa'>{c.ref}</text>
            <text x={0} y={h / 2 + fs * 1.3} fontSize={fs * 0.9} textAnchor='middle' fill='#8fa0b8'>{c.value}</text>
          </g>
        )
      })}
      {labels.map((l) => (
        <text key={l.id} x={l.x} y={l.y} fontSize={fs} fill='#9fb2c8'>{l.text}</text>
      ))}
    </svg>
  )
}

function ThumbSvg({ preview }: { preview: ShowcasePreview }): JSX.Element {
  const uid = useId().replace(/:/g, '')
  const pts: number[][] = []
  for (const poly of preview.outline) for (const p of poly) pts.push(p)
  for (const p of preview.parts) pts.push(p)
  if (pts.length === 0) return <div className='flex h-[84px] w-[128px] shrink-0 items-center justify-center rounded-lg border border-border bg-[#0c1522] text-[10px] text-muted-foreground'>空板</div>
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    if (p[0] < minX) minX = p[0]
    if (p[0] > maxX) maxX = p[0]
    if (p[1] < minY) minY = p[1]
    if (p[1] > maxY) maxY = p[1]
  }
  const bw = Math.max(maxX - minX, 1)
  const bh = Math.max(maxY - minY, 1)
  const maxDim = Math.max(bw, bh)
  const pad = maxDim * 0.1 + 0.3
  const vb = (minX - pad) + ' ' + (minY - pad) + ' ' + (bw + pad * 2) + ' ' + (bh + pad * 2)
  const chip = maxDim * 0.062
  const first = preview.outline.find((poly) => poly.length >= 3)
  return (
    <div className='h-[84px] w-[128px] shrink-0 overflow-hidden rounded-lg border border-border bg-[#0c1522]'>
      <svg viewBox={vb} preserveAspectRatio='xMidYMid meet' className='h-full w-full'>
        <defs>
          <linearGradient id={'tbg-' + uid} x1='0' y1='0' x2='1' y2='1'><stop offset='0' stopColor='#15263f' /><stop offset='1' stopColor='#091320' /></linearGradient>
          <linearGradient id={'tbd-' + uid} x1='0' y1='0' x2='1' y2='1'><stop offset='0' stopColor='#1a3950' /><stop offset='1' stopColor='#0d2133' /></linearGradient>
        </defs>
        <rect x={minX - pad} y={minY - pad} width={bw + pad * 2} height={bh + pad * 2} fill={'url(#tbg-' + uid + ')'} />
        {first && <polygon points={first.map((p) => p[0] + ',' + p[1]).join(' ')} fill={'url(#tbd-' + uid + ')'} stroke='#9db2d0' strokeOpacity={0.55} strokeWidth={1.2} vectorEffect='non-scaling-stroke' />}
        {preview.outline.slice(1).map((poly, i) => <polygon key={'o' + i} points={poly.map((p) => p[0] + ',' + p[1]).join(' ')} fill='none' stroke='#9db2d0' strokeOpacity={0.5} strokeWidth={1.2} vectorEffect='non-scaling-stroke' />)}
        {preview.parts.map((p, i) => <rect key={'p' + i} x={p[0] - chip * 0.6} y={p[1] - chip * 0.42} width={chip * 1.2} height={chip * 0.84} rx={chip * 0.2} fill='#0c1522' stroke='#a8b8cc' strokeOpacity={0.65} strokeWidth={1.1} vectorEffect='non-scaling-stroke' />)}
      </svg>
    </div>
  )
}

type FollowChangeResult = { following: boolean; followers: number } | null

function ShowcaseCard({
  p,
  onOpen,
  onOpenUser,
  onToggleFollow,
  followBusy
}: {
  p: ShowcaseItem
  onOpen: () => void
  onOpenUser?: (userId: number) => void
  onToggleFollow: (userId: number, currentlyFollowing: boolean) => Promise<FollowChangeResult>
  followBusy: number | null
}): JSX.Element {
  return (
    <Card className='group cursor-pointer p-0 transition-all duration-200 hover:border-primary hover:shadow-lg' onClick={onOpen}>
      <div className='flex items-start gap-3 px-4 py-3.5'>
        {onOpenUser ? (
          <button
            type='button'
            title={p.mine ? '查看我发布的项目' : '查看 ' + p.author + ' 的全部项目'}
            aria-label={'查看 ' + p.author + ' 的全部项目'}
            className='shrink-0 cursor-pointer rounded-full border-0 bg-transparent p-0 transition hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            onClick={(e) => {
              e.stopPropagation()
              onOpenUser(p.authorId)
            }}
          >
            <Avatar name={p.author} size={36} />
          </button>
        ) : (
          <Avatar name={p.author} size={36} />
        )}
        <div className='min-w-0 flex-1'>
          <div className='flex flex-wrap items-center gap-2'>
            <span className='truncate text-[15px] font-semibold leading-tight'>
              <span className='font-normal text-muted-foreground'>{p.author} / </span>
              <span className='text-primary group-hover:underline'>{p.name}</span>
            </span>
            {p.mine && <Badge variant='secondary' className='font-normal'>我的</Badge>}
          </div>
          {p.description && <p className='mt-1 line-clamp-2 whitespace-pre-wrap text-[13px] text-muted-foreground'>{p.description}</p>}
          {p.tags.length > 0 && (
            <div className='mt-2 flex flex-wrap gap-1.5'>
              {p.tags.map((t) => <Badge key={t} variant='secondary' className='font-normal text-primary'>{t}</Badge>)}
            </div>
          )}
          <div className='mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground'>
            <span className='flex items-center gap-1'><CircleUser className='h-3.5 w-3.5' />{p.author}</span>
            <span className='flex items-center gap-1'><FileText className='h-3.5 w-3.5' />{p.gerberCount} 个 Gerber</span>
            <span>更新于 {fmtDate(p.updatedAt)}</span>
          </div>
        </div>
        {(p.preview || !p.mine) && (
          <div className='flex shrink-0 flex-col items-end gap-2'>
            {p.preview && <ThumbSvg preview={p.preview} />}
            {!p.mine && (
              <Button
                variant={p.following ? 'outline' : 'secondary'}
                size='sm'
                className={cn('h-7 px-2 text-xs', p.following && 'text-muted-foreground')}
                disabled={followBusy === p.authorId}
                title={p.following ? '取消关注 ' + p.author : '关注 ' + p.author}
                onClick={(e) => {
                  e.stopPropagation()
                  void onToggleFollow(p.authorId, p.following)
                }}
              >
                {p.following ? <UserCheck className='h-3.5 w-3.5' /> : <UserPlus className='h-3.5 w-3.5' />}
                {followBusy === p.authorId ? '…' : p.following ? '已关注' : '关注'}
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

function PublishDialog({ onClose, onPublished }: { onClose: () => void; onPublished: (id: number) => void }): JSX.Element {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [projectId, setProjectId] = useState('')
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [tags, setTags] = useState('')
  const [gerbers, setGerbers] = useState<{ name: string; content: string }[]>([])
  const [allowDownload, setAllowDownload] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    window.minihub.projects
      .list()
      .then((ps) => {
        setProjects(ps)
        if (ps.length === 1) {
          setProjectId(ps[0].id)
          setName(ps[0].name)
        }
      })
      .catch(() => {
        /* ignore */
      })
  }, [])

  const chooseProject = (id: string): void => {
    setProjectId(id)
    const p = projects.find((x) => x.id === id)
    if (p && !name.trim()) setName(p.name)
  }

  const pickGerbers = async (): Promise<void> => {
    try {
      const files = await window.minihub.dialog.openFiles()
      if (!files.length) return
      const total = files.reduce((s, f) => s + f.content.length, 0)
      if (total > 8 * 1024 * 1024) {
        setError('Gerber 总大小不能超过 8MB')
        return
      }
      setGerbers((prev) => {
        const map = new Map<string, { name: string; content: string }>()
        for (const g of prev) map.set(g.name, g)
        for (const f of files) map.set(f.name, f)
        return [...map.values()]
      })
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const publish = async (): Promise<void> => {
    const pid = projectId.trim()
    const n = name.trim()
    if (!pid) { setError('请先选择要发布的本机项目'); return }
    if (!n) { setError('请填写项目名称'); return }
    setBusy(true)
    setError('')
    try {
      const doc = (await window.minihub.projects.load(pid)) as unknown as PcbDocument
      let sch: SchDocument | null = null
      try { sch = (await window.minihub.projects.loadSch(pid)) as unknown as SchDocument } catch { sch = null }
      const hasSch = !!sch && ((sch.components?.length ?? 0) + (sch.wires?.length ?? 0) + (sch.labels?.length ?? 0)) > 0
      const round = (v: number): number => Math.round(v * 100) / 100
      const preview: ShowcasePreview = {
        outline: (doc.outline ?? []).map((poly) => poly.map((p) => [round(p.x), round(p.y)])),
        parts: (doc.footprints ?? []).map((f) => [round(f.x), round(f.y)])
      }
      const r = await window.minihub.showcase.publish({ name: n, description: desc.trim(), tags: tags.trim(), doc, sch: hasSch ? sch : undefined, preview, gerbers, allowDownload })
      onPublished(r.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className='max-h-[92vh] overflow-y-auto sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>发布项目到推荐</DialogTitle>
        </DialogHeader>
        <div className='grid gap-4'>
          <div className='grid gap-1.5'>
            <Label>选择我的项目</Label>
            {projects.length === 0 ? (
              <div className='text-xs text-muted-foreground'>还没有项目，先在首页创建或导入一个。</div>
            ) : (
              <Select value={projectId} onValueChange={chooseProject}>
                <SelectTrigger><SelectValue placeholder='选择要发布的项目…' /></SelectTrigger>
                <SelectContent>
                  {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <p className='text-[11.5px] text-muted-foreground'>会发布该项目当前的板子数据（只读快照），别人可以查看和下载 Gerber。</p>
          </div>
          <div className='grid gap-1.5'>
            <Label htmlFor='pub-name'>项目名称</Label>
            <Input id='pub-name' value={name} placeholder='例如：风扇无级调速板' onChange={(e) => setName(e.target.value)} />
          </div>
          <div className='grid gap-1.5'>
            <Label htmlFor='pub-desc'>说明</Label>
            <Textarea id='pub-desc' rows={3} className='min-h-[76px]' value={desc} placeholder='功能、原理、元件、使用方式…' onChange={(e) => setDesc(e.target.value)} />
          </div>
          <div className='grid gap-1.5'>
            <Label htmlFor='pub-tags'>标签（逗号分隔，可选）</Label>
            <Input id='pub-tags' value={tags} placeholder='电源, 电机驱动, 新手友好' onChange={(e) => setTags(e.target.value)} />
          </div>
          <label className='flex cursor-pointer select-none items-center gap-2 text-[13px]'>
            <input type='checkbox' className='h-4 w-4 accent-[var(--accent)]' checked={allowDownload} onChange={(e) => setAllowDownload(e.target.checked)} />
            允许他人下载 Gerber 文件
          </label>
          <div className='grid gap-1.5'>
            <Label>Gerber 文件（可选）</Label>
            <div className='flex flex-wrap items-center gap-1.5'>
              <Button variant='outline' size='sm' onClick={() => void pickGerbers()}><Upload />选择 Gerber 文件…</Button>
              {gerbers.map((g) => (
                <Badge key={g.name} variant='secondary' className='max-w-[220px] gap-1 truncate font-normal'>
                  <FileText className='h-3 w-3 shrink-0' />{g.name}
                  <Button variant='ghost' size='icon' className='ml-0.5 h-4 w-4 p-0 hover:text-destructive [&_svg]:h-3 [&_svg]:w-3' title='移除' onClick={() => setGerbers((prev) => prev.filter((x) => x.name !== g.name))}><X /></Button>
                </Badge>
              ))}
            </div>
            <p className='text-[11.5px] text-muted-foreground'>支持 Gerber / 钻孔文件 / ZIP 压缩包（ZIP 会自动解包）；可不传。</p>
          </div>
          {error && <Alert variant='destructive'><AlertTriangle /><span>{error}</span></Alert>}
        </div>
        <DialogFooter>
          <Button variant='outline' disabled={busy} onClick={onClose}>取消</Button>
          <Button disabled={busy} onClick={() => void publish()}>{busy ? '发布中…' : '发布'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DetailView({
  id,
  onBack,
  onRemoved,
  onOpenUser,
  onToggleFollow,
  followBusy,
  backLabel = '返回推荐列表'
}: {
  id: number
  onBack: () => void
  onRemoved: () => void
  onOpenUser: (userId: number) => void
  onToggleFollow: (userId: number, currentlyFollowing: boolean) => Promise<FollowChangeResult>
  followBusy: number | null
  backLabel?: string
}): JSX.Element {
  const [d, setD] = useState<ShowcaseDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [viewer, setViewer] = useState(false)
  const [gerber, setGerber] = useState<{ id: number; name: string; content: string } | null>(null)
  const [note, setNote] = useState('')
  const [busyGerber, setBusyGerber] = useState<number | null>(null)
  const [viewOpt, setViewOpt] = useState<BoardViewOptions>(DEFAULT_VIEW)
  const [schViewer, setSchViewer] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const toggleLayerOpt = (k: 'outline' | 'traces' | 'pads' | 'vias' | 'silk' | 'labels'): void => setViewOpt((v) => ({ ...v, [k]: !v[k] }))
  const docStack = layersOf(d && d.doc ? (d.doc as unknown as PcbDocument) : null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setErr('')
    window.minihub.showcase
      .get(id)
      .then((r) => { if (!cancelled) setD(r) })
      .catch((e: unknown) => { if (!cancelled) setErr(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [id])

  const downloadAll = async (): Promise<void> => {
    setNote('')
    try {
      const r = await window.minihub.showcase.downloadAll(id)
      if (r.saved) {
        setNote('已保存 ZIP（' + (r.count ?? 0) + ' 个 Gerber）到 ' + (r.path ?? '') + (r.error ? '（' + r.error + '）' : ''))
        if (r.error && !(r.count && r.count > 0)) setErr('保存失败：' + r.error + '。请换一个可写的文件夹再试')
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  const downloadGerber = async (gid: number): Promise<void> => {
    setNote('')
    try {
      const r = await window.minihub.showcase.download(id, gid)
      if (r.saved) setNote('已保存到 ' + (r.path ?? ''))
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  const openGerber = async (gid: number): Promise<void> => {
    if (d && !d.allowDownload && !d.mine) {
      setErr('作者未允许下载该项目的 Gerber')
      return
    }
    setBusyGerber(gid)
    try {
      const g = await window.minihub.showcase.gerber(id, gid)
      setGerber({ id: gid, name: g.name, content: g.content })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyGerber(null)
    }
  }

  const remove = async (): Promise<void> => {
    setRemoveOpen(false)
    try {
      await window.minihub.showcase.remove(id)
      onRemoved()
      onBack()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  const toggleFollow = async (): Promise<void> => {
    if (!d) return
    const r = await onToggleFollow(d.authorId, d.following)
    if (r) setD((prev) => (prev ? { ...prev, following: r.following } : prev))
  }

  const doc = d && d.doc ? (d.doc as unknown as PcbDocument) : null
  const sch = d && d.sch ? (d.sch as unknown as SchDocument) : null
  const hasSch = !!sch && ((sch.components?.length ?? 0) + (sch.wires?.length ?? 0) + (sch.labels?.length ?? 0)) > 0

  return (
    <div>
      <Button variant='ghost' size='sm' className='-ml-2 mb-3' onClick={onBack}><ArrowLeft />{backLabel}</Button>
      {err && <Alert variant='destructive' className='mb-3 cursor-pointer' onClick={() => setErr('')}><AlertTriangle /><span>{err}</span></Alert>}
      {loading && <div className='py-10 text-center text-xs text-muted-foreground'>加载中…</div>}
      {!loading && d && (
        <>
          <Card className='p-0'>
            <div className='flex items-start gap-3 px-5 pb-4 pt-4'>
              <button
                type='button'
                title={d.mine ? '查看我发布的项目' : '查看 ' + d.author + ' 的全部项目'}
                aria-label={'查看 ' + d.author + ' 的全部项目'}
                className='shrink-0 cursor-pointer rounded-full border-0 bg-transparent p-0 transition hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                onClick={() => onOpenUser(d.authorId)}
              >
                <Avatar name={d.author} size={44} />
              </button>
              <div className='min-w-0 flex-1'>
                <div className='text-[18px] font-semibold leading-tight'>
                  <span className='font-normal text-muted-foreground'>{d.author} / </span>
                  <span className='text-primary'>{d.name}</span>
                  {d.mine && <Badge variant='secondary' className='ml-2 align-middle font-normal'>我的</Badge>}
                </div>
                {d.description && <p className='mt-1 line-clamp-2 whitespace-pre-wrap text-[13px] text-muted-foreground'>{d.description}</p>}
                {d.tags.length > 0 && (
                  <div className='mt-2 flex flex-wrap gap-1.5'>
                    {d.tags.map((t) => <Badge key={t} variant='secondary' className='font-normal text-primary'>{t}</Badge>)}
                  </div>
                )}
                <div className='mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground'>
                  <span>发布于 {fmtDate(d.createdAt)}</span>
                  <span>更新于 {fmtDate(d.updatedAt)}</span>
                  <span>{d.gerbers.length} 个 Gerber</span>
                  <span>{d.allowDownload ? '允许下载 Gerber' : '仅作者可下载 Gerber'}</span>
                </div>
              </div>
              <div className='flex shrink-0 items-center gap-2'>
                {!d.mine && (
                  <Button
                    variant={d.following ? 'outline' : 'default'}
                    size='sm'
                    className={cn(d.following && 'text-muted-foreground')}
                    disabled={followBusy === d.authorId}
                    onClick={() => void toggleFollow()}
                  >
                    {d.following ? <UserCheck className='h-3.5 w-3.5' /> : <UserPlus className='h-3.5 w-3.5' />}
                    {d.following ? '已关注' : '关注'}
                  </Button>
                )}
                {d.mine && <Button variant='outline' size='sm' className='text-destructive' onClick={() => setRemoveOpen(true)}><Trash2 />删除</Button>}
              </div>
            </div>
          </Card>

          <div className='mb-2 mt-5 text-[13px] font-medium text-muted-foreground'>项目预览（点击全屏观看）</div>
          <Card className='cursor-pointer overflow-hidden p-0 transition hover:border-primary' onClick={() => setViewer(true)} title='点击观看大图'>
            <div className='relative h-[340px] w-full bg-[#0a1420]'>
              {doc ? <BoardSvg doc={doc} /> : <div className='flex h-full items-center justify-center text-xs text-muted-foreground'>没有可显示的板图</div>}
              <div className='pointer-events-none absolute right-3 top-3 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[11px] text-white/90'><Eye className='h-3.5 w-3.5' />点击全屏</div>
            </div>
          </Card>

          {hasSch && sch && (
            <>
              <div className='mb-2 mt-5 text-[13px] font-medium text-muted-foreground'>原理图（点击全屏观看）</div>
              <Card className='cursor-pointer overflow-hidden p-0 transition hover:border-primary' onClick={() => setSchViewer(true)} title='点击观看大图'>
                <div className='relative h-[300px] w-full bg-[#0a1420]'>
                  <SchSvg sch={sch} />
                  <div className='pointer-events-none absolute right-3 top-3 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[11px] text-white/90'><Eye className='h-3.5 w-3.5' />点击全屏</div>
                </div>
              </Card>
            </>
          )}

          <div className='mb-2 mt-5 text-[13px] font-medium text-muted-foreground'>说明</div>
          <Card className='p-4 text-[13px] leading-relaxed'>
            {d.description ? <div className='whitespace-pre-wrap break-words'>{d.description}</div> : <span className='text-muted-foreground'>作者没有填写说明。</span>}
          </Card>

          <div className='mb-2 mt-5 flex items-center gap-2'>
            <div className='text-[13px] font-medium text-muted-foreground'>Gerber 文件（{d.gerbers.length}）</div>
            <div className='flex-1' />
            {d.gerbers.length > 0 && (d.allowDownload || d.mine) && (
              <Button size='sm' variant='outline' className='h-7 px-2.5 text-xs' onClick={() => void downloadAll()}><Download className='h-3.5 w-3.5' />下载 ZIP</Button>
            )}
          </div>
          {note && <div className='mb-2 text-[12px] text-primary'>{note}</div>}
          <Card className='p-2'>
            {d.gerbers.length === 0 ? (
              <div className='px-2 py-3 text-xs text-muted-foreground'>作者没有上传 Gerber 文件。</div>
            ) : (
              d.gerbers.map((g) => (
                <div key={g.id} className='flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-[color:var(--chip-bg)]'>
                  <Button variant='ghost' size='sm' className='h-7 min-w-0 flex-1 justify-start px-1.5 text-[13px] font-normal' onClick={() => void openGerber(g.id)} title='查看内容'>
                    <FileText className='text-primary' />
                    <span className='flex-1 truncate'>{g.name}</span>
                  </Button>
                  {!d.allowDownload && !d.mine && <Lock className='h-3.5 w-3.5 shrink-0 text-muted-foreground' />}
                  <span className='shrink-0 text-[11.5px] text-muted-foreground'>{busyGerber === g.id ? '读取中…' : (g.size / 1024).toFixed(1) + ' KB'}</span>
                  {(d.allowDownload || d.mine) && (
                    <Button size='sm' variant='ghost' className='h-7 shrink-0 px-2 text-xs text-muted-foreground' title='下载到本地' onClick={() => void downloadGerber(g.id)}><Download className='h-3.5 w-3.5' />下载</Button>
                  )}
                </div>
              ))
            )}
          </Card>

          {schViewer && sch && (
            <FullscreenOverlay title={d.name + ' · 原理图（只读）'} onClose={() => setSchViewer(false)}>
              <div className='h-full w-full bg-[#0a1420]'>
                <SchSvg sch={sch} />
              </div>
            </FullscreenOverlay>
          )}

          {viewer && (
            <FullscreenOverlay title={d.name + ' · 观看模式'} onClose={() => setViewer(false)}>
              <div className='flex h-full flex-col'>
                <div className='flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/10 bg-[#0b1420] px-4 py-2'>
                  <span className='mr-1 text-[11.5px] text-white/70'>换层</span>
                  {(['all', ...docStack] as string[]).map((l) => (
                    <Button key={l} size='sm' variant={viewOpt.layer === l ? 'default' : 'secondary'} className='h-7 px-2.5 text-xs' onClick={() => setViewOpt({ ...viewOpt, layer: l })}>
                      {l === 'all' ? '全部' : layerLabel(l)}
                    </Button>
                  ))}
                  <span className='mx-1 h-4 w-px bg-white/20' />
                  <span className='mr-1 text-[11.5px] text-white/70'>显示图层</span>
                  {([['outline', '板框'], ['traces', '走线'], ['pads', '焊盘'], ['vias', '过孔'], ['silk', '丝印'], ['labels', '位号']] as const).map(([k, label]) => (
                    <Button key={k} size='sm' variant={viewOpt[k] ? 'default' : 'secondary'} className='h-7 px-2 text-[11.5px]' onClick={() => toggleLayerOpt(k)}>
                      {label}
                    </Button>
                  ))}
                </div>
                <div className='min-h-0 flex-1 bg-[#0a1420]'>{doc ? <BoardSvg doc={doc} view={viewOpt} /> : null}</div>
              </div>
            </FullscreenOverlay>
          )}

          {gerber && (
            <Dialog open onOpenChange={(o) => { if (!o) setGerber(null) }}>
              <DialogContent className='sm:max-w-3xl'>
                <DialogHeader><DialogTitle className='flex items-center gap-2 truncate'><FileText className='h-4 w-4' />{gerber.name}</DialogTitle></DialogHeader>
                <pre className='max-h-[62vh] overflow-auto rounded-md border border-border bg-[var(--bg-panel)] p-3 text-[11.5px] leading-relaxed'>{gerber.content.slice(0, 300000)}</pre>
                <DialogFooter>
                  <Button variant='outline' onClick={() => setGerber(null)}>关闭</Button>
                  <Button onClick={() => void downloadGerber(gerber.id)}><Download />下载到本地…</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </>
      )}
      <ConfirmDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        title='删除发布'
        description='从广场删除这个发布？此操作不可恢复。'
        confirmText='删除'
        destructive
        onConfirm={() => void remove()}
      />
    </div>
  )
}

function UserProfileView({
  userId,
  onBack,
  backLabel = '返回',
  onOpenProject,
  onToggleFollow,
  followBusy
}: {
  userId: number
  onBack: () => void
  backLabel?: string
  onOpenProject: (id: number) => void
  onToggleFollow: (userId: number, currentlyFollowing: boolean) => Promise<FollowChangeResult>
  followBusy: number | null
}): JSX.Element {
  const [profile, setProfile] = useState<ShowcaseUserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setErr('')
    window.minihub.showcase
      .userProfile(userId)
      .then((r) => {
        if (!cancelled) setProfile(r)
      })
      .catch((e: unknown) => {
        if (!cancelled) setErr(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const toggleFollow = async (): Promise<void> => {
    if (!profile) return
    const r = await onToggleFollow(profile.user.id, profile.user.following)
    if (r) {
      setProfile((prev) =>
        prev ? { ...prev, user: { ...prev.user, following: r.following, followers: r.followers } } : prev
      )
    }
  }

  return (
    <div>
      <Button variant='ghost' size='sm' className='-ml-2 mb-3' onClick={onBack}><ArrowLeft />{backLabel}</Button>
      {err && <Alert variant='destructive' className='mb-3 cursor-pointer' onClick={() => setErr('')}><AlertTriangle /><span>{err}</span></Alert>}
      {loading && <div className='py-10 text-center text-xs text-muted-foreground'>加载中…</div>}
      {!loading && profile && (
        <>
          <Card className='mb-4 p-0'>
            <div className='flex items-center gap-3 px-5 py-4'>
              <Avatar name={profile.user.name} size={56} />
              <div className='min-w-0 flex-1'>
                <div className='flex flex-wrap items-center gap-2 text-[18px] font-semibold leading-tight'>
                  <span className='truncate'>{profile.user.name}</span>
                  {profile.user.mine && <Badge variant='secondary' className='font-normal'>我</Badge>}
                </div>
                <div className='mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground'>
                  <span>{profile.user.projectCount} 个公开项目</span>
                  <span>{profile.user.followers} 位粉丝</span>
                </div>
              </div>
              {!profile.user.mine && (
                <Button
                  variant={profile.user.following ? 'outline' : 'default'}
                  size='sm'
                  className={cn(profile.user.following && 'text-muted-foreground')}
                  disabled={followBusy === profile.user.id}
                  onClick={() => void toggleFollow()}
                >
                  {profile.user.following ? <UserCheck className='h-3.5 w-3.5' /> : <UserPlus className='h-3.5 w-3.5' />}
                  {profile.user.following ? '已关注' : '关注'}
                </Button>
              )}
            </div>
          </Card>
          <div className='mb-2 text-[13px] font-medium text-muted-foreground'>TA 发布的全部项目（{profile.projects.length}）</div>
          {profile.projects.length === 0 ? (
            <div className='flex h-[30vh] items-center justify-center text-[13px] text-muted-foreground'>TA 还没有发布公开项目</div>
          ) : (
            <div className='grid gap-3'>
              {profile.projects.map((p) => (
                <ShowcaseCard
                  key={p.id}
                  p={p}
                  onOpen={() => onOpenProject(p.id)}
                  onToggleFollow={onToggleFollow}
                  followBusy={followBusy}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

type ExploreNav = { kind: 'detail'; id: number } | { kind: 'user'; id: number }

export default function ExploreView(): JSX.Element {
  const [items, setItems] = useState<ShowcaseItem[]>([])
  const [followingUsers, setFollowingUsers] = useState<ShowcaseAuthor[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [stack, setStack] = useState<ExploreNav[]>([])
  const [publishOpen, setPublishOpen] = useState(false)
  const [followBusy, setFollowBusy] = useState<number | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      const [r, f] = await Promise.all([
        window.minihub.showcase.list(''),
        window.minihub.showcase.followingList().catch(() => ({ users: [] as ShowcaseAuthor[] }))
      ])
      setItems(r.projects ?? [])
      setFollowingUsers(f.users ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const handleToggleFollow = useCallback(
    async (userId: number, currentlyFollowing: boolean): Promise<FollowChangeResult> => {
      setError('')
      setFollowBusy(userId)
      try {
        const r = currentlyFollowing
          ? await window.minihub.showcase.unfollow(userId)
          : await window.minihub.showcase.follow(userId)
        setItems((prev) => prev.map((it) => (it.authorId === userId ? { ...it, following: r.following } : it)))
        try {
          const f = await window.minihub.showcase.followingList()
          setFollowingUsers(f.users ?? [])
        } catch {
          /* 头像条刷新失败不影响关注结果 */
        }
        return r
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        return null
      } finally {
        setFollowBusy(null)
      }
    },
    []
  )

  const pushView = (v: ExploreNav): void => setStack((prev) => [...prev, v])
  const goBack = (): void => {
    const next = stack.slice(0, -1)
    setStack(next)
    if (next.length === 0) void refresh()
  }

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase()
    if (!kw) return items
    return items.filter((p) => (p.name + ' ' + p.description + ' ' + p.tags.join(' ') + ' ' + p.author).toLowerCase().includes(kw))
  }, [items, q])

  const current = stack[stack.length - 1] ?? null
  if (current?.kind === 'detail') {
    return (
      <DetailView
        id={current.id}
        onBack={goBack}
        backLabel={stack.length > 1 && stack[stack.length - 2].kind === 'user' ? '返回 TA 的主页' : '返回推荐列表'}
        onRemoved={() => void refresh()}
        onOpenUser={(uid) => pushView({ kind: 'user', id: uid })}
        onToggleFollow={handleToggleFollow}
        followBusy={followBusy}
      />
    )
  }
  if (current?.kind === 'user') {
    return (
      <UserProfileView
        userId={current.id}
        onBack={goBack}
        backLabel={stack.length > 1 ? '返回' : '返回推荐列表'}
        onOpenProject={(id) => pushView({ kind: 'detail', id })}
        onToggleFollow={handleToggleFollow}
        followBusy={followBusy}
      />
    )
  }

  return (
    <div>
      <div className='mb-4 flex flex-wrap items-center gap-3'>
        <div>
          <div className='flex items-center gap-2 text-base font-semibold'><Compass className='h-4 w-4 text-primary' />项目推荐</div>
          <div className='mt-0.5 text-[12px] text-muted-foreground'>发布你的板子，也看看别人做了什么 · {items.length} 个公开项目</div>
        </div>
        <div className='flex-1' />
        <div className='relative w-56'>
          <Search className='pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground' />
          <Input className='h-8 pl-8 text-xs' placeholder='搜索项目 / 作者 / 标签' value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button size='sm' onClick={() => setPublishOpen(true)}><Plus />发布项目</Button>
      </div>

      {error && <Alert variant='destructive' className='mb-3 cursor-pointer' onClick={() => setError('')}><AlertTriangle /><span>{error}</span></Alert>}

      {followingUsers.length > 0 && (
        <Card className='mb-4 flex flex-wrap items-center gap-2 px-4 py-2.5'>
          <span className='flex items-center gap-1.5 text-[12px] text-muted-foreground'><Users className='h-3.5 w-3.5' />我关注的人</span>
          {followingUsers.map((u) => (
            <button
              key={u.id}
              type='button'
              title={'查看 ' + u.name + ' 的全部项目（' + u.projectCount + '）'}
              onClick={() => pushView({ kind: 'user', id: u.id })}
              className='inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[color:var(--chip-bg)] py-1 pl-1 pr-2.5 text-xs text-foreground transition hover:bg-[color:var(--accent-soft)] hover:text-primary'
            >
              <Avatar name={u.name} size={22} />
              <span className='max-w-[120px] truncate'>{u.name}</span>
            </button>
          ))}
        </Card>
      )}

      {loading ? (
        <div className='py-10 text-center text-xs text-muted-foreground'>加载中…</div>
      ) : filtered.length === 0 ? (
        <div className='flex h-[50vh] items-center justify-center text-[13px] text-muted-foreground'>{items.length === 0 ? '还没有人发布项目 —— 点右上角「发布项目」发第一个吧' : '没有匹配的项目'}</div>
      ) : (
        <div className='grid gap-3'>
          {filtered.map((p) => (
            <ShowcaseCard
              key={p.id}
              p={p}
              onOpen={() => pushView({ kind: 'detail', id: p.id })}
              onOpenUser={(uid) => pushView({ kind: 'user', id: uid })}
              onToggleFollow={handleToggleFollow}
              followBusy={followBusy}
            />
          ))}
        </div>
      )}

      {publishOpen && (
        <PublishDialog
          onClose={() => setPublishOpen(false)}
          onPublished={(id) => { setPublishOpen(false); void refresh(); pushView({ kind: 'detail', id }) }}
        />
      )}
    </div>
  )
}