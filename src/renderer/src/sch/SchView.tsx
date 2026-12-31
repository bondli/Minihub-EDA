// 用途：原理图工作区：工具栏/选项栏、符号库面板、属性面板、撤销重做、自动保存、更新到 PCB。
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import type { SchDocument, SchKind } from '@/types/sch'
import type { LibraryComponent } from '@/types/library'
import { schReducer, type SchAction } from './schStore'
import { SCH_SYMBOLS, findSymbol, customSymbolDefs, symbolLayout } from './symbols'
import { addCustomComponents, getCustomComponents, removeCustomComponents, subscribeCustomComponents } from '@/library/custom'
import { uid } from '@/lib/geo'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import SchCanvas, { type SchTool } from './SchCanvas'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Undo2, Redo2, Scan, RotateCcw, Trash2, CheckCircle2, CircleDot, Plus, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, AlertTriangle } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { cn } from '@/lib/utils'
import { extractNetlist } from '@/netlist/schNetlist'
import NetlistDialog from '@/components/NetlistDialog'
import '@/styles/editor.css'

interface SchViewProps {
  projectId: string
  initialDoc: SchDocument
  theme: 'dark' | 'light'
  onSyncToPcb: (doc: SchDocument) => void
  onDirtyChange?: (dirty: boolean) => void
  registerSaver?: (fn: () => Promise<void>) => void
  /** 只读成员：可看可缩放，不能改原理图 */
  readOnly?: boolean
}

const HINT: Record<SchTool, string> = {
  select: '选择：左键选中 / 拖动元件 · 右键删除 · R 旋转 · Delete 删除',
  place: '放置：在左侧选符号，左键放在画布 · 右键 / Esc 退出',
  wire: '导线：点引脚或空白开始 · 按住拖到终点松手完成 · 右键 / 双击 完成（留在导线工具）· Backspace 回退 · Esc 回选择',
  label: '网络标签：左键放置（自动吸附引脚 / 导线，否则栅格）· 选择工具可拖动标签 · Esc 退出'
}

