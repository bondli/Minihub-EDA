import { useCallback, useEffect, useId, useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import type { ProjectSummary, AuthUser } from '@/types/ipc'
import ImportDialog from '@/gerber/ImportDialog'
import { sampleDocument } from './sample'
import logo from '@/assets/logo.png'
import '@/styles/home.css'

interface HomeViewProps {
  theme: 'dark' | 'light'
  bgStyle: 'black' | 'soft' | 'glass'
  onBgStyle: (v: 'black' | 'soft' | 'glass') => void
  onToggleTheme: () => void
  onOpen: (id: string, doc: PcbDocument, sch: SchDocument) => void
  user: AuthUser
  onAccount: () => void
}

function NameModal({ title, initial, onConfirm, onClose }: { title: string; initial: string; onConfirm: (n: string) => void; onClose: () => void }): JSX.Element {
  const [v, setV] = useState(initial)
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        <div className="field" style={{ marginTop: 12 }}>
          <input type="text" value={v} autoFocus onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && v.trim() && onConfirm(v.trim())} />
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" disabled={!v.trim()} onClick={() => onConfirm(v.trim())}>确定</button>
        </div>
      </div>
    </div>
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
          <linearGradient id={'bg-' + uid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#15263f" />
            <stop offset="0.55" stopColor="#0c1728" />
            <stop offset="1" stopColor="#091320" />
          </linearGradient>
          <linearGradient id={'bd-' + uid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#1a3950" />
            <stop offset="1" stopColor="#0d2133" />
          </linearGradient>
          <linearGradient id={'cu-' + uid} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#e88a5f" />
            <stop offset="1" stopColor="#f3b57e" />
          </linearGradient>
          <pattern id={'g-' + uid} width={maxDim * 0.07} height={maxDim * 0.07} patternUnits="userSpaceOnUse">
            <circle cx={maxDim * 0.035} cy={maxDim * 0.035} r={maxDim * 0.0045} fill="#8fb4e6" fillOpacity={0.15} />
          </pattern>
        </defs>
        <rect x={minX - pad} y={minY - pad} width={vw} height={vh} fill={'url(#bg-' + uid + ')'} />
        <rect x={minX - pad} y={minY - pad} width={vw} height={vh} fill={'url(#g-' + uid + ')'} />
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

export default function HomeView({ theme, bgStyle, onBgStyle, onToggleTheme, onOpen, user, onAccount }: HomeViewProps): JSX.Element {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [newOpen, setNewOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<ProjectSummary | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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

  const deleteProject = async (id: string): Promise<void> => {
    if (confirmId !== id) {
      setConfirmId(id)
      return
    }
    setConfirmId(null)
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
    <div className="home">
      <div className="topbar">
        <div className="brand">
          <img className="brand-logo" src={logo} alt="Minihub EDA" />
          Minihub EDA
        </div>
        <div className="spacer" />
        <select className="bg-select" value={bgStyle} onChange={(e) => onBgStyle(e.target.value as 'black' | 'soft' | 'glass')} title="窗口背景样式">
          <option value="black">背景 · 原版黑</option>
          <option value="soft">背景 · 半透明</option>
          <option value="glass">背景 · 高透明</option>
        </select>
        <button className="btn ghost" onClick={onToggleTheme}>{theme === 'dark' ? '浅色' : '深色'}</button>
        <button className="btn" onClick={() => setImportOpen(true)}>导入 Gerber</button>
        <button className="btn primary" onClick={() => setNewOpen(true)}>新建项目</button>
        <button className="account-chip" onClick={onAccount} title="我的">
          <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
          <span className="account-chip-name">{user.name}</span>
        </button>
      </div>

      <div className="home-main">
        <section className="hero">
          <div className="hero-main">
            <div className="hero-kicker">板级 EDA · 轻量 · 本地</div>
            <h1>{greet}，{user.name}</h1>
            <p>画板、走线、放元件，导入导出 Gerber —— 都在一个窗口里完成。</p>
            <div className="hero-actions">
              <button className="btn primary big" onClick={() => setNewOpen(true)}>＋ 新建项目</button>
              <button className="btn big" onClick={() => setImportOpen(true)}>导入 Gerber / ZIP</button>
              <button className="btn big ghost" onClick={() => void createSample()}>创建示例板</button>
            </div>
          </div>
          <div className="hero-stats">
            <div className="stat"><b>{projects.length}</b><span>项目</span></div>
            <div className="stat"><b>{totalFootprints}</b><span>元件</span></div>
            <div className="stat"><b>{totalTraces}</b><span>走线</span></div>
            <div className="stat"><b>{latest ? fmtDate(latest).slice(5, 16) : '—'}</b><span>最近更新</span></div>
          </div>
        </section>

        {error && (
          <div className="error-banner" onClick={() => setError('')} title="点击关闭">
            操作失败：{error}
          </div>
        )}

        <div className="section-head">
          <span className="section-title">项目</span>
          <span className="section-sub">{projects.length} 个项目 · 数据保存在本机</span>
        </div>

        {projects.length === 0 ? (
          <div className="empty-state">
            <div className="big">◻</div>
            <p style={{ color: 'var(--text-dim)' }}>还没有项目</p>
            <p>点击「新建项目」开始画板，或「导入 Gerber」把已有的 Gerber 转成可编辑的板子。</p>
          </div>
        ) : (
          <div className="card-grid">
            {projects.map((p) => (
              <div className="card project-card" key={p.id} onClick={() => void openProject(p.id)}>
                <BoardPreview preview={p.preview} />
                <div className="card-body">
                  <div className="card-title">{p.name}</div>
                  <div className="card-date">更新于 {fmtDate(p.updatedAt)}</div>
                  <div className="card-meta">
                    <span className="meta-chip">{p.stats.footprints} 元件</span>
                    <span className="meta-chip">{p.stats.traces} 走线</span>
                    <span className="meta-chip">{p.stats.copper} 铜区</span>
                  </div>
                </div>
                <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                  <button className="btn" onClick={() => setRenameTarget(p)}>重命名</button>
                  <button
                    className={'btn ' + (confirmId === p.id ? 'danger' : 'ghost')}
                    onClick={() => void deleteProject(p.id)}
                  >
                    {confirmId === p.id ? '确认删除？' : '删除'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="feature-row">
          <div className="feature-card">
            <div className="feature-ico">◫</div>
            <div className="feature-title">元件库</div>
            <div className="feature-desc">17 个内置封装（0603 / 0805 / SOIC-8 / SOT-23 / 排针…），按分类浏览、带封装预览。</div>
          </div>
          <div className="feature-card">
            <div className="feature-ico">⇄</div>
            <div className="feature-title">Gerber 导入 / 导出</div>
            <div className="feature-desc">支持 ZIP 导入、钻孔表检测；导出 RS-274X 与 Gerber X2，含 Excellon 钻孔。</div>
          </div>
          <div className="feature-card">
            <div className="feature-ico">✦</div>
            <div className="feature-title">内置 Agent</div>
            <div className="feature-desc">接口已预留（读板 / 改线 / 放元件 / 测试），编辑器右上角已留入口。</div>
          </div>
        </div>
      </div>

      {newOpen && <NameModal title="新建项目" initial="" onConfirm={(n) => void createProject(n)} onClose={() => setNewOpen(false)} />}
      {renameTarget && <NameModal title="重命名项目" initial={renameTarget.name} onConfirm={(n) => void renameProject(n)} onClose={() => setRenameTarget(null)} />}
      {importOpen && <ImportDialog onDone={(n, d) => void handleImportDone(n, d)} onClose={() => setImportOpen(false)} />}
      {busy && <div className="modal-backdrop"><div className="modal" style={{ width: 260 }}>处理中…</div></div>}
    </div>
  )
}
