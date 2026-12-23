// 用途：首页：顶栏、Hero 统计、项目卡片(PCB 缩略预览)、新建/重命名 Dialog、导入/删除、功能卡；全部用 shadcn 组件。
import { useCallback, useEffect, useId, useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import type { ProjectSummary, AuthUser, UpdateInfo } from '@/types/ipc'
import ImportDialog from '@/gerber/ImportDialog'
import { sampleDocument } from './sample'
import ExploreView from './ExploreView'
import PointsView from './PointsView'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Alert } from '@/components/ui/alert'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Plus, Upload, Sparkles, Pencil, Trash2, Layers, Replace, Bot, FolderOpen, Compass, Settings, CircleUser, Download, AlertTriangle, Coins } from 'lucide-react'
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
      <rect x={minX} y={minY} width={bw} height={bh} rx={maxDim * 0.03} fill={'url(#bd-' + uid + ')'} stroke="#9db2d0" strokeOpacity={0.55} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
    ) : (
      <polygon points={first.map((p) => p[0] + ',' + p[1]).join(' ')} fill={'url(#bd-' + uid + ')'} stroke="#9db2d0" strokeOpacity={0.55} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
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
            <stop offset="0" stopColor="#1a3950" />
            <stop offset="1" stopColor="#0d2133" />
          </linearGradient>
          <linearGradient id={'cu-' + uid} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#e88a5f" />
            <stop offset="1" stopColor="#f3b57e" />
          </linearGradient>
        </defs>
        {board}
        {first && isRect && (
          <rect x={minX + maxDim * 0.022} y={minY + maxDim * 0.022} width={bw - maxDim * 0.044} height={bh - maxDim * 0.044} rx={maxDim * 0.022} fill="none" stroke="#7fb0e0" strokeOpacity={0.14} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        )}
        {routes.map((d, i) => (
          <path key={'r' + i} d={d} fill="none" stroke="#e08a63" strokeOpacity={0.6} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        ))}
        {preview.outline.slice(1).map((poly, i) => (
          <polyline key={'o' + i} points={poly.map((p) => p[0] + ',' + p[1]).join(' ')} fill="none" stroke="#9db2d0" strokeOpacity={0.5} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        ))}
        {preview.parts.map((p, i) => (
          <g key={'p' + i}>
            <rect x={p[0] - chip * 0.62} y={p[1] - chip * 0.42} width={chip * 1.24} height={chip * 0.84} rx={chip * 0.2} fill="#0c1522" stroke="#a8b8cc" strokeOpacity={0.6} strokeWidth={1.1} vectorEffect="non-scaling-stroke" />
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
  const [page, setPage] = useState<'projects' | 'explore' | 'points'>('projects')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [updInfo, setUpdInfo] = useState<UpdateInfo | null>(null)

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

  const createSample = async (): Promise<void> => {
    setBusy(true)
    try {
      const id = await window.minihub.projects.create('示例板')
      const doc = sampleDocument('示例板')
      await window.minihub.projects.save(id, doc)
      const sch = await loadSch(id)
      onOpen(id, doc, sch)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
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

  const handleImportDone = async (name: string, doc: PcbDocument): Promise<void> => {
    setImportOpen(false)
    setBusy(true)
    try {
      const id = await window.minihub.projects.create(name)
      await window.minihub.projects.save(id, doc)
      const sch = await loadSch(id)
      onOpen(id, doc, sch)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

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
          <Badge variant='secondary' className='ml-1 text-[10px]'>v0.3.1</Badge>
        </div>
        <div className='flex-1' />
        {updInfo && (
          <Button variant='outline' size='sm' className='text-primary' title={'发现新版本 v' + updInfo.latest + '，点击打开发布页'} onClick={() => void window.minihub.updater.open(updInfo.url)}>
            <Download className='h-3.5 w-3.5' />新版本 v{updInfo.latest}
          </Button>
        )}
        <Button variant='outline' size='sm' onClick={() => setImportOpen(true)}><Upload />导入 Gerber</Button>
        <Button size='sm' onClick={() => setNewOpen(true)}><Plus />新建项目</Button>
      </header>

      <div className='flex min-h-0 flex-1'>
        <aside className='flex w-[64px] shrink-0 flex-col items-center gap-1.5 border-r border-border py-4'>
          <Button
            variant='ghost'
            className={'h-auto w-12 flex-col gap-1 rounded-lg py-2 text-[10.5px] [&_svg]:h-[18px] [&_svg]:w-[18px] ' + (page === 'projects' ? 'bg-[color:var(--accent-soft)] text-primary hover:bg-[color:var(--accent-soft)]' : 'text-muted-foreground')}
            title='首页'
            onClick={() => setPage('projects')}
          >
            <FolderOpen />
            <span>首页</span>
          </Button>
          <Button
            variant='ghost'
            className={'h-auto w-12 flex-col gap-1 rounded-lg py-2 text-[10.5px] [&_svg]:h-[18px] [&_svg]:w-[18px] ' + (page === 'explore' ? 'bg-[color:var(--accent-soft)] text-primary hover:bg-[color:var(--accent-soft)]' : 'text-muted-foreground')}
            title='项目广场'
            onClick={() => setPage('explore')}
          >
            <Compass />
            <span>广场</span>
          </Button>
          <div className='flex-1' />
          <Button
            variant='ghost'
            className={'h-auto w-12 flex-col gap-1 rounded-lg py-2 text-[10.5px] [&_svg]:h-[18px] [&_svg]:w-[18px] ' + (page === 'points' ? 'bg-[color:var(--accent-soft)] text-primary hover:bg-[color:var(--accent-soft)]' : 'text-muted-foreground')}
            title='积分'
            onClick={() => setPage('points')}
          >
            <Coins />
            <span>积分</span>
          </Button>
          <Button
            variant='ghost'
            className='h-auto w-12 flex-col gap-1 rounded-lg py-2 text-[10.5px] text-muted-foreground [&_svg]:h-[18px] [&_svg]:w-[18px]'
            title='设置'
            onClick={() => setSettingsOpen(true)}
          >
            <Settings />
            <span>设置</span>
          </Button>
          <Button
            variant='ghost'
            className='h-auto w-12 flex-col gap-1 rounded-lg py-2 text-[10.5px] text-muted-foreground [&_svg]:h-[18px] [&_svg]:w-[18px]'
            title='我的'
            onClick={() => setAccountOpen(true)}
          >
            <CircleUser />
            <span>我的</span>
          </Button>
        </aside>
        <main className='home-main min-w-0 flex-1 overflow-y-auto px-10 py-7'>
        {page === 'points' ? (
          <PointsView />
        ) : page === 'projects' ? (
        <>
        <Card className='hero mb-6'>
          <div className='hero-main'>
            <Badge variant='secondary' className='mb-3 border-[#40f0d033] bg-[color:var(--accent-soft)] text-primary'>板级 EDA · 轻量 · 云端同步</Badge>
            <h1>{greet}，{user.name}</h1>
            <p>画板、走线、放元件，导入导出 Gerber；内置 Agent 帮你看板、检查、改线 —— 都在一个窗口里完成。</p>
            <div className='hero-actions'>
              <Button size='lg' onClick={() => setNewOpen(true)}><Plus />新建项目</Button>
              <Button size='lg' variant='outline' onClick={() => setImportOpen(true)}><Upload />导入 Gerber / ZIP</Button>
              <Button size='lg' variant='ghost' onClick={() => void createSample()}><Sparkles />创建示例板</Button>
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

        <div className='section-head mb-3.5 mt-1.5 flex items-baseline gap-3'>
          <span className='flex items-center gap-2 text-base font-semibold'><FolderOpen className='h-4 w-4 text-primary' />项目</span>
          <span className='section-sub text-[12.5px] text-muted-foreground'>{projects.length} 个项目 · 数据保存在云端（随账号同步）</span>
        </div>

        {projects.length === 0 ? (
          <Card className='flex flex-col items-center gap-2 border-dashed border-border bg-transparent px-6 py-14 text-center'>
            <div className='grid h-12 w-12 place-items-center rounded-xl bg-[color:var(--accent-soft)] text-primary'><Layers className='h-6 w-6' /></div>
            <p className='text-sm font-medium'>还没有项目</p>
            <p className='max-w-md text-xs leading-relaxed text-muted-foreground'>点击「新建项目」开始画板，或「导入 Gerber」把已有的 Gerber 转成可编辑的板子。</p>
            <Button size='sm' className='mt-2' onClick={() => setNewOpen(true)}><Plus />新建项目</Button>
          </Card>
        ) : (
          <div className='card-grid'>
            {projects.map((p) => (
              <Card key={p.id} className='group relative flex cursor-pointer flex-col overflow-hidden p-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary hover:shadow-xl' onClick={() => void openProject(p.id)}>
                <BoardPreview preview={p.preview} />
                <div className='flex flex-1 flex-col px-4 pb-2 pt-3.5'>
                  <div className='flex items-center justify-between gap-2'>
                    <CardTitle className='truncate text-sm'>{p.name}</CardTitle>
                  </div>
                  <div className='mt-1 text-[11.5px] text-muted-foreground'>更新于 {fmtDate(p.updatedAt)}</div>
                  <div className='mt-2.5 flex flex-wrap gap-1.5'>
                    <Badge variant='secondary' className='font-normal'>{p.stats.footprints} 元件</Badge>
                    <Badge variant='secondary' className='font-normal'>{p.stats.traces} 走线</Badge>
                    <Badge variant='secondary' className='font-normal'>{p.stats.copper} 铜区</Badge>
                  </div>
                </div>
                <div
                  className='pointer-events-none absolute bottom-2 right-2 flex gap-1 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100'
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button size='sm' variant='secondary' title='重命名' aria-label='重命名' className='h-7 w-7 p-0 text-muted-foreground shadow-sm hover:text-primary' onClick={() => setRenameTarget(p)}><Pencil className='h-3.5 w-3.5' /></Button>
                  <Button size='sm' variant='secondary' title='删除' aria-label='删除' className='h-7 w-7 p-0 text-muted-foreground shadow-sm hover:text-destructive' onClick={() => setDeleteTarget(p)}>
                    <Trash2 className='h-3.5 w-3.5' />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}

        <div className='mt-7 grid gap-3.5 md:grid-cols-3'>
          {[
            { icon: Layers, title: '元件库 · 自定义', desc: '17 个内置封装（0603 / 0805 / SOIC-8 / SOT-23 / 排针…），支持搜索与分类；也可以画自己的焊盘做自定义元件。' },
            { icon: Replace, title: 'Gerber 导入 / 导出', desc: '支持 ZIP 导入与钻孔表检测；导出 RS-274X 与 Gerber X2，含 Excellon 钻孔。' },
            { icon: Bot, title: '内置 Agent', desc: '22 个工具：读板、设计检查、走线、放元件、改网络；可接 OpenAI 兼容模型，亦可离线指令模式。' }
          ].map((f) => (
            <Card key={f.title} className='p-0 shadow-none'>
              <CardHeader className='flex-row items-center gap-3 space-y-0 px-4 pb-2 pt-4'>
                <div className='grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[color:var(--accent-soft)] text-primary'><f.icon className='h-[18px] w-[18px]' /></div>
                <CardTitle className='text-[13.5px]'>{f.title}</CardTitle>
              </CardHeader>
              <CardContent className='px-4 pb-4 pt-0 text-xs leading-relaxed text-muted-foreground'>{f.desc}</CardContent>
            </Card>
          ))}
        </div>
        </>
        ) : (
          <ExploreView />
        )}
        </main>
      </div>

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

      {newOpen && <NameModal title='新建项目' initial='' onConfirm={(n) => void createProject(n)} onClose={() => setNewOpen(false)} />}
      {renameTarget && <NameModal title='重命名项目' initial={renameTarget.name} onConfirm={(n) => void renameProject(n)} onClose={() => setRenameTarget(null)} />}
      {importOpen && <ImportDialog onDone={(n, d) => void handleImportDone(n, d)} onClose={() => setImportOpen(false)} />}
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