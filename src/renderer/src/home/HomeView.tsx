// 用途：首页：顶栏、Hero 统计、项目卡片(PCB 缩略预览)、新建/重命名 Dialog、导入/删除、功能卡；全部用 shadcn 组件。
import { useCallback, useEffect, useId, useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import type { ProjectSummary, AuthUser, UpdateInfo } from '@/types/ipc'
import ImportDialog, { type GerberImportInfo } from '@/gerber/ImportDialog'
import { saveProjectLibrary } from '@/library/custom'
import ExploreView from './ExploreView'
import PointsView from './PointsView'
import AppearanceView from './AppearanceView'
import PluginsView from '@/plugins/PluginsView'
import PluginFrontendBar, { PluginRegion, PluginTopbarButtons } from '@/plugins/PluginFrontendBar'
import PluginStudioView from '@/plugins/PluginStudioView'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Alert } from '@/components/ui/alert'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Plus, Upload, Pencil, Trash2, Layers, FolderOpen, Compass, Settings, CircleUser, Download, AlertTriangle, Search, Users, UserPlus, Puzzle, Palette } from 'lucide-react'
import SettingsDialog from '@/components/SettingsDialog'
import AccountDialog from '@/auth/AccountDialog'
import '@/styles/home.css'

interface HomeViewProps {
  theme: 'dark' | 'light' | 'system'
  onThemeChange: (t: 'dark' | 'light' | 'system') => void
  bgStyle: 'black' | 'soft' | 'glass'
  onBgStyle: (v: 'black' | 'soft' | 'glass') => void
  onOpen: (id: string, doc: PcbDocument, sch: SchDocument) => void
  user: AuthUser
  onUserChange: (u: AuthUser) => void
  onLogout: () => void
}

