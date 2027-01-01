// 用途：项目推荐（广场）：GitHub 风格列表 + 搜索；发布自己的项目（选本机项目、说明、标签、可选 Gerber）；详情（可点开的项目预览框 + 说明 + Gerber 文件查看）。
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { PcbDocument } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import { findSymbol } from '@/sch/symbols'
import BoardCanvasView from '@/editor/BoardCanvasView'
import Board3DView from '@/editor/Board3DView'
import LayerPicker from '@/components/LayerPicker'
import { exportManufacturing } from '@/gerber/exportGerber'
import type { ProjectSummary, ShowcaseAuthor, ShowcaseDetail, ShowcaseItem, ShowcasePreview, ShowcaseUpdatePayload, ShowcaseUserProfile } from '@/types/ipc'
import { layersOf, layerLabel } from '@/types/layers'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Alert } from '@/components/ui/alert'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import ParticleBurst from '@/components/ParticleBurst'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Compass, Plus, Search, ArrowLeft, Upload, FileText, Trash2, X, Eye, CircleUser, Lock, Download, AlertTriangle, UserPlus, UserCheck, Users, Heart, Gift, Box, FolderKanban, RefreshCw, CircleCheck, LoaderCircle, Pencil } from 'lucide-react'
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

// 全屏深色工具栏上的按钮样式：选中=主题色实心；未选=透明底白字描边（避免浅色主题的 secondary 在深底上看不清）
const toolBtnCls = (active: boolean): string =>
  'h-7 rounded-md px-2.5 text-xs ' +
  (active
    ? 'bg-primary text-primary-foreground hover:bg-primary'
    : 'border border-white/25 bg-transparent text-white/85 hover:bg-white/10 hover:text-white')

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
        <polyline key={w.id} points={(w.points ?? []).map((p) => p.x + ',' + p.y).join(' ')} fill='none' stroke='#63d68f' strokeWidth={sw} strokeLinecap='round' strokeLinejoin='round'>
          <title>{'导线 · ' + (w.points?.length ?? 0) + ' 个节点'}</title>
        </polyline>
      ))}
      {comps.map((c) => {
        const def = findSymbol(c.kind)
        const w = def?.width ?? 8
        const h = def?.height ?? 4
        return (
          <g key={c.id} transform={'translate(' + c.x + ' ' + c.y + ') rotate(' + (c.rotation || 0) + ')'}>
            <title>{'元件 ' + c.ref + (c.value ? ' · ' + c.value : '') + (def ? '（' + def.name + '）' : '')}</title>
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

/** 积分系统封存中：激励按钮保留，点击只提示正在开发，不发起任何积分请求。 */
function PointsComingSoonDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }): JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-[400px]'>
        <DialogHeader>
          <DialogTitle>积分系统正在开发中</DialogTitle>
          <DialogDescription>敬请期待。</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>知道了</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ShowcaseCard({
  p,
  onOpen,
  onOpenUser,
  onToggleFollow,
  followBusy,
  onLike,
  likeBusy,
  onTip,
  tipBusy
}: {
  p: ShowcaseItem
  onOpen: () => void
  onOpenUser?: (userId: number) => void
  onToggleFollow: (userId: number, currentlyFollowing: boolean) => Promise<FollowChangeResult>
  followBusy: number | null
  /** 列表卡片上直接点赞（不点进详情）；传了才显示按钮 */
  onLike?: () => void
  likeBusy?: boolean
  onTip?: () => void
  tipBusy?: boolean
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
            <span className='flex items-center gap-1'><Heart className={'h-3.5 w-3.5' + (p.liked ? ' fill-current text-[#ff4d6d]' : '')} />{p.likeCount ?? 0} 赞</span>
            <span>更新于 {fmtDate(p.updatedAt)}</span>
          </div>
          {(onLike || onTip) && (
            <div className='mt-2.5 flex flex-wrap items-center gap-1.5' onClick={(e) => e.stopPropagation()}>
              {onLike && (
                <Button
                  size='sm'
                  variant={p.liked ? 'default' : 'outline'}
                  className={cn('h-7 gap-1 px-2.5 text-xs', p.liked && 'border-transparent bg-[#f43f5e] text-white hover:bg-[#e11d48] hover:brightness-100')}
                  disabled={likeBusy}
                  onClick={onLike}
                  title={p.liked ? '取消点赞' : '点赞'}
                >
                  <Heart className={cn('h-3.5 w-3.5', p.liked && 'fill-current')} />{p.liked ? '已点赞' : '点赞'} · {p.likeCount ?? 0}
                </Button>
              )}
              {onTip && (
                <Button
                  size='sm'
                  variant='outline'
                  className='h-7 gap-1 px-2.5 text-xs'
                  disabled={tipBusy}
                  onClick={onTip}
                  title='积分系统正在开发中，敬请期待'
                >
                  <Gift className='h-3.5 w-3.5' />激励 · 正在开发
                </Button>
              )}
            </div>
          )}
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
  const [genBusy, setGenBusy] = useState(false)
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

  // 直接从所选项目生成完整制造文件包（Gerber X2 + 钻孔 + 网表 + BOM + 贴片坐标 + 飞针测试文件 FlyingProbeTesting.json + README）并填入：
  // 不用先到编辑器导出到文件夹、再回来一个个挑文件；交板厂 / 飞针测试要的文件一次带齐
  const genFromProject = async (): Promise<void> => {
    const pid = projectId.trim()
    if (!pid) {
      setError('请先选择要发布的本机项目')
      return
    }
    setGenBusy(true)
    setError('')
    try {
      const doc = (await window.minihub.projects.load(pid)) as unknown as PcbDocument
      const files = exportManufacturing(doc, 'x2')
      if (files.length === 0) {
        setError('这个项目还没有可导出的 Gerber')
        return
      }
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
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setGenBusy(false)
    }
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
      const r = await window.minihub.showcase.publish({ projectId: pid, name: n, description: desc.trim(), tags: tags.trim(), doc, sch: hasSch ? sch : undefined, preview, gerbers, allowDownload })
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
              <Button variant='outline' size='sm' disabled={genBusy || !projectId} title='直接按上面选择的项目生成完整制造文件包（X2：各铜层 / 阻焊 / 丝印 / 板框 / 钻孔 / 网表 / BOM / 贴片坐标 / 飞针测试文件 FlyingProbeTesting.json / README）并填入' onClick={() => void genFromProject()}><FileText />{genBusy ? '生成中…' : '从项目生成制造文件'}</Button>
              <Button variant='outline' size='sm' onClick={() => void pickGerbers()}><Upload />选择 Gerber 文件…</Button>
              {gerbers.map((g) => (
                <Badge key={g.name} variant='secondary' className='max-w-[220px] gap-1 truncate font-normal'>
                  <FileText className='h-3 w-3 shrink-0' />{g.name}
                  <Button variant='ghost' size='icon' className='ml-0.5 h-4 w-4 p-0 hover:text-destructive [&_svg]:h-3 [&_svg]:w-3' title='移除' onClick={() => setGerbers((prev) => prev.filter((x) => x.name !== g.name))}><X /></Button>
                </Badge>
              ))}
            </div>
            <p className='text-[11.5px] text-muted-foreground'>推荐点「从项目生成制造文件」，按所选项目当前的板子直接生成完整制造文件包（Gerber + 钻孔 + 网表 + BOM + 贴片坐标 + 飞针测试文件 FlyingProbeTesting.json + README，{gerbers.length > 0 ? '已附 ' + gerbers.length + ' 个文件' : '会自动附上全部文件'}）；也可以手动选择 Gerber / 钻孔文件 / ZIP 压缩包（ZIP 会自动解包）。</p>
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
  const [schViewer, setSchViewer] = useState(false)
  const [view3D, setView3D] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [liking, setLiking] = useState(false)
  const [tipComingOpen, setTipComingOpen] = useState(false)
  const [fx, setFx] = useState<{ key: number; kind: 'like' | 'tip' } | null>(null)
  // 板图查看：与编辑器同一套渲染器（canvasRenderer），这里只控制铜层/板框/钻孔
  const [viewLayer, setViewLayer] = useState<string>('all')
  const [showOutline, setShowOutline] = useState(true)
  const [showDrill, setShowDrill] = useState(true)
  const [viewFit, setViewFit] = useState(0)
  const docStack = layersOf(d && d.doc ? (d.doc as unknown as PcbDocument) : null)
  const stackKey = docStack.join(',')

  // 换了一个项目 / 层栈变化后，原来选中的层可能不存在了：回到「全部」
  useEffect(() => {
    setViewLayer((cur) => (cur === 'all' || docStack.includes(cur) ? cur : 'all'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, stackKey])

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

  // 点赞（切换）：成功点亮时放爱心粒子
  const toggleLike = async (): Promise<void> => {
    if (liking) return
    setLiking(true)
    try {
      const r = await window.minihub.showcase.like(id)
      setD((prev) => (prev ? { ...prev, liked: r.liked, likeCount: r.likeCount } : prev))
      if (r.liked) setFx({ key: Date.now(), kind: 'like' })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setLiking(false)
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
                  <span className='flex items-center gap-1'><Eye className='h-3.5 w-3.5' />{d.views ?? 0} 次浏览</span>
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

          <div className='mt-3 flex flex-wrap items-center gap-2'>
            <Button size='sm' variant={d.liked ? 'default' : 'outline'} className='h-8 gap-1.5' disabled={liking} onClick={() => void toggleLike()} title={d.liked ? '取消点赞' : '点赞'}>
              <Heart className={'h-4 w-4' + (d.liked ? ' fill-current' : '')} />{d.liked ? '已点赞' : '点赞'} · {d.likeCount ?? 0}
            </Button>
            <Button size='sm' variant='outline' className='h-8 gap-1.5' onClick={() => setTipComingOpen(true)} title='积分系统正在开发中，敬请期待'>
              <Gift className='h-4 w-4' />激励作者 · 正在开发
            </Button>
            <span className='text-[11.5px] text-muted-foreground'>积分系统正在开发中，激励功能暂未开放</span>
          </div>
          {fx && <ParticleBurst key={fx.key} kind={fx.kind} onDone={() => setFx(null)} />}

          <div className='mb-2 mt-5 flex flex-wrap items-center gap-2'>
            <div className='text-[13px] font-medium text-muted-foreground'>项目预览（点击全屏观看）</div>
            <Button size='sm' variant='outline' className='h-6 gap-1 px-2 text-[11px]' onClick={() => { setView3D(true); setViewer(true) }} title='在 3D 立体视图里查看这块板子（可旋转/翻到背面）'><Box className='h-3 w-3' />3D 预览</Button>
          </div>
          <Card className='cursor-pointer overflow-hidden p-0 transition hover:border-primary' onClick={() => { setView3D(false); setViewer(true) }} title='点击观看大图'>
            <div className='relative h-[340px] w-full bg-[#0a1420]'>
              {doc ? <BoardCanvasView doc={doc} interactive={false} /> : <div className='flex h-full items-center justify-center text-xs text-muted-foreground'>没有可显示的板图</div>}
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
                <div className='flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/10 bg-[#0b1420] px-4 py-2 text-white'>
                  <Button size='sm' variant='ghost' className={toolBtnCls(view3D)} onClick={() => setView3D((v) => !v)} title='切换 2D 平面 / 3D 立体视图'><Box className='h-3.5 w-3.5' />{view3D ? '2D 平面' : '3D 立体'}</Button>
                  <span className='mx-1 h-4 w-px bg-white/20' />
                  {!view3D && (<>
                  <span className='mr-1 text-[11.5px] text-white/70'>换层</span>
                  <LayerPicker dark allowAll layers={docStack} value={viewLayer} onChange={setViewLayer} title='选择要查看的铜层（层数多时在下拉面板里滚动选择）' menuTitle='选择查看的铜层' />
                  <span className='mx-1 h-4 w-px bg-white/20' />
                  <span className='mr-1 text-[11.5px] text-white/70'>显示</span>
                  <Button size='sm' variant='ghost' className={toolBtnCls(showOutline)} onClick={() => setShowOutline((v) => !v)}>板框</Button>
                  <Button size='sm' variant='ghost' className={toolBtnCls(showDrill)} onClick={() => setShowDrill((v) => !v)}>钻孔</Button>
                  <span className='mx-1 h-4 w-px bg-white/20' />
                  <Button size='sm' variant='ghost' className={toolBtnCls(false)} onClick={() => setViewFit((n) => n + 1)}>适配窗口</Button>
                  <span className='ml-1 hidden text-[11px] text-white/50 sm:inline'>滚轮缩放 · 按住拖动平移 · 双击适配</span>
                  </>)}
                  {view3D && <span className='ml-1 text-[11px] text-white/55'>拖动 360° 旋转（上下转到背面）· 滚轮缩放 · 双击复位</span>}
                </div>
                <div className='min-h-0 flex-1'>{doc ? (view3D ? <Board3DView doc={doc} /> : <BoardCanvasView doc={doc} layer={viewLayer} showOutline={showOutline} showDrill={showDrill} fitSignal={viewFit} />) : null}</div>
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
      <PointsComingSoonDialog open={tipComingOpen} onOpenChange={setTipComingOpen} />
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

// 修改已发布项目：重新编辑名称 / 说明 / 标签 / 是否允许下载 Gerber / Gerber 文件；也可勾选同步云端项目最新的板图与原理图
function EditPublishDialog({ item, onClose, onSaved }: { item: ShowcaseItem; onClose: () => void; onSaved: (msg: string) => void }): JSX.Element {
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState('')
  const [name, setName] = useState(item.name)
  const [desc, setDesc] = useState(item.description || '')
  const [tags, setTags] = useState((item.tags ?? []).join(', '))
  const [allowDownload, setAllowDownload] = useState(item.allowDownload)
  const [existing, setExisting] = useState<{ id: number; name: string; size: number; removed: boolean }[]>([])
  const [added, setAdded] = useState<{ name: string; content: string }[]>([])
  const [syncBoard, setSyncBoard] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadErr('')
    window.minihub.showcase
      .get(item.id)
      .then((d) => {
        if (cancelled) return
        setName(d.name)
        setDesc(d.description || '')
        setTags((d.tags ?? []).join(', '))
        setAllowDownload(d.allowDownload)
        setExisting((d.gerbers ?? []).map((g) => ({ id: g.id, name: g.name, size: g.size, removed: false })))
        setLoading(false)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setLoadErr(e instanceof Error ? e.message : String(e))
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [item.id])

  const pickGerbers = async (): Promise<void> => {
    try {
      const files = await window.minihub.dialog.openFiles()
      if (!files.length) return
      const total = files.reduce((s, f) => s + f.content.length, 0)
      if (total > 8 * 1024 * 1024) {
        setErr('Gerber 总大小不能超过 8MB')
        return
      }
      setAdded((prev) => {
        const map = new Map<string, { name: string; content: string }>()
        for (const g of prev) map.set(g.name, g)
        for (const f of files) map.set(f.name, f)
        return [...map.values()]
      })
      setErr('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  const save = async (): Promise<void> => {
    if (busy) return
    const n = name.trim()
    if (!n) {
      setErr('请填写项目名称')
      return
    }
    setBusy(true)
    setErr('')
    try {
      const kept = existing.filter((g) => !g.removed)
      const removedAny = existing.some((g) => g.removed)
      const payload: ShowcaseUpdatePayload = { name: n, description: desc.trim(), tags: tags.trim(), allowDownload, refresh: syncBoard }
      // 只有用户增删了 Gerber 时才提交 gerbers 字段：保留的原有文件需要先把内容读出来一起提交
      if (added.length > 0 || removedAny) {
        const gerbers: { name: string; content: string }[] = []
        for (const g of kept) {
          const full = await window.minihub.showcase.gerber(item.id, g.id)
          gerbers.push({ name: full.name || g.name, content: full.content || '' })
        }
        for (const g of added) gerbers.push(g)
        payload.gerbers = gerbers
      }
      await window.minihub.showcase.update(item.id, payload)
      onSaved('已保存修改：' + n + (syncBoard ? '（并同步了云端项目最新的板图与原理图）' : ''))
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent className='max-h-[92vh] overflow-y-auto sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle className='flex items-center gap-2'><Pencil className='h-4 w-4' />修改发布内容</DialogTitle>
          <DialogDescription>重新编辑广场上展示的内容；原项目的云端数据不受影响。</DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className='py-8 text-center text-xs text-muted-foreground'>加载发布内容…</div>
        ) : loadErr ? (
          <Alert variant='destructive'><AlertTriangle /><span>{loadErr}</span></Alert>
        ) : (
          <div className='grid gap-4'>
            <div className='grid gap-1.5'>
              <Label htmlFor='edit-pub-name'>项目名称</Label>
              <Input id='edit-pub-name' value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className='grid gap-1.5'>
              <Label htmlFor='edit-pub-desc'>说明</Label>
              <Textarea id='edit-pub-desc' rows={4} className='min-h-[96px]' value={desc} placeholder='功能、原理、元件、使用方式…' onChange={(e) => setDesc(e.target.value)} />
            </div>
            <div className='grid gap-1.5'>
              <Label htmlFor='edit-pub-tags'>标签（逗号分隔，可选）</Label>
              <Input id='edit-pub-tags' value={tags} placeholder='电源, 电机驱动, 新手友好' onChange={(e) => setTags(e.target.value)} />
            </div>
            <label className='flex cursor-pointer select-none items-center gap-2 text-[13px]'>
              <input type='checkbox' className='h-4 w-4 accent-[var(--accent)]' checked={allowDownload} onChange={(e) => setAllowDownload(e.target.checked)} />
              允许他人下载 Gerber 文件
            </label>
            <label className='flex cursor-pointer select-none items-start gap-2 text-[13px]'>
              <input type='checkbox' className='mt-0.5 h-4 w-4 accent-[var(--accent)]' checked={syncBoard} onChange={(e) => setSyncBoard(e.target.checked)} />
              <span>
                同时更新板图与原理图为云端项目的最新内容
                <span className='mt-0.5 block text-[11.5px] text-muted-foreground'>等同于「更新到目前项目」：读取云端里这个项目当前保存的板子 / 原理图快照。</span>
              </span>
            </label>
            <div className='grid gap-1.5'>
              <Label>Gerber 文件</Label>
              <div className='flex flex-wrap items-center gap-1.5'>
                <Button variant='outline' size='sm' disabled={busy} onClick={() => void pickGerbers()}><Upload />添加 Gerber 文件…</Button>
                {existing.filter((g) => !g.removed).map((g) => (
                  <Badge key={'ex-' + g.id} variant='secondary' className='max-w-[220px] gap-1 truncate font-normal'>
                    <FileText className='h-3 w-3 shrink-0' />{g.name}
                    <Button variant='ghost' size='icon' className='ml-0.5 h-4 w-4 p-0 hover:text-destructive [&_svg]:h-3 [&_svg]:w-3' title='移除' onClick={() => setExisting((prev) => prev.map((x) => (x.id === g.id ? { ...x, removed: true } : x)))}><X /></Button>
                  </Badge>
                ))}
                {added.map((g) => (
                  <Badge key={'new-' + g.name} variant='secondary' className='max-w-[220px] gap-1 truncate font-normal text-primary'>
                    <FileText className='h-3 w-3 shrink-0' />{g.name}
                    <Button variant='ghost' size='icon' className='ml-0.5 h-4 w-4 p-0 hover:text-destructive [&_svg]:h-3 [&_svg]:w-3' title='移除' onClick={() => setAdded((prev) => prev.filter((x) => x.name !== g.name))}><X /></Button>
                  </Badge>
                ))}
              </div>
              <p className='text-[11.5px] text-muted-foreground'>可移除已有 Gerber 或添加新的 Gerber / 钻孔文件 / ZIP（ZIP 会自动解包）；不增删则保持原有文件不变。</p>
            </div>
            {err && <Alert variant='destructive'><AlertTriangle /><span>{err}</span></Alert>}
          </div>
        )}
        <DialogFooter>
          <Button variant='outline' disabled={busy} onClick={onClose}>取消</Button>
          <Button disabled={busy || loading || !!loadErr} onClick={() => void save()}>{busy ? '保存中…' : '保存修改'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function StatBlock({ icon, label, value, hint }: { icon: ReactNode; label: string; value: ReactNode; hint?: string }): JSX.Element {
  return (
    <Card className='px-4 py-3'>
      <div className='flex items-center gap-1.5 text-[11.5px] text-muted-foreground'>{icon}{label}</div>
      <div className='mt-1 text-[20px] font-semibold leading-tight'>{value}</div>
      {hint && <div className='mt-0.5 text-[11px] text-muted-foreground'>{hint}</div>}
    </Card>
  )
}

// 个人项目管理：我发布到广场的全部项目 + 浏览数 / 点赞数；支持修改发布内容（名称/说明/标签/Gerber/同步板图）
function MyProjectsView({ onBack, onOpenProject }: { onBack: () => void; onOpenProject: (id: number) => void }): JSX.Element {
  const [projects, setProjects] = useState<ShowcaseItem[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [delTarget, setDelTarget] = useState<ShowcaseItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [updatingId, setUpdatingId] = useState<number | null>(null)
  const [updateOk, setUpdateOk] = useState('')
  const [updateFail, setUpdateFail] = useState<{ title: string; message: string } | null>(null)
  const [editTarget, setEditTarget] = useState<ShowcaseItem | null>(null)

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setErr('')
    try {
      const r = await window.minihub.showcase.mine()
      setProjects(r.projects ?? [])
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const totals = useMemo(
    () =>
      projects.reduce(
        (a, p) => ({
          views: a.views + (p.views ?? 0),
          likes: a.likes + (p.likeCount ?? 0)
        }),
        { views: 0, likes: 0 }
      ),
    [projects]
  )

  // 更新到目前项目：把广场发布的内容刷新为云端里这个项目的最新版本；原项目不在（已删除/改名）时弹失败提示
  const refreshFromProject = async (p: ShowcaseItem): Promise<void> => {
    if (updatingId !== null) return
    setUpdatingId(p.id)
    setUpdateOk('')
    setErr('')
    try {
      const r = await window.minihub.showcase.refresh(p.id)
      setProjects((prev) => prev.map((it) => (it.id === p.id ? { ...it, updatedAt: r.updatedAt || it.updatedAt } : it)))
      setUpdateOk('已把「' + p.name + '」更新为云端项目' + (r.sourceName ? '「' + r.sourceName + '」' : '') + '的最新内容')
    } catch (e) {
      setUpdateFail({ title: '更新失败', message: e instanceof Error ? e.message : String(e) })
    } finally {
      setUpdatingId(null)
    }
  }

  const removeProject = async (): Promise<void> => {
    const target = delTarget
    setDelTarget(null)
    if (!target || deleting) return
    setDeleting(true)
    setErr('')
    try {
      await window.minihub.showcase.remove(target.id)
      setProjects((prev) => prev.filter((p) => p.id !== target.id))
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div>
      <Button variant='ghost' size='sm' className='-ml-2 mb-3' onClick={onBack}><ArrowLeft />返回推荐列表</Button>
      <div className='mb-4'>
        <div className='flex items-center gap-2 text-base font-semibold'><FolderKanban className='h-4 w-4 text-primary' />个人项目管理</div>
        <div className='mt-0.5 text-[12px] text-muted-foreground'>你发布到广场的全部项目（{projects.length} 个）· 浏览数只统计其他用户打开详情，同一用户每天对同一项目计 1 次</div>
      </div>
      {err && <Alert variant='destructive' className='mb-3 cursor-pointer' onClick={() => setErr('')}><AlertTriangle /><span>{err}</span></Alert>}
      {updateOk && <Alert variant='success' className='mb-3 cursor-pointer' onClick={() => setUpdateOk('')}><CircleCheck /><span>{updateOk}</span></Alert>}
      <div className='mb-4 grid max-w-md grid-cols-2 gap-3'>
        <StatBlock icon={<Eye className='h-3.5 w-3.5' />} label='总浏览数' value={totals.views} />
        <StatBlock icon={<Heart className='h-3.5 w-3.5' />} label='总点赞数' value={totals.likes} />
      </div>
      {loading ? (
        <div className='py-10 text-center text-xs text-muted-foreground'>加载中…</div>
      ) : projects.length === 0 ? (
        <div className='flex h-[40vh] items-center justify-center text-[13px] text-muted-foreground'>你还没有发布过项目 —— 返回推荐页点右上角「发布项目」发第一个吧</div>
      ) : (
        <div className='grid gap-3'>
          {projects.map((p) => (
            <Card key={p.id} className='p-0'>
              <div className='flex items-start gap-3 px-4 py-3.5'>
                {p.preview && (
                  <button type='button' title={'查看 ' + p.name} className='shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0' onClick={() => onOpenProject(p.id)}>
                    <ThumbSvg preview={p.preview} />
                  </button>
                )}
                <div className='min-w-0 flex-1'>
                  <button type='button' className='block cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[15px] font-semibold leading-tight text-primary hover:underline' onClick={() => onOpenProject(p.id)}>{p.name}</button>
                  {p.description && <p className='mt-1 line-clamp-2 whitespace-pre-wrap text-[12.5px] text-muted-foreground'>{p.description}</p>}
                  <div className='mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground'>
                    <span>发布 {fmtDate(p.createdAt)}</span>
                    <span>更新 {fmtDate(p.updatedAt)}</span>
                    <span>{p.gerberCount} 个 Gerber</span>
                    <span>{p.allowDownload ? '允许下载 Gerber' : '仅自己可下载 Gerber'}</span>
                  </div>
                  <div className='mt-2.5 flex flex-wrap items-center gap-2 text-[12px]'>
                    <span className='inline-flex items-center gap-1 rounded-md bg-[color:var(--chip-bg)] px-2 py-1' title='其他用户打开项目详情的次数（作者本人不计，同一用户每天计 1 次）'><Eye className='h-3.5 w-3.5 text-primary' />浏览 <b className='font-semibold'>{p.views ?? 0}</b></span>
                    <span className='inline-flex items-center gap-1 rounded-md bg-[color:var(--chip-bg)] px-2 py-1' title='收到的点赞总数'><Heart className='h-3.5 w-3.5 text-[#f43f5e]' />点赞 <b className='font-semibold'>{p.likeCount ?? 0}</b></span>
                  </div>
                </div>
                <div className='flex shrink-0 flex-col items-end gap-2'>
                  <Button size='sm' variant='outline' className='h-7 px-2.5 text-xs' onClick={() => onOpenProject(p.id)}><Eye className='h-3.5 w-3.5' />查看</Button>
                  <Button size='sm' variant='outline' className='h-7 px-2.5 text-xs text-primary' title='重新编辑发布内容：名称、说明、标签、Gerber 文件，也可同步云端项目最新的板图' onClick={() => setEditTarget(p)}><Pencil className='h-3.5 w-3.5' />修改</Button>
                  <Button size='sm' variant='outline' className='h-7 px-2.5 text-xs text-primary' disabled={updatingId !== null} title='把广场上的内容更新为云端里这个项目的最新版本' onClick={() => void refreshFromProject(p)}>
                    {updatingId === p.id ? <LoaderCircle className='h-3.5 w-3.5 animate-spin' /> : <RefreshCw className='h-3.5 w-3.5' />}更新到目前项目
                  </Button>
                  <Button size='sm' variant='outline' className='h-7 px-2.5 text-xs text-destructive' disabled={deleting} onClick={() => setDelTarget(p)}><Trash2 className='h-3.5 w-3.5' />删除</Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {editTarget && (
        <EditPublishDialog
          item={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={(msg) => {
            setEditTarget(null)
            setUpdateOk(msg)
            setErr('')
            void load()
          }}
        />
      )}
      <Dialog open={!!updateFail} onOpenChange={(o) => { if (!o) setUpdateFail(null) }}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle className='flex items-center gap-2 text-destructive'><AlertTriangle className='h-4 w-4' />{updateFail?.title || '更新失败'}</DialogTitle>
          </DialogHeader>
          <div className='text-[13px] leading-relaxed text-muted-foreground'>{updateFail?.message}</div>
          <DialogFooter>
            <Button onClick={() => setUpdateFail(null)}>知道了</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!delTarget}
        onOpenChange={(o) => { if (!o) setDelTarget(null) }}
        title={'删除发布「' + (delTarget?.name || '') + '」'}
        description='从广场删除这个发布？此操作不可恢复（云端项目不受影响）。'
        confirmText='删除'
        destructive
        onConfirm={() => void removeProject()}
      />
    </div>
  )
}

type ExploreNav = { kind: 'detail'; id: number } | { kind: 'user'; id: number } | { kind: 'mine' }

export default function ExploreView(): JSX.Element {
  const [items, setItems] = useState<ShowcaseItem[]>([])
  const [followingUsers, setFollowingUsers] = useState<ShowcaseAuthor[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [stack, setStack] = useState<ExploreNav[]>([])
  const [publishOpen, setPublishOpen] = useState(false)
  const [followBusy, setFollowBusy] = useState<number | null>(null)
  const [likeBusy, setLikeBusy] = useState<number | null>(null)
  const [tipTarget, setTipTarget] = useState<ShowcaseItem | null>(null)
  const [listFx, setListFx] = useState<{ key: number; kind: 'like' | 'tip' } | null>(null)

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

  // 列表卡片直接点赞（不进入详情）；成功点亮时放爱心粒子
  const likeItem = async (it: ShowcaseItem): Promise<void> => {
    if (likeBusy !== null) return
    setLikeBusy(it.id)
    setError('')
    try {
      const r = await window.minihub.showcase.like(it.id)
      setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, liked: r.liked, likeCount: r.likeCount } : x)))
      if (r.liked) setListFx({ key: Date.now(), kind: 'like' })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLikeBusy(null)
    }
  }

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
        backLabel={stack.length > 1 && stack[stack.length - 2].kind === 'user' ? '返回 TA 的主页' : stack.length > 1 && stack[stack.length - 2].kind === 'mine' ? '返回个人项目管理' : '返回推荐列表'}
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
  if (current?.kind === 'mine') {
    return <MyProjectsView onBack={goBack} onOpenProject={(id) => pushView({ kind: 'detail', id })} />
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
        <Button size='sm' variant='outline' onClick={() => pushView({ kind: 'mine' })} title='查看我发布过的所有项目：浏览数、点赞数'><FolderKanban />个人项目管理</Button>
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
              onLike={() => void likeItem(p)}
              likeBusy={likeBusy === p.id}
              onTip={() => setTipTarget(p)}
            />
          ))}
        </div>
      )}

      <PointsComingSoonDialog open={!!tipTarget} onOpenChange={(o) => { if (!o) setTipTarget(null) }} />
      {listFx && <ParticleBurst key={listFx.key} kind={listFx.kind} onDone={() => setListFx(null)} />}

      {publishOpen && (
        <PublishDialog
          onClose={() => setPublishOpen(false)}
          onPublished={(id) => { setPublishOpen(false); void refresh(); pushView({ kind: 'detail', id }) }}
        />
      )}
    </div>
  )
}