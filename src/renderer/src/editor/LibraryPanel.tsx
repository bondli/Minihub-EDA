// 用途：元件库面板：搜索、分类、封装缩略 SVG；自定义元件编辑器（名称/位号前缀 + 焊盘编辑器）。
import { useMemo, useState } from 'react'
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

function CustomModal({ onSave, onClose }: { onSave: (c: LibraryComponent) => void; onClose: () => void }): JSX.Element {
  const [name, setName] = useState('')
  const [prefix, setPrefix] = useState('U')
  const [value, setValue] = useState('')
  const [pads, setPads] = useState<PadRow[]>([{ shape: 'rect', w: 1.5, h: 1.5, x: 0, y: 0, drill: 0 }])

  const setPad = (i: number, patch: Partial<PadRow>): void => {
    setPads((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  }

  const save = (): void => {
    const nm = name.trim() || '自定义元件'
    const specs: LibraryPadSpec[] = pads.map((p, i) => ({
      shape: p.shape,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      drill: p.drill > 0 ? p.drill : undefined,
      pin: String(i + 1)
    }))
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const p of pads) {
      minX = Math.min(minX, p.x - p.w / 2)
      maxX = Math.max(maxX, p.x + p.w / 2)
      minY = Math.min(minY, p.y - p.h / 2)
      maxY = Math.max(maxY, p.y + p.h / 2)
    }
    const m = 0.4
    const silk: Point[] = [
      { x: minX - m, y: minY - m },
      { x: maxX + m, y: minY - m },
      { x: maxX + m, y: maxY + m },
      { x: minX - m, y: maxY + m }
    ]
    const comp: LibraryComponent = {
      id: 'custom-' + Date.now().toString(36),
      category: 'custom',
      refPrefix: prefix.trim() || 'U',
      name: nm,
      value: value.trim() || nm,
      footprint: { name: nm, pads: specs, silkscreen: [silk] },
      params: { 封装: nm, 来源: '自定义', 焊盘数: String(pads.length) },
      tags: ['自定义']
    }
    onSave(comp)
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 'min(640px, 94vw)', maxHeight: '86vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <h3>自定义元件（封装）</h3>
        <p className="hint">填写名称与位号前缀，逐个添加焊盘（单位 mm，坐标为相对元件中心的偏移）。保存后会出现在元件库「自定义」分类里，可直接放到 PCB。</p>
        <div className="row" style={{ gap: 10 }}>
          <div className="field" style={{ flex: 1 }}><label>名称</label><input type="text" value={name} placeholder="例如 我的传感器" onChange={(e) => setName(e.target.value)} /></div>
          <div className="field" style={{ width: 90 }}><label>位号前缀</label><input type="text" value={prefix} onChange={(e) => setPrefix(e.target.value)} /></div>
          <div className="field" style={{ width: 120 }}><label>默认值</label><input type="text" value={value} onChange={(e) => setValue(e.target.value)} /></div>
        </div>
        <div className="custom-pads">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <b>焊盘（{pads.length}）</b>
            <button className="btn" onClick={() => setPads((ps) => [...ps, { shape: 'rect', w: 1.5, h: 1.5, x: (ps.length % 2 ? 1 : -1) * 1.5, y: 0, drill: 0 }])}>＋ 焊盘</button>
          </div>
          {pads.map((p, i) => (
            <div key={i} className="row custom-pad-row">
              <span className="prop-label" style={{ width: 40 }}>#{i + 1}</span>
              <select value={p.shape} onChange={(e) => setPad(i, { shape: e.target.value as PadRow['shape'] })}>
                <option value="rect">矩形</option>
                <option value="circle">圆形</option>
                <option value="oval">椭圆</option>
              </select>
              <label className="mini-lbl">宽<input type="number" step={0.1} value={p.w} onChange={(e) => setPad(i, { w: parseFloat(e.target.value) || 0 })} /></label>
              <label className="mini-lbl">高<input type="number" step={0.1} value={p.h} onChange={(e) => setPad(i, { h: parseFloat(e.target.value) || 0 })} /></label>
              <label className="mini-lbl">X<input type="number" step={0.1} value={p.x} onChange={(e) => setPad(i, { x: parseFloat(e.target.value) || 0 })} /></label>
              <label className="mini-lbl">Y<input type="number" step={0.1} value={p.y} onChange={(e) => setPad(i, { y: parseFloat(e.target.value) || 0 })} /></label>
              <label className="mini-lbl">孔<input type="number" step={0.1} value={p.drill} onChange={(e) => setPad(i, { drill: parseFloat(e.target.value) || 0 })} /></label>
              <button className="icon-btn" disabled={pads.length <= 1} title="删除焊盘" onClick={() => setPads((ps) => ps.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
        </div>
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
      {modal && <CustomModal onSave={addCustom} onClose={() => setModal(false)} />}
    </div>
  )
}