function NameModal({ title, initial, onConfirm, onClose }: { title: string; initial: string; onConfirm: (n: string) => void; onClose: () => void }): JSX.Element {
  const [v, setV] = useState(initial)
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <Input id='proj-name' autoFocus value={v} placeholder='例如：风扇调速板' onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && v.trim() && onConfirm(v.trim())} />
        <DialogFooter>
          <Button variant='outline' onClick={onClose}>取消</Button>
          <Button disabled={!v.trim()} onClick={() => onConfirm(v.trim())}>确定</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function fmtDate(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function BoardPreview({ preview }: { preview: ProjectSummary['preview'] }): JSX.Element {
  const uid = useId().replace(/:/g, '')
  const pts: number[][] = []
  for (const poly of preview.outline) for (const p of poly) pts.push(p)
  for (const p of preview.parts) pts.push(p)
  if (pts.length === 0) {
    return (
      <div className="card-preview card-preview-empty">
        <div className="pv-empty-box">
          <svg width="34" height="34" viewBox="0 0 34 34" fill="none">
            <rect x="4" y="7" width="26" height="20" rx="4" stroke="currentColor" strokeWidth="1.4" strokeDasharray="3 3" />
            <path d="M12 17h10M17 12v10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span>空板 · 还没有元件</span>
        </div>
      </div>
    )
  }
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
  const pad = maxDim * 0.13 + 0.5
  const vw = bw + pad * 2
  const vh = bh + pad * 2
  const vb = minX - pad + ' ' + (minY - pad) + ' ' + vw + ' ' + vh
  const chip = maxDim * 0.054
  const first = preview.outline.find((poly) => poly.length >= 3)
  const isRect = !!first && first.length === 4
  const board = first ? (
    isRect ? (
      <rect x={minX} y={minY} width={bw} height={bh} rx={maxDim * 0.03} fill={'url(#bd-' + uid + ')'} stroke="var(--pv-stroke)" strokeOpacity={0.8} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
    ) : (
      <polygon points={first.map((p) => p[0] + ',' + p[1]).join(' ')} fill={'url(#bd-' + uid + ')'} stroke="var(--pv-stroke)" strokeOpacity={0.8} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
    )
  ) : null
  const routes: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < preview.parts.length; i++) {
    let best = -1
    let bd = Infinity
    for (let j = 0; j < preview.parts.length; j++) {
      if (j === i) continue
      const dx = preview.parts[j][0] - preview.parts[i][0]
      const dy = preview.parts[j][1] - preview.parts[i][1]
      const d = dx * dx + dy * dy
      if (d < bd) {
        bd = d
        best = j
      }
    }
    if (best < 0) continue
    const key = Math.min(i, best) + '-' + Math.max(i, best)
    if (seen.has(key)) continue
    seen.add(key)
    const a = preview.parts[i]
    const b = preview.parts[best]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const dg = Math.min(Math.abs(dx), Math.abs(dy))
    const sx = Math.sign(dx)
    routes.push('M ' + a[0] + ' ' + a[1] + ' L ' + (b[0] - sx * dg) + ' ' + a[1] + ' L ' + b[0] + ' ' + b[1])
  }
  return (
    <div className="card-preview">
      <svg viewBox={vb} preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id={'bd-' + uid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--pv-board-1)" />
            <stop offset="1" stopColor="var(--pv-board-2)" />
          </linearGradient>
          <linearGradient id={'cu-' + uid} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--pv-pad-1)" />
            <stop offset="1" stopColor="var(--pv-pad-2)" />
          </linearGradient>
        </defs>
        {board}
        {first && isRect && (
          <rect x={minX + maxDim * 0.022} y={minY + maxDim * 0.022} width={bw - maxDim * 0.044} height={bh - maxDim * 0.044} rx={maxDim * 0.022} fill="none" stroke="var(--pv-stroke)" strokeOpacity={0.28} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        )}
        {routes.map((d, i) => (
          <path key={'r' + i} d={d} fill="none" stroke="var(--pv-trace)" strokeOpacity={0.8} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        ))}
        {preview.outline.slice(1).map((poly, i) => (
          <polyline key={'o' + i} points={poly.map((p) => p[0] + ',' + p[1]).join(' ')} fill="none" stroke="var(--pv-stroke)" strokeOpacity={0.7} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        ))}
        {preview.parts.map((p, i) => (
          <g key={'p' + i}>
            <rect x={p[0] - chip * 0.62} y={p[1] - chip * 0.42} width={chip * 1.24} height={chip * 0.84} rx={chip * 0.2} fill="var(--pv-part)" stroke="var(--pv-part-stroke)" strokeOpacity={0.8} strokeWidth={1.1} vectorEffect="non-scaling-stroke" />
            <rect x={p[0] - chip * 0.84} y={p[1] - chip * 0.27} width={chip * 0.26} height={chip * 0.17} rx={chip * 0.06} fill={'url(#cu-' + uid + ')'} />
            <rect x={p[0] + chip * 0.58} y={p[1] - chip * 0.27} width={chip * 0.26} height={chip * 0.17} rx={chip * 0.06} fill={'url(#cu-' + uid + ')'} />
            <rect x={p[0] - chip * 0.84} y={p[1] + chip * 0.1} width={chip * 0.26} height={chip * 0.17} rx={chip * 0.06} fill={'url(#cu-' + uid + ')'} />
            <rect x={p[0] + chip * 0.58} y={p[1] + chip * 0.1} width={chip * 0.26} height={chip * 0.17} rx={chip * 0.06} fill={'url(#cu-' + uid + ')'} />
          </g>
        ))}
      </svg>
    </div>
  )
}

