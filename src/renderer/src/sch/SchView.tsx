// 用途：原理图工作区：工具栏/选项栏、符号库面板、属性面板、撤销重做、自动保存、更新到 PCB。
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { SchDocument, SchKind } from '@/types/sch'
import { schReducer, type SchAction } from './schStore'
import { SCH_SYMBOLS } from './symbols'
import SchCanvas, { type SchTool } from './SchCanvas'
import '@/styles/editor.css'

interface SchViewProps {
  projectId: string
  initialDoc: SchDocument
  theme: 'dark' | 'light'
  onSyncToPcb: (comps: SchDocument['components']) => void
}

const HINT: Record<SchTool, string> = {
  select: '选择：左键选中 / 拖动元件 · 右键删除 · R 旋转 · Delete 删除',
  place: '放置：在左侧选符号，左键放在画布 · 右键 / Esc 退出',
  wire: '导线：点引脚或空白开始 · 按住拖到终点松手完成 · 右键 / 双击 完成（留在导线工具）· Backspace 回退 · Esc 回选择',
  label: '网络标签：左键放置 · Esc 退出'
}

export default function SchView({ projectId, initialDoc, theme, onSyncToPcb }: SchViewProps): JSX.Element {
  const [doc, rawDispatch] = useReducer(schReducer, initialDoc)
  const [tool, setTool] = useState<SchTool>('select')
  const [placement, setPlacement] = useState<SchKind | null>(null)
  const [labelText, setLabelText] = useState('N1')
  const [grid, setGrid] = useState(2.5)
  const [selection, setSelection] = useState<Set<string>>(new Set())
  const [fitSignal, setFitSignal] = useState(0)
  const [status, setStatus] = useState('就绪')
  const [saveState, setSaveState] = useState<'saved' | 'dirty'>('saved')

  const docRef = useRef(doc)
  docRef.current = doc
  const historyRef = useRef<SchDocument[]>([])
  const redoRef = useRef<SchDocument[]>([])

  const applyDispatch = useCallback((a: SchAction): void => {
    if (a.type === 'move-component' || a.type === 'set-wire-point' || a.type === 'reshape-wire-tail') {
      rawDispatch(a)
      return
    }
    historyRef.current.push(docRef.current)
    if (historyRef.current.length > 100) historyRef.current.shift()
    redoRef.current = []
    rawDispatch(a)
  }, [])

  const undo = useCallback((): void => {
    const prev = historyRef.current.pop()
    if (!prev) return
    redoRef.current.push(docRef.current)
    rawDispatch({ type: 'load', doc: prev })
  }, [])

  const redo = useCallback((): void => {
    const next = redoRef.current.pop()
    if (!next) return
    historyRef.current.push(docRef.current)
    rawDispatch({ type: 'load', doc: next })
  }, [])

  const changeTool = useCallback((t: SchTool): void => {
    setTool(t)
    if (t !== 'place') setPlacement(null)
  }, [])

  const refCounters = useRef<Map<string, number> | null>(null)
  const requestRef = useCallback((prefix: string): string => {
    if (!refCounters.current) {
      const m = new Map<string, number>()
      for (const c of docRef.current.components) {
        const mm = /^([A-Za-z]+)(\d+)$/.exec(c.ref)
        if (mm) m.set(mm[1], Math.max(m.get(mm[1]) ?? 0, parseInt(mm[2], 10)))
      }
      refCounters.current = m
    }
    const next = (refCounters.current.get(prefix) ?? 0) + 1
    refCounters.current.set(prefix, next)
    return prefix + next
  }, [])

  useEffect(() => {
    setSaveState('dirty')
    const t = setTimeout(() => {
      window.minihub.projects
        .saveSch(projectId, doc)
        .then(() => setSaveState('saved'))
        .catch(() => setStatus('保存失败'))
    }, 600)
    return () => clearTimeout(t)
  }, [doc, projectId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'button'))
      const mod = e.ctrlKey || e.metaKey
      if (typing) return
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
      if (e.key === 'Delete') {
        if (selection.size > 0) {
          applyDispatch({ type: 'delete-ids', ids: [...selection] })
          setSelection(new Set())
        }
        return
      }
      if (e.key === 'r' || e.key === 'R') {
        for (const id of selection) applyDispatch({ type: 'rotate-component', id, delta: 90 })
        return
      }
      if (e.key === '1') changeTool('select')
      if (e.key === '2') changeTool('place')
      if (e.key === '3') changeTool('wire')
      if (e.key === '4') changeTool('label')
      if (e.key === 'f') setFitSignal((v) => v + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection, undo, redo, applyDispatch, changeTool])

  const pickSymbol = (kind: SchKind): void => {
    setPlacement(kind)
    setTool('place')
  }

  const selId = selection.size === 1 ? [...selection][0] : null
  const selComp = selId ? doc.components.find((c) => c.id === selId) : undefined
  const counts = '元件 ' + doc.components.length + ' · 导线 ' + doc.wires.length + ' · 标签 ' + doc.labels.length

  const SCH_TOOLS: { id: SchTool; label: string }[] = [
    { id: 'select', label: '选择' },
    { id: 'place', label: '放置' },
    { id: 'wire', label: '导线' },
    { id: 'label', label: '网络标签' }
  ]

  return (
    <>
      <div className="sch-toolbar">
        <div className="tool-strip">
          {SCH_TOOLS.map((t) => (
            <button key={t.id} className={'tool-btn' + (tool === t.id ? ' active' : '')} onClick={() => changeTool(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="tool-options">
        {tool === 'place' && (
          <>
            <span className="opt-label">符号</span>
            <span className="opt-value">{placement ? SCH_SYMBOLS.find((s) => s.kind === placement)?.name : '未选择'}</span>
            <span className="opt-sep" />
          </>
        )}
        {tool === 'label' && (
          <>
            <span className="opt-label">标签文字</span>
            <input className="opt-num" style={{ width: 90 }} type="text" value={labelText} onChange={(e) => setLabelText(e.target.value)} />
            <span className="opt-sep" />
          </>
        )}
        <span className="opt-hint">{HINT[tool]}</span>
        <span className="spacer" />
        <button className="btn primary" title="把原理图里的元件放到 PCB 上" onClick={() => onSyncToPcb(doc.components)}>更新到 PCB</button>
        <span className="opt-label">栅格</span>
        <select value={grid} onChange={(e) => setGrid(parseFloat(e.target.value))}>
          {[10, 5, 2.5, 1].map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </div>
      <div className="hint-bar">
        <span className="hint-dot" />
        <span>{HINT[tool]} · 滚轮缩放 · 中键平移</span>
      </div>
      <div className="editor-body">
        <div className="left-panel">
          <div className="panel library-panel">
            <div className="panel-title">原理图符号</div>
            <div className="library-list">
              {SCH_SYMBOLS.map((s) => (
                <button key={s.kind} className={'lib-item' + (placement === s.kind && tool === 'place' ? ' active' : '')} onClick={() => pickSymbol(s.kind)}>
                  <div className="lib-item-main">
                    <div className="lib-item-head"><span className="lib-name">{s.name}</span></div>
                    <div className="lib-sub">{s.pins.length} 引脚 · 位号前缀 {s.refPrefix}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="canvas-wrap">
          <SchCanvas
            doc={doc}
            dispatch={applyDispatch}
            tool={tool}
            placement={placement}
            labelText={labelText}
            grid={grid}
            theme={theme}
            selection={selection}
            setSelection={setSelection}
            requestRef={requestRef}
            onToolChange={changeTool}
            fitSignal={fitSignal}
          />
        </div>
        <div className="right-panel">
          <div className="panel properties-panel">
            <div className="panel-title">属性</div>
            {selComp ? (
              <div className="prop-block">
                <div className="prop-row"><span className="prop-label">类型</span><span className="prop-value">{SCH_SYMBOLS.find((s) => s.kind === selComp.kind)?.name}</span></div>
                <div className="prop-row"><span className="prop-label">位号</span><input type="text" value={selComp.ref} onChange={(e) => applyDispatch({ type: 'update-component', id: selComp.id, ref: e.target.value })} /></div>
                <div className="prop-row"><span className="prop-label">值</span><input type="text" value={selComp.value} onChange={(e) => applyDispatch({ type: 'update-component', id: selComp.id, value: e.target.value })} /></div>
                <div className="prop-row"><span className="prop-label">位置</span><span className="prop-value">{selComp.x.toFixed(1)}, {selComp.y.toFixed(1)}</span></div>
                <div className="prop-actions">
                  <button className="btn" onClick={() => applyDispatch({ type: 'rotate-component', id: selComp.id, delta: 90 })}>旋转 90°</button>
                  <button className="btn danger" onClick={() => { applyDispatch({ type: 'delete-ids', ids: [selComp.id] }); setSelection(new Set()) }}>删除</button>
                </div>
              </div>
            ) : (
              <div className="prop-hint">选中一个符号后在此编辑位号和值。</div>
            )}
          </div>
          <div className="panel">
            <div className="panel-title">操作</div>
            <div className="prop-block">
              <div className="prop-actions">
                <button className="btn" onClick={undo}>撤销</button>
                <button className="btn" onClick={redo}>重做</button>
                <button className="btn" onClick={() => setFitSignal((v) => v + 1)}>适应画布</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="statusbar">
        <span>{status}</span>
        <span className="spacer" />
        <span>{counts}</span>
        <span className={'save-chip ' + saveState}>{saveState === 'saved' ? '已保存' : '保存中…'}</span>
      </div>
    </>
  )
}