export default function SchView({ projectId, initialDoc, theme, onSyncToPcb, onDirtyChange, registerSaver, readOnly = false }: SchViewProps): JSX.Element {
  const readOnlyRef = useRef(false)
  readOnlyRef.current = readOnly
  const [doc, rawDispatch] = useReducer(schReducer, initialDoc)
  const [tool, setTool] = useState<SchTool>('select')
  const [placement, setPlacement] = useState<SchKind | null>(null)
  const [labelText, setLabelText] = useState('N1')
  const [grid, setGrid] = useState(2.5)
  const [selection, setSelection] = useState<Set<string>>(new Set())
  const [fitSignal, setFitSignal] = useState(0)
  const [status, setStatus] = useState('就绪')
  const [saveState, setSaveState] = useState<'saved' | 'dirty'>('saved')
  const [netlistOpen, setNetlistOpen] = useState(false)
  const [leftCollapsed, setLeftCollapsed] = useState(false)
  const [rightCollapsed, setRightCollapsed] = useState(false)
  const customs = useSyncExternalStore(subscribeCustomComponents, getCustomComponents)
  const allSymbols = useMemo(() => [...SCH_SYMBOLS, ...customSymbolDefs()], [customs]) // eslint-disable-line react-hooks/exhaustive-deps
  const [customOpen, setCustomOpen] = useState(false)
  const [cName, setCName] = useState('')
  const [cRef, setCRef] = useState('U')
  const [cValue, setCValue] = useState('')
  const [cPins, setCPins] = useState('1, 2')
  const [cFootprint, setCFootprint] = useState('none')
  const [cErr, setCErr] = useState('')
  const [cBusy, setCBusy] = useState(false)
  const [delSym, setDelSym] = useState<{ kind: string; name: string } | null>(null)
  const [delBusy, setDelBusy] = useState(false)
  const [delErr, setDelErr] = useState('')
  const footprintChoices = useMemo(() => customs.filter((c) => (c.footprint?.pads?.length ?? 0) > 0), [customs])

  const openCustomDialog = (): void => {
    setCName('')
    setCRef('U')
    setCValue('')
    setCPins('1, 2')
    setCFootprint('none')
    setCErr('')
    setCustomOpen(true)
  }

  const saveCustomSymbol = async (): Promise<void> => {
    const name = cName.trim()
    if (!name) { setCErr('请填写元件名称'); return }
    const pinNames = cPins.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean)
    const pins = pinNames.length ? pinNames : ['1', '2']
    const refPrefix = cRef.trim().toUpperCase() || 'U'
    const src = cFootprint !== 'none' ? customs.find((c) => c.id === cFootprint) : undefined
    const footprint = src ? JSON.parse(JSON.stringify(src.footprint)) : { name: '', pads: [], silkscreen: [] }
    const sym = symbolLayout(pins)
    const lib: LibraryComponent = {
      id: uid('sym-'),
      category: 'custom',
      refPrefix,
      name,
      value: cValue.trim(),
      footprint,
      params: { 来源: '自定义原理图符号', 引脚数: String(pins.length) },
      tags: ['自定义', '原理图符号'],
      symbol: { width: sym.width, height: sym.height, pins: sym.pins }
    }
    setCBusy(true)
    try {
      const r = await addCustomComponents([lib])
      setCustomOpen(false)
      pickSymbol(lib.id)
      const fpTip = src ? `，封装沿用「${src.name}」` : '，未关联封装（不会同步到 PCB）'
      setStatus(`已添加自定义元件「${name}」${fpTip}` + (r.cloudOk ? '，已同步到你的账号元件库' : '（' + (r.error || '云端暂不可用') + '）'))
    } catch (err) {
      setCErr(err instanceof Error ? err.message : String(err))
    } finally {
      setCBusy(false)
    }
  }

  const docRef = useRef(doc)
  docRef.current = doc
  const savedSignatureRef = useRef<string>(JSON.stringify(initialDoc))
  const initialSignatureRef = useRef<string>(JSON.stringify(initialDoc))
  const historyRef = useRef<SchDocument[]>([])
  const redoRef = useRef<SchDocument[]>([])

  const applyDispatch = useCallback((a: SchAction): void => {
    if (readOnlyRef.current) {
      setStatus('你是只读成员，不能修改原理图')
      return
    }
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
    if (readOnlyRef.current) return
    const sig = JSON.stringify(doc)
    if (sig !== initialSignatureRef.current) onDirtyChange?.(true)
    if (sig === savedSignatureRef.current) {
      setSaveState('saved')
      return
    }
    setSaveState('dirty')
    const snapshot = doc
    const t = setTimeout(() => {
      window.minihub.projects
        .saveSch(projectId, snapshot)
        .then(() => {
          savedSignatureRef.current = JSON.stringify(snapshot)
          if (JSON.stringify(docRef.current) === savedSignatureRef.current) {
            setSaveState('saved')
          }
        })
        .catch(() => setStatus('保存失败'))
    }, 600)
    return () => clearTimeout(t)
  }, [doc, projectId, onDirtyChange])

  useEffect(() => {
    if (!registerSaver) return
    registerSaver(async () => {
      if (readOnlyRef.current) return
      const current = docRef.current
      await window.minihub.projects.saveSch(projectId, current)
      savedSignatureRef.current = JSON.stringify(current)
      setSaveState('saved')
    })
  }, [projectId, registerSaver])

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

  const confirmDeleteSymbol = async (): Promise<void> => {
    if (!delSym) return
    const { kind, name } = delSym
    setDelBusy(true)
    setDelErr('')
    try {
      const res = await removeCustomComponents([kind])
      if (placement === kind) setPlacement(null)
      setDelSym(null)
      setStatus(res.cloudOk ? `已从个人元件库删除「${name}」` : `已从本机个人元件库移除「${name}」，但未同步到账号：${res.error ?? '未知原因'}`)
    } catch (err) {
      setDelErr(err instanceof Error ? err.message : String(err))
    } finally {
      setDelBusy(false)
    }
  }

  const netlist = useMemo(() => extractNetlist(doc), [doc])
  const selId = selection.size === 1 ? [...selection][0] : null
  const selComp = selId ? doc.components.find((c) => c.id === selId) : undefined
  const counts = '元件 ' + doc.components.length + ' · 导线 ' + doc.wires.length + ' · 标签 ' + doc.labels.length + ' · 网络 ' + netlist.nets.length
  const delSymUsed = delSym ? doc.components.filter((c) => c.kind === delSym.kind).length : 0

  const SCH_TOOLS: { id: SchTool; label: string }[] = [
    { id: 'select', label: '选择' },
    { id: 'place', label: '放置' },
    { id: 'wire', label: '导线' },
    { id: 'label', label: '网络标签' }
  ]

  return (
    <>
      <div className="sch-toolbar">
        <div className='flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5'>
          {SCH_TOOLS.map((t) => (
            <Button key={t.id} size='sm' variant={tool === t.id ? 'default' : 'ghost'} disabled={readOnly} className='h-7 px-3 text-xs' onClick={() => changeTool(t.id)}>
              {t.label}
            </Button>
          ))}
        </div>
      </div>
      <div className="tool-options">
        {tool === 'place' && (
          <>
            <span className="opt-label">符号</span>
            <span className="opt-value">{placement ? findSymbol(placement)?.name : '未选择'}</span>
            <span className="opt-sep" />
          </>
        )}
        {tool === 'label' && (
          <>
            <span className="opt-label">标签文字</span>
            <Input className='h-7 w-[110px] text-xs' value={labelText} onChange={(e) => setLabelText(e.target.value)} />
            <span className="opt-sep" />
          </>
        )}
        <span className='text-xs text-muted-foreground'>{HINT[tool]}</span>
        <span className="flex-1" />
        <Button size='sm' variant='outline' title="查看从原理图提取的网表" onClick={() => setNetlistOpen(true)}>网表</Button>
        <Button size='sm' title="把原理图里的元件与网络同步到 PCB" disabled={readOnly} onClick={() => onSyncToPcb(doc)}>更新到 PCB</Button>
        <span className="opt-label">栅格</span>
        <Select value={String(grid)} onValueChange={(v) => setGrid(parseFloat(v))}>
          <SelectTrigger className='h-7 w-[84px] text-xs'><SelectValue /></SelectTrigger>
          <SelectContent>
            {[10, 5, 2.5, 1].map((g) => (
              <SelectItem key={g} value={String(g)}>{g}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="hint-bar">
        <span className="hint-dot" />
        <span>{HINT[tool]} · 滚轮缩放 · 中键平移</span>
      </div>
      <div className="editor-body">
        <div className={cn('left-panel', leftCollapsed && 'is-collapsed')}>
          {leftCollapsed ? (
            <button
              type='button'
              className='panel-rail'
              title='展开原理图符号'
              aria-label='展开原理图符号'
              onClick={() => setLeftCollapsed(false)}
            >
              <PanelLeftOpen className='h-3.5 w-3.5' />
              <span className='panel-rail-label'>原理图符号</span>
            </button>
          ) : (
          <div className='flex h-full min-h-0 flex-1 flex-col'>
            <div className='flex h-9 shrink-0 items-center justify-between border-b border-border px-3 text-xs font-semibold text-muted-foreground'>
              <span>原理图符号</span>
              <div className='flex items-center gap-1'>
                <span className='text-[11px] font-normal'>{allSymbols.length} 个</span>
                <Button variant='ghost' size='icon' className='h-6 w-6 p-0 text-muted-foreground' title='收起左栏' aria-label='收起左栏' onClick={() => setLeftCollapsed(true)}>
                  <PanelLeftClose className='h-3.5 w-3.5' />
                </Button>
              </div>
            </div>
            <div className='flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-2.5'>
              <Button size='sm' variant='outline' disabled={readOnly} className='w-full' onClick={openCustomDialog}><Plus />添加自定义元件</Button>
              {allSymbols.map((s) => {
                const active = placement === s.kind && tool === 'place'
                const isCustom = !SCH_SYMBOLS.some((b) => b.kind === s.kind)
                return (
                  <div
                    key={s.kind}
                    className={cn(
                      'group relative flex w-full items-stretch rounded-lg border transition-colors',
                      active ? 'border-primary bg-[color:var(--accent-soft)]' : 'border-border bg-card hover:border-primary'
                    )}
                  >
                    <button
                      type='button'
                      disabled={readOnly}
                      className='flex min-w-0 flex-1 items-center rounded-lg p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60'
                      onClick={() => pickSymbol(s.kind)}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[13px] font-semibold leading-tight"><span className='truncate'>{s.name}</span>{isCustom && <Badge variant='secondary' className='shrink-0 px-1.5 py-0 text-[10px] font-normal group-hover:mr-5'>自定义</Badge>}</div>
                        <div className="mt-0.5 text-[11.5px] text-muted-foreground">{s.pins.length} 引脚 · 位号前缀 {s.refPrefix}</div>
                      </div>
                    </button>
                    {isCustom && (
                      <button
                        type='button'
                        className='absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-card/95 text-muted-foreground opacity-0 shadow-sm transition-colors hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100'
                        title='从个人元件库删除'
                        aria-label='从个人元件库删除'
                        onClick={(e) => {
                          e.stopPropagation()
                          setDelErr('')
                          setDelSym({ kind: s.kind, name: s.name })
                        }}
                      >
                        <Trash2 className='h-3.5 w-3.5' />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
          )}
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
            readOnly={readOnly}
          />
        </div>
        <div className={cn('right-panel', rightCollapsed && 'is-collapsed')}>
          {rightCollapsed ? (
            <button
              type='button'
              className='panel-rail'
              title='展开属性面板'
              aria-label='展开属性面板'
              onClick={() => setRightCollapsed(false)}
            >
              <PanelRightOpen className='h-3.5 w-3.5' />
              <span className='panel-rail-label'>属性与操作</span>
            </button>
          ) : (
          <>
          <Card className='overflow-hidden shadow-none'>
            <div className='flex h-9 items-center justify-between border-b border-border px-3 text-xs font-semibold text-muted-foreground'>
              <span>属性</span>
              <Button variant='ghost' size='icon' className='h-6 w-6 p-0 text-muted-foreground' title='收起右栏' aria-label='收起右栏' onClick={() => setRightCollapsed(true)}>
                <PanelRightClose className='h-3.5 w-3.5' />
              </Button>
            </div>
            {selComp ? (
              <div className='space-y-1.5 p-3'>
                <div className='flex items-center gap-2 text-xs'>
                  <span className='w-[52px] shrink-0 text-muted-foreground'>类型</span>
                  <span className='text-foreground'>{findSymbol(selComp.kind)?.name ?? selComp.kind}</span>
                </div>
                <div className='flex items-center gap-2 text-xs'>
                  <span className='w-[52px] shrink-0 text-muted-foreground'>位号</span>
                  <Input className='h-7 flex-1 px-2 text-xs' value={selComp.ref} onChange={(e) => applyDispatch({ type: 'update-component', id: selComp.id, ref: e.target.value })} />
                </div>
                <div className='flex items-center gap-2 text-xs'>
                  <span className='w-[52px] shrink-0 text-muted-foreground'>值</span>
                  <Input className='h-7 flex-1 px-2 text-xs' value={selComp.value} onChange={(e) => applyDispatch({ type: 'update-component', id: selComp.id, value: e.target.value })} />
                </div>
                <div className='flex items-center gap-2 text-xs'>
                  <span className='w-[52px] shrink-0 text-muted-foreground'>位置</span>
                  <span className='text-foreground'>{selComp.x.toFixed(1)}, {selComp.y.toFixed(1)}</span>
                </div>
                <div className='flex gap-2 pt-1.5'>
                  <Button size='sm' variant='outline' className='flex-1' onClick={() => applyDispatch({ type: 'rotate-component', id: selComp.id, delta: 90 })}><RotateCcw />旋转 90°</Button>
                  <Button size='sm' variant='destructive' onClick={() => { applyDispatch({ type: 'delete-ids', ids: [selComp.id] }); setSelection(new Set()) }}><Trash2 />删除</Button>
                </div>
              </div>
            ) : (
              <div className='px-3 py-4 text-xs leading-relaxed text-muted-foreground'>选中一个符号后在此编辑位号和值。</div>
            )}
          </Card>
          <Card className='overflow-hidden shadow-none'>
            <div className='flex h-9 items-center border-b border-border px-3 text-xs font-semibold text-muted-foreground'>操作</div>
            <div className='grid grid-cols-3 gap-1.5 p-3'>
              <Button size='sm' variant='outline' className='px-2 text-xs' onClick={undo}><Undo2 />撤销</Button>
              <Button size='sm' variant='outline' className='px-2 text-xs' onClick={redo}><Redo2 />重做</Button>
              <Button size='sm' variant='outline' className='px-2 text-xs' onClick={() => setFitSignal((v) => v + 1)}><Scan />适应</Button>
            </div>
          </Card>
          </>
          )}
        </div>
      </div>
      <div className="statusbar">
        <span>{status}</span>
        <span className="spacer" />
        <span>{counts}</span>
        <Badge variant='secondary' className={cn('gap-1 py-0 font-normal', saveState === 'saved' ? 'text-[color:var(--ok)]' : 'text-muted-foreground')}>
          {saveState === 'saved' ? <CheckCircle2 className='h-3 w-3' /> : <CircleDot className='h-3 w-3 animate-pulse' />}
          {saveState === 'saved' ? '已保存' : '保存中…'}
        </Badge>
      </div>
      <Dialog open={customOpen} onOpenChange={(o) => { if (!o) setCustomOpen(false) }}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>添加自定义元件</DialogTitle>
            <DialogDescription>新建一个原理图符号（自动生成为矩形本体 + 引脚）。可选择关联到个人元件库里的封装，这样「更新到 PCB」时会同步带封装；不关联则只用于原理图。</DialogDescription>
          </DialogHeader>
          <div className='space-y-2.5'>
            <div className='grid grid-cols-2 gap-2'>
              <div className='space-y-1'>
                <Label className='text-xs'>名称</Label>
                <Input className='h-8 text-xs' placeholder='如：LM358 运放' value={cName} onChange={(e) => setCName(e.target.value)} />
              </div>
              <div className='space-y-1'>
                <Label className='text-xs'>位号前缀</Label>
                <Input className='h-8 text-xs' placeholder='U / IC / R …' value={cRef} onChange={(e) => setCRef(e.target.value)} />
              </div>
            </div>
            <div className='space-y-1'>
              <Label className='text-xs'>默认值（可留空）</Label>
              <Input className='h-8 text-xs' placeholder='如：LM358' value={cValue} onChange={(e) => setCValue(e.target.value)} />
            </div>
            <div className='space-y-1'>
              <Label className='text-xs'>引脚名称（逗号或换行分隔，按顺序对应 1..N 脚）</Label>
              <textarea className='min-h-[64px] w-full rounded-md border border-input bg-transparent px-2 py-1.5 text-xs outline-none focus-visible:border-primary' placeholder='OUT, IN-, IN+' value={cPins} onChange={(e) => setCPins(e.target.value)} />
              <p className='text-[11px] text-muted-foreground'>1~2 脚画成横向元件；3 脚以上画成左右两列 IC（左列自上而下，右列自下而上）。</p>
            </div>
            <div className='space-y-1'>
              <Label className='text-xs'>关联封装（个人元件库里的 PCB 封装）</Label>
              <Select value={cFootprint} onValueChange={setCFootprint}>
                <SelectTrigger className='h-8 text-xs'><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value='none'>不关联（仅原理图符号）</SelectItem>
                  {footprintChoices.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}（{c.footprint.pads.length} 焊盘）</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {cErr && <p className='text-xs text-destructive'>{cErr}</p>}
          </div>
          <DialogFooter>
            <Button variant='outline' size='sm' onClick={() => setCustomOpen(false)}>取消</Button>
            <Button size='sm' disabled={cBusy} onClick={() => void saveCustomSymbol()}>{cBusy ? '保存中…' : '保存并放置'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!delSym} onOpenChange={(o) => { if (!o && !delBusy) { setDelSym(null); setDelErr('') } }}>
        <DialogContent className='sm:max-w-[440px]'>
          <DialogHeader>
            <DialogTitle>从个人元件库删除</DialogTitle>
            <DialogDescription>
              {'确定从你的个人元件库删除「' + (delSym?.name ?? '') + '」吗？会同时从账号云端和本机缓存移除'
                + (delSymUsed > 0 ? '；当前原理图里已放置的 ' + delSymUsed + ' 个该元件不会被删掉，但会失去符号外观。' : '。')}
            </DialogDescription>
          </DialogHeader>
          {delErr && <Alert variant='warning'><AlertTriangle /><span>{delErr}</span></Alert>}
          <DialogFooter>
            <Button variant='outline' size='sm' disabled={delBusy} onClick={() => { setDelSym(null); setDelErr('') }}>取消</Button>
            <Button variant='destructive' size='sm' disabled={delBusy} onClick={() => void confirmDeleteSymbol()}>{delBusy ? '删除中…' : '确认删除'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <NetlistDialog
        open={netlistOpen}
        onClose={() => setNetlistOpen(false)}
        title='网表 · 原理图'
        description='按引脚 / 导线 / 网络标签 / 电源符号提取的网络分组；点「更新到 PCB」会把网络写到对应焊盘。'
        nets={netlist.nets.map((n) => ({ name: n.name, auto: n.auto, pins: n.pins.map((p) => p.ref + '.' + p.pin) }))}
        warnings={netlist.warnings}
      />
    </>
  )
}