export default function HomeView({ theme, onThemeChange, bgStyle, onBgStyle, onOpen, user, onUserChange, onLogout }: HomeViewProps): JSX.Element {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [newOpen, setNewOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<ProjectSummary | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [page, setPage] = useState<'projects' | 'explore' | 'points' | 'plugins' | 'appearance'>('projects')
  const [studioOpen, setStudioOpen] = useState(false)
  const [pluginsRefreshKey, setPluginsRefreshKey] = useState(0)
  // 云端已保存（公开或仅自己使用）但本机还没装的插件数量：侧栏「插件」显示下载角标（异地登录自动检测）
  const [cloudMissing, setCloudMissing] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [updInfo, setUpdInfo] = useState<UpdateInfo | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'personal' | 'collab'>('all')
  const [joinOpen, setJoinOpen] = useState(false)
  const [joinCode, setJoinCode] = useState('')
  const [joinBusy, setJoinBusy] = useState(false)
  const [joinErr, setJoinErr] = useState('')
  const [joinOk, setJoinOk] = useState('')

  useEffect(() => {
    window.minihub.updater
      .check()
      .then((r) => { if (r && r.hasUpdate) setUpdInfo(r) })
      .catch(() => { /* 检查更新失败不影响使用 */ })
  }, [])

  const fail = (e: unknown): void => {
    setError(e instanceof Error ? e.message : String(e))
  }

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setProjects(await window.minihub.projects.list())
    } catch (e) {
      fail(e)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const refreshCloudMissing = useCallback(async (): Promise<void> => {
    try {
      const [mineR, inst] = await Promise.all([window.minihub.plugins.mine(), window.minihub.plugins.installed()])
      const installed = new Map(inst.map((i) => [i.id, i.version]))
      setCloudMissing((mineR.plugins ?? []).filter((p) => installed.get(p.pluginKey) !== p.version).length)
    } catch {
      /* 离线或服务器不可达时保留原值 */
    }
  }, [])

  useEffect(() => {
    void refreshCloudMissing()
  }, [refreshCloudMissing])

  const loadSch = async (id: string): Promise<SchDocument> => (await window.minihub.projects.loadSch(id)) as unknown as SchDocument

  const openProject = async (id: string): Promise<void> => {
    try {
      const doc = (await window.minihub.projects.load(id)) as unknown as PcbDocument
      const sch = await loadSch(id)
      onOpen(id, doc, sch)
    } catch (e) {
      fail(e)
    }
  }

  const createProject = async (name: string): Promise<void> => {
    setNewOpen(false)
    setBusy(true)
    try {
      const id = await window.minihub.projects.create(name)
      const doc = (await window.minihub.projects.load(id)) as unknown as PcbDocument
      const sch = await loadSch(id)
      onOpen(id, doc, sch)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const openJoin = (): void => {
    setJoinCode('')
    setJoinErr('')
    setJoinOk('')
    setJoinOpen(true)
  }

  // 用团队码加入多人项目：服务器校验通过后，项目会出现在项目列表里
  const joinProject = async (): Promise<void> => {
    const code = joinCode.trim()
    if (!code) { setJoinErr('请输入团队码'); return }
    setJoinBusy(true)
    setJoinErr('')
    setJoinOk('')
    try {
      const r = await window.minihub.projects.join(code)
      setJoinOk('已加入「' + r.name + '」' + (r.role === 'read' ? '（只读权限）' : r.role === 'owner' ? '（你是所有者）' : '（可编辑权限）'))
      setJoinCode('')
      await refresh()
    } catch (e) {
      setJoinErr(e instanceof Error ? e.message : String(e))
    } finally {
      setJoinBusy(false)
    }
  }

  const renameProject = async (name: string): Promise<void> => {
    if (!renameTarget) return
    try {
      await window.minihub.projects.rename(renameTarget.id, name)
      setRenameTarget(null)
      void refresh()
    } catch (e) {
      fail(e)
    }
  }

  const deleteProject = async (): Promise<void> => {
    if (!deleteTarget) return
    const id = deleteTarget.id
    setDeleteTarget(null)
    try {
      await window.minihub.projects.remove(id)
      void refresh()
    } catch (e) {
      fail(e)
    }
  }

  const handleImportDone = async (name: string, doc: PcbDocument, info: GerberImportInfo): Promise<void> => {
    setImportOpen(false)
    setBusy(true)
    try {
      const id = await window.minihub.projects.create(name)
      await window.minihub.projects.save(id, doc)
      // 导入反推出的封装写入这个项目的项目元件库（团队共用），不再塞进个人元件库
      if (info.componentDefs.length > 0) {
        const saved = await saveProjectLibrary(id, info.componentDefs)
        if (!saved.ok) throw new Error('项目已创建，但写入项目元件库失败：' + (saved.error || '未知错误'))
      }
      const sch = await loadSch(id)
      onOpen(id, doc, sch)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const q = query.trim().toLowerCase()
  const filtered = projects.filter((p) => {
    if (filter === 'collab' && !p.collab) return false
    if (filter === 'personal' && p.collab) return false
    if (!q) return true
    return p.name.toLowerCase().includes(q) || (p.ownerName || '').toLowerCase().includes(q)
  })

  const hour = new Date().getHours()
  const greet = hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'
  const totalFootprints = projects.reduce((s, p) => s + (p.stats?.footprints ?? 0), 0)
  const totalTraces = projects.reduce((s, p) => s + (p.stats?.traces ?? 0), 0)
  const latest = projects[0]?.updatedAt ?? 0

  return (
    <div className='home flex h-full flex-col'>
      <header className='topbar flex items-center gap-2 px-5 py-3'>
        <div className='flex items-center gap-2'>
          <img className='brand-logo' src={logo} alt='Minihub EDA' />
          <span className='text-sm font-semibold tracking-wide'>Minihub EDA</span>
          <Badge variant='secondary' className='ml-1 text-xs'>v1.0.0</Badge>
        </div>
        <div className='flex-1' />
        <PluginTopbarButtons placement='home.topbar' />
        {updInfo && (
          <Button variant='outline' size='sm' className='text-primary' title={'发现新版本 v' + updInfo.latest + '，点击打开发布页'} onClick={() => void window.minihub.updater.open(updInfo.url)}>
            <Download className='h-3.5 w-3.5' />新版本 v{updInfo.latest}
          </Button>
        )}
      </header>

      {/* 插件栏：位置选为「主界面插件栏」的插件前端入口，装了这类插件后这里会多出对应按钮 */}
      <PluginFrontendBar placement='home.bar' />

      <div className='flex min-h-0 flex-1'>
        <aside className='flex w-[64px] shrink-0 flex-col items-center gap-1.5 border-r border-border py-4'>
          <Button
            variant='ghost'
            className={'h-auto w-12 flex-col gap-1 rounded-lg py-2 text-xs [&_svg]:h-[18px] [&_svg]:w-[18px] ' + (page === 'projects' ? 'bg-[color:var(--accent-soft)] text-primary hover:bg-[color:var(--accent-soft)]' : 'text-muted-foreground')}
            title='首页'
            onClick={() => setPage('projects')}
          >
            <FolderOpen />
            <span>首页</span>
          </Button>
          <Button
            variant='ghost'
            className={'h-auto w-12 flex-col gap-1 rounded-lg py-2 text-xs [&_svg]:h-[18px] [&_svg]:w-[18px] ' + (page === 'explore' ? 'bg-[color:var(--accent-soft)] text-primary hover:bg-[color:var(--accent-soft)]' : 'text-muted-foreground')}
            title='项目广场'
            onClick={() => setPage('explore')}
          >
            <Compass />
            <span>广场</span>
          </Button>
          <Button
            variant='ghost'
            className={'relative h-auto w-12 flex-col gap-1 rounded-lg py-2 text-xs [&_svg]:h-[18px] [&_svg]:w-[18px] ' + (page === 'plugins' ? 'bg-[color:var(--accent-soft)] text-primary hover:bg-[color:var(--accent-soft)]' : 'text-muted-foreground')}
            title={cloudMissing > 0 ? '插件生态 · 有 ' + cloudMissing + ' 个云端插件待下载' : '插件生态'}
            onClick={() => setPage('plugins')}
          >
            <Puzzle />
            <span>插件</span>
            {cloudMissing > 0 && (
              <span className='absolute right-1 top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground shadow'>
                {cloudMissing > 99 ? '99+' : cloudMissing}
              </span>
            )}
          </Button>
          <Button
            variant='ghost'
            className={'h-auto w-12 flex-col gap-1 rounded-lg py-2 text-xs [&_svg]:h-[18px] [&_svg]:w-[18px] ' + (page === 'appearance' ? 'bg-[color:var(--accent-soft)] text-primary hover:bg-[color:var(--accent-soft)]' : 'text-muted-foreground')}
            title='外观美化 · 壁纸、风格、护眼、缩放'
            onClick={() => setPage('appearance')}
          >
            <Palette />
            <span>外观</span>
          </Button>
          <PluginRegion region='home.sidebar' />
          <div className='flex-1' />
          <Button
            variant='ghost'
            className='h-auto w-12 flex-col gap-1 rounded-lg py-2 text-xs text-muted-foreground [&_svg]:h-[18px] [&_svg]:w-[18px]'
            title='设置'
            onClick={() => setSettingsOpen(true)}
          >
            <Settings />
            <span>设置</span>
          </Button>
          <Button
            variant='ghost'
            className='h-auto w-12 flex-col gap-1 rounded-lg py-2 text-xs text-muted-foreground [&_svg]:h-[18px] [&_svg]:w-[18px]'
            title='我的'
            onClick={() => setAccountOpen(true)}
          >
            <CircleUser />
            <span>我的</span>
          </Button>
        </aside>
        <main className='home-main min-w-0 flex-1 overflow-y-auto px-10 py-7'>
        <PluginRegion region='home.main' />
        {page === 'points' ? (
          <PointsView />
        ) : page === 'plugins' ? (
          <PluginsView onOpenStudio={() => setStudioOpen(true)} onCloudMissingChange={setCloudMissing} refreshToken={pluginsRefreshKey} />
        ) : page === 'appearance' ? (
          <AppearanceView onOpenSettings={() => setSettingsOpen(true)} onOpenPlugins={() => setPage('plugins')} />
        ) : page === 'projects' ? (
        <>
        <Card className='hero mb-6'>
          <div className='hero-main'>
            <Badge variant='secondary' className='mb-3 bg-[color:var(--accent-soft)] text-primary'>板级 EDA · 轻量 · 云端同步</Badge>
            <h1>{greet}，{user.name}</h1>
            <p>画板、走线、放元件，导入导出 Gerber —— 都在一个窗口里完成。</p>
            <div className='hero-actions'>
              <Button size='lg' onClick={() => setNewOpen(true)}><Plus />新建项目</Button>
              <Button size='lg' variant='outline' onClick={() => setImportOpen(true)}><Upload />导入 Gerber / ZIP</Button>
              <Button size='lg' variant='ghost' onClick={openJoin}><UserPlus />加入多人项目</Button>
            </div>
          </div>
          <div className='hero-stats'>
            {([
              ['项目', String(projects.length)],
              ['元件', String(totalFootprints)],
              ['走线', String(totalTraces)],
              ['最近更新', latest ? fmtDate(latest).slice(5, 16) : '—']
            ] as [string, string][]).map(([label, value]) => (
              <Card key={label} className='stat flex flex-col justify-center gap-1 rounded-xl border-border bg-[var(--bg-panel)] px-4 py-3'>
                <b>{value}</b>
                <span>{label}</span>
              </Card>
            ))}
          </div>
        </Card>

        {error && (
          <Alert variant='destructive' className='mb-3.5 cursor-pointer' onClick={() => setError('')} title='点击关闭'>
            <AlertTriangle />
            <span>操作失败：{error}</span>
          </Alert>
        )}

        <div className='section-head mb-3.5 mt-1.5 flex flex-wrap items-center gap-3'>
          <span className='flex items-center gap-2 text-base font-semibold'><FolderOpen className='h-4 w-4 text-primary' />项目</span>
          <span className='section-sub text-[13px] text-muted-foreground'>{filtered.length === projects.length ? projects.length : filtered.length + ' / ' + projects.length} 个项目 · 数据保存在云端（随账号同步）</span>
          <div className='ml-auto flex flex-wrap items-center gap-2'>
            <div className='relative'>
              <Search className='pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground' />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder='搜索项目名称…' className='h-8 w-[200px] pl-8 text-xs' />
            </div>
            <div className='flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5'>
              {([['all', '全部'], ['personal', '个人'], ['collab', '合作项目']] as const).map(([k, label]) => (
                <Button key={k} size='sm' variant={filter === k ? 'default' : 'ghost'} className='h-7 px-2.5 text-xs' onClick={() => setFilter(k)}>{label}</Button>
              ))}
            </div>
          </div>
        </div>

        {projects.length === 0 ? (
          <Card className='flex flex-col items-center gap-2 border-dashed border-border bg-transparent px-6 py-14 text-center'>
            <div className='grid h-12 w-12 place-items-center rounded-xl bg-[color:var(--accent-soft)] text-primary'><Layers className='h-6 w-6' /></div>
            <p className='text-sm font-medium'>还没有项目</p>
            <p className='max-w-md text-xs leading-relaxed text-muted-foreground'>点击「新建项目」开始画板，或「导入 Gerber」把已有的 Gerber 转成可编辑的板子。</p>
            <Button size='sm' className='mt-2' onClick={() => setNewOpen(true)}><Plus />新建项目</Button>
          </Card>
        ) : filtered.length === 0 ? (
          <Card className='flex flex-col items-center gap-1.5 border-dashed border-border bg-transparent px-6 py-10 text-center'>
            <Search className='h-5 w-5 text-muted-foreground' />
            <p className='text-sm font-medium'>没有匹配的项目</p>
            <p className='text-xs text-muted-foreground'>换个关键词，或切回「全部」看看。</p>
          </Card>
        ) : (
          <div className='card-grid'>
            {filtered.map((p) => (
              <Card key={p.id} className='group relative flex cursor-pointer flex-col overflow-hidden p-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary hover:shadow-xl' onClick={() => void openProject(p.id)}>
                <BoardPreview preview={p.preview} />
                <div className='flex flex-1 flex-col px-4 pb-2 pt-3.5'>
                  <div className='flex items-center justify-between gap-2'>
                    <CardTitle className='truncate text-sm'>{p.name}</CardTitle>
                    {p.collab ? (
                      <Badge variant='secondary' className='shrink-0 gap-1 font-normal text-primary' title={p.ownerName ? '所有者：' + p.ownerName : undefined}><Users className='h-3 w-3' />合作 · {p.memberCount ?? 1} 人</Badge>
                    ) : (
                      <Badge variant='secondary' className='shrink-0 font-normal text-muted-foreground'>个人</Badge>
                    )}
                  </div>
                  <div className='mt-1 text-xs text-muted-foreground'>更新于 {fmtDate(p.updatedAt)}</div>
                  {p.collab && (
                    <div className='mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground'>
                      {p.ownerName && <span>所有者 {p.ownerName}</span>}
                      {p.role === 'owner' && p.teamCode && <span>团队码 <b className='font-mono tracking-wider text-foreground'>{p.teamCode}</b></span>}
                      {p.role === 'read' ? (
                        <Badge variant='secondary' className='h-4 px-1.5 text-xs font-normal text-muted-foreground'>只读</Badge>
                      ) : p.role === 'edit' ? (
                        <Badge variant='secondary' className='h-4 px-1.5 text-xs font-normal text-primary'>可编辑</Badge>
                      ) : null}
                    </div>
                  )}
                  <div className='mt-2.5 flex flex-wrap gap-1.5'>
                    <Badge variant='secondary' className='font-normal'>{p.stats.footprints} 元件</Badge>
                    <Badge variant='secondary' className='font-normal'>{p.stats.traces} 走线</Badge>
                    <Badge variant='secondary' className='font-normal'>{p.stats.copper} 铜区</Badge>
                  </div>
                </div>
                {(p.role ?? 'owner') === 'owner' && (
                <div
                  className='pointer-events-none absolute bottom-2 right-2 flex gap-1 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100'
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button size='sm' variant='secondary' title='重命名' aria-label='重命名' className='h-7 w-7 p-0 text-muted-foreground shadow-sm hover:text-primary' onClick={() => setRenameTarget(p)}><Pencil className='h-3.5 w-3.5' /></Button>
                  <Button size='sm' variant='secondary' title='删除' aria-label='删除' className='h-7 w-7 p-0 text-muted-foreground shadow-sm hover:text-destructive' onClick={() => setDeleteTarget(p)}>
                    <Trash2 className='h-3.5 w-3.5' />
                  </Button>
                </div>
                )}
              </Card>
            ))}
          </div>
        )}

        </>
        ) : (
          <ExploreView />
        )}
        </main>
      </div>

      {joinOpen && (
        <Dialog open onOpenChange={(o) => { if (!o) setJoinOpen(false) }}>
          <DialogContent className='sm:max-w-md'>
            <DialogHeader>
              <DialogTitle>加入多人项目</DialogTitle>
            </DialogHeader>
            <div className='text-xs leading-relaxed text-muted-foreground'>输入项目所有者给你的团队码（8 位字母数字）。验证通过后，该项目会出现在你的项目列表里。</div>
            <Input autoFocus value={joinCode} placeholder='例如 AB3D7KQ2' className='font-mono uppercase tracking-widest' onChange={(e) => { setJoinCode(e.target.value.toUpperCase()); setJoinErr('') }} onKeyDown={(e) => { if (e.key === 'Enter') void joinProject() }} />
            {joinErr && <div className='text-xs text-destructive'>{joinErr}</div>}
            {joinOk && <div className='text-xs text-primary'>{joinOk}</div>}
            <DialogFooter>
              <Button variant='outline' onClick={() => setJoinOpen(false)}>关闭</Button>
              <Button disabled={joinBusy || !joinCode.trim()} onClick={() => void joinProject()}>{joinBusy ? '验证中…' : '验证并加入'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        theme={theme}
        onThemeChange={onThemeChange}
        bgStyle={bgStyle}
        onBgStyle={onBgStyle}
      />

      <AccountDialog
        open={accountOpen}
        onOpenChange={setAccountOpen}
        user={user}
        onUserChange={onUserChange}
        onLogout={onLogout}
      />

      {studioOpen && (
        <PluginStudioView
          onBack={() => {
            setStudioOpen(false)
            setPluginsRefreshKey((k) => k + 1)
            void refreshCloudMissing()
          }}
        />
      )}

      {newOpen && <NameModal title='新建项目' initial='' onConfirm={(n) => void createProject(n)} onClose={() => setNewOpen(false)} />}
      {renameTarget && <NameModal title='重命名项目' initial={renameTarget.name} onConfirm={(n) => void renameProject(n)} onClose={() => setRenameTarget(null)} />}
      {importOpen && <ImportDialog onDone={(n, d, info) => void handleImportDone(n, d, info)} onClose={() => setImportOpen(false)} />}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null) }}
        title='删除项目'
        description={'确定删除项目「' + (deleteTarget?.name ?? '') + '」？此操作不可恢复。'}
        confirmText='删除'
        destructive
        onConfirm={() => void deleteProject()}
      />
      {busy && (
        <Dialog open>
          <DialogContent className='pointer-events-none flex w-[260px] max-w-[260px] items-center justify-center gap-2 p-5 text-sm shadow-xl'>
            <DialogTitle className='sr-only'>处理中</DialogTitle>
            <span className='h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent' />
            处理中…
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}