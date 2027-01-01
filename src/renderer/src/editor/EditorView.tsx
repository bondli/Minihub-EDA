// 用途：PCB 编辑器外壳：工具/选择/图层/规则/栅格状态，撤销重做，快捷键，自动保存，Agent host 接线，顶部 原理图/PCB 切换。
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { Footprint, PcbDocument, Point } from '@/types/pcb'
import type { CollabInfo } from '@/types/ipc'
import type { SchDocument } from '@/types/sch'
import type { LibraryComponent } from '@/types/library'
import SchView from '@/sch/SchView'
import { schReducer, type SchAction } from '@/sch/schStore'
import { pcbReducer, instantiateFootprint, normalizeImportedDoc, type PcbAction } from '@/store/pcbStore'
import { addCustomComponents, findAnyComponent, getCustomComponents, refreshProjectLibrary, setBoardComponents, setProjectComponents } from '@/library/custom'
import { componentsUsedByBoard } from '@/library/projectComponents'
import { LIBRARY } from '@/library/catalog'
import { schKindToPcbLibId } from '@/sch/symbols'
import { extractNetlist } from '@/netlist/schNetlist'
import { getPcbConnectivity } from '@/netlist/connectivity'
import NetlistDialog from '@/components/NetlistDialog'
import LayerPicker from '@/components/LayerPicker'
import { createAgentHost } from '@/agent/host'
import type { AgentActionResult } from '@/agent/types'
import { setPluginBoardHost } from '@/plugins/runtime'
import PluginFrontendBar, { PluginRegion, PluginTopbarButtons } from '@/plugins/PluginFrontendBar'
import { exportGerber, exportManufacturing } from '@/gerber/exportGerber'
import { manufacturingPreflight, type PreflightIssue } from '@/gerber/presubmit'
import { AlertTriangle, PackageCheck } from 'lucide-react'
import EditorCanvas, { type Tool, type RouteMode } from './EditorCanvas'
import Board3DView from './Board3DView'
import LibraryPanel from './LibraryPanel'
import LayersPanel from './LayersPanel'
import PropertiesPanel from './PropertiesPanel'
import AgentPanel from './AgentPanel'
import type { LayerVis } from './canvasRenderer'
import { layersOf, stackOf, layerLabel } from '@/types/layers'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ArrowLeft, Download, Redo2, Sparkles, Undo2, CheckCircle2, CircleDot, PanelLeftOpen, PanelRightOpen, Users, Copy, CircleUser, Trash2, Box } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isTypingTarget } from '@/lib/dom'
import '@/styles/editor.css'

interface EditorViewProps {
  projectId: string
  initialDoc: PcbDocument
  initialSch: SchDocument
  theme: 'dark' | 'light'
  onBack: () => void
}

const CURSOR_ICON = (
  <svg viewBox="0 0 16 16" width="14" height="14"><path d="M3 2l9 5-4 1-1.5 4z" fill="currentColor" /></svg>
)
const PLACE_ICON = (
  <svg viewBox="0 0 16 16" width="14" height="14"><rect x="3" y="3" width="10" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M8 5.2v5.6M5.2 8h5.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
)
const ROUTE_ICON = (
  <svg viewBox="0 0 16 16" width="14" height="14"><path d="M3 12l4-6 3 3 3-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /><circle cx="3" cy="12" r="1.6" fill="currentColor" /><circle cx="13" cy="3" r="1.6" fill="currentColor" /></svg>
)
const VIA_ICON = (
  <svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="8" cy="8" r="2" fill="currentColor" /></svg>
)
const OUTLINE_ICON = (
  <svg viewBox="0 0 16 16" width="14" height="14"><rect x="3" y="3" width="10" height="10" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.6 2" /></svg>
)
const PAD_ICON = (
  <svg viewBox="0 0 16 16" width="14" height="14"><rect x="2.5" y="4" width="11" height="8" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="8" cy="8" r="1.8" fill="currentColor" /></svg>
)

const POUR_ICON = (
  <svg viewBox="0 0 16 16" width="14" height="14"><path d="M2.5 10.5l4-7 7 2-2 7-7-.5z" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /><path d="M6 9.5l3.5-3.5" stroke="currentColor" strokeWidth="1" strokeLinecap="round" /></svg>
)

const PRIMARY_TOOLS: { id: Tool | 'outline' | 'pour'; label: string; key: string; icon: JSX.Element }[] = [
  { id: 'select', label: '选择', key: '1', icon: CURSOR_ICON },
  { id: 'place', label: '放置', key: '2', icon: PLACE_ICON },
  { id: 'route', label: '走线', key: '3', icon: ROUTE_ICON },
  { id: 'via', label: '过孔', key: '4', icon: VIA_ICON },
  { id: 'outline', label: '板框', key: '5', icon: OUTLINE_ICON },
  { id: 'pad', label: '焊盘', key: '6', icon: PAD_ICON },
  { id: 'pour', label: '铺铜', key: '7', icon: POUR_ICON }
]

function NumField({ value, onChange, step, min, className }: { value: number; onChange: (v: number) => void; step?: number; min?: number; className?: string }): JSX.Element {
  return (
    <Input
      type='number'
      step={step}
      min={min}
      value={value}
      className={cn('h-7 w-[68px] px-2 text-xs', className)}
      onChange={(e) => {
        const v = parseFloat(e.target.value)
        if (!Number.isNaN(v)) onChange(v)
      }}
    />
  )
}

export default function EditorView({ projectId, initialDoc, initialSch, theme, onBack }: EditorViewProps): JSX.Element {
  const [mode, setMode] = useState<'pcb' | 'sch'>('pcb')
  const [doc, rawDispatch] = useReducer(pcbReducer, initialDoc, normalizeImportedDoc)
  // 原理图文档放在 EditorView 持有：切到 PCB 再切回原理图不会丢；Agent 在 PCB 视图也能读写原理图
  const [schDoc, rawSchDispatch] = useReducer(schReducer, initialSch)
  const schDocRef = useRef(schDoc)
  schDocRef.current = schDoc
  const schSavedDocRef = useRef<SchDocument>(initialSch)
  const schSavedSigRef = useRef<string>(JSON.stringify(initialSch))
  const schInitialSigRef = useRef<string>(JSON.stringify(initialSch))
  const [schSaveState, setSchSaveState] = useState<'saved' | 'dirty'>('saved')
  const [selection, setSelection] = useState<Set<string>>(new Set())
  const [tool, setTool] = useState<Tool>('select')
  const [outlineShape, setOutlineShape] = useState<'rect' | 'poly'>('rect')
  const [pourShape, setPourShape] = useState<'rect' | 'poly'>('rect')
  const [routeMode, setRouteMode] = useState<RouteMode>('45')
  const [padShape, setPadShape] = useState<'rect' | 'circle' | 'oval'>('rect')
  const [padW, setPadW] = useState(1.5)
  const [padH, setPadH] = useState(1.5)
  const [padDrill, setPadDrill] = useState(0)
  const [grid, setGrid] = useState(0.5)
  const [layers, setLayers] = useState<LayerVis>({ copper: { top: true, bottom: true }, silkscreen: true, outline: true, drill: true })
  const [routeLayer, setRouteLayer] = useState<string>('top')
  const [pourNet, setPourNet] = useState<string>('GND')
  const docLayers = layersOf(doc)
  const [placeComponent, setPlaceComponent] = useState<LibraryComponent | null>(null)
  const [agentOpen, setAgentOpen] = useState(false)
  const [libraryCollapsed, setLibraryCollapsed] = useState(false)
  const [rightCollapsed, setRightCollapsed] = useState(false)
  const [saveState, setSaveState] = useState<'saved' | 'dirty'>('saved')
  const [rev, setRev] = useState(0)
  const revRef = useRef(0)
  const savedRevRef = useRef(0)
  const savedDocRef = useRef<PcbDocument>(doc)
  const pcbModifiedRef = useRef(false)
  const schDirtyRef = useRef(false)
  const syncSchRef = useRef<(() => AgentActionResult) | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [preflight, setPreflight] = useState<{ format: 'x1' | 'x2'; kind: 'package' | 'gerber'; issues: PreflightIssue[] } | null>(null)
  const [status, setStatus] = useState('就绪')
  const [routing, setRouting] = useState(false)
  const [fitSignal, setFitSignal] = useState(0)
  const [view3D, setView3D] = useState(false)
  const [showRatlines, setShowRatlines] = useState(true)
  const [netlistOpen, setNetlistOpen] = useState(false)
  const [collab, setCollab] = useState<CollabInfo | null>(null)
  const [collabOpen, setCollabOpen] = useState(false)
  const [collabBusy, setCollabBusy] = useState(false)
  const [collabErr, setCollabErr] = useState('')
  const [codeCopied, setCodeCopied] = useState(false)
  const [libNotice, setLibNotice] = useState<{ title: string; text: string } | null>(null)
  const readOnlyRef = useRef(false)

  const docRef = useRef(doc)
  docRef.current = doc

  const historyRef = useRef<PcbDocument[]>([])
  const redoRef = useRef<PcbDocument[]>([])
  const coalesceRef = useRef<string | null>(null)

  const bumpRev = (): void => {
    revRef.current += 1
    setRev(revRef.current)
  }

  // opts.coalesce：同一次拖拽手势（pointerdown→pointerup）只入栈一次撤销点
  const applyDispatch = useCallback((a: PcbAction, opts?: { coalesce?: string }): void => {
    if (readOnlyRef.current) {
      setStatus('你是只读成员，不能修改该项目')
      return
    }
    if (opts?.coalesce) {
      if (coalesceRef.current !== opts.coalesce) {
        coalesceRef.current = opts.coalesce
        historyRef.current.push(docRef.current)
        if (historyRef.current.length > 100) historyRef.current.shift()
        redoRef.current = []
      }
    } else {
      coalesceRef.current = null
      historyRef.current.push(docRef.current)
      if (historyRef.current.length > 100) historyRef.current.shift()
      redoRef.current = []
    }
    rawDispatch(a)
    bumpRev()
  }, [])

  const undo = useCallback((): void => {
    coalesceRef.current = null
    const prev = historyRef.current.pop()
    if (!prev) {
      setStatus('没有可撤销的操作')
      return
    }
    redoRef.current.push(docRef.current)
    rawDispatch({ type: 'load', doc: prev })
    bumpRev()
  }, [])

  const redo = useCallback((): void => {
    coalesceRef.current = null
    const next = redoRef.current.pop()
    if (!next) return
    historyRef.current.push(docRef.current)
    rawDispatch({ type: 'load', doc: next })
    bumpRev()
  }, [])

  const changeTool = useCallback((t: Tool): void => {
    setTool(t)
    if (t !== 'place') setPlaceComponent(null)
    if (t === 'outlineRect') setOutlineShape('rect')
    if (t === 'outlinePoly') setOutlineShape('poly')
    if (t === 'pourRect') setPourShape('rect')
    if (t === 'pourPoly') setPourShape('poly')
  }, [])

  const refCounters = useRef<Map<string, number> | null>(null)
  const requestRef = useCallback((prefix: string): string => {
    if (!refCounters.current) {
      const m = new Map<string, number>()
      for (const fp of docRef.current.footprints) {
        const mm = /^([A-Za-z]+)(\d+)$/.exec(fp.ref)
        if (mm) m.set(mm[1], Math.max(m.get(mm[1]) ?? 0, parseInt(mm[2], 10)))
      }
      refCounters.current = m
    }
    const next = (refCounters.current.get(prefix) ?? 0) + 1
    refCounters.current.set(prefix, next)
    return prefix + next
  }, [])

  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const uiStateRef = useRef<{ activeLayer: string; grid: number; mode: 'pcb' | 'sch' }>({ activeLayer: routeLayer, grid, mode })
  uiStateRef.current = { activeLayer: routeLayer, grid, mode }
  const [zoomRequest, setZoomRequest] = useState<{ points: Point[]; key: number } | null>(null)
  const restoreDoc = useCallback((d: PcbDocument): void => {
    coalesceRef.current = null
    historyRef.current.push(docRef.current)
    if (historyRef.current.length > 100) historyRef.current.shift()
    redoRef.current = []
    rawDispatch({ type: 'load', doc: d })
    bumpRev()
  }, [])
  const host = useMemo(
    () =>
      createAgentHost(() => docRef.current, applyDispatch, {
        getSelection: () => [...selectionRef.current],
        requestRef,
        zoomTo: (pts) => setZoomRequest({ points: pts, key: Date.now() }),
        restoreDoc,
        getUiState: () => uiStateRef.current,
        selectIds: (ids) => setSelection(new Set(ids)),
        setActiveLayer: (layer) => setRouteLayer(layer),
        // 原理图能力：读写原理图文档、切换视图、同步到 PCB
        getSch: () => schDocRef.current,
        dispatchSch: (a: SchAction) => {
          if (readOnlyRef.current) return
          rawSchDispatch(a)
        },
        restoreSch: (d) => rawSchDispatch({ type: 'load', doc: d }),
        switchMode: (m) => setMode(m),
        syncSchToPcb: () => (syncSchRef.current ? syncSchRef.current() : { applied: [], errors: ['同步未就绪'] })
      }),
    [applyDispatch, requestRef, restoreDoc]
  )

  // 插件运行时共用当前编辑器的 AgentHost：插件工具/命令可读写当前板子
  useEffect(() => {
    setPluginBoardHost(host)
    return () => setPluginBoardHost(null)
  }, [host])

  useEffect(() => {
    if (rev === 0) return
    pcbModifiedRef.current = true
    if (rev === savedRevRef.current) {
      setSaveState('saved')
      return
    }
    setSaveState('dirty')
    const snapshot = docRef.current
    const snapshotRev = rev
    const t = setTimeout(() => {
      window.minihub.projects
        .save(projectId, snapshot)
        .then(() => {
          savedRevRef.current = snapshotRev
          savedDocRef.current = snapshot
          if (revRef.current === snapshotRev) setSaveState('saved')
        })
        .catch(() => setStatus('保存失败'))
    }, 700)
    return () => clearTimeout(t)
  }, [rev, projectId])

  const saveNow = useCallback(async (): Promise<void> => {
    if (readOnlyRef.current) {
      setStatus('你是只读成员，无需保存')
      return
    }
    const current = docRef.current
    await window.minihub.projects.save(projectId, current)
    savedRevRef.current = revRef.current
    savedDocRef.current = current
    setSaveState('saved')
  }, [projectId])

  // 原理图自动保存（原理图文档由 EditorView 持有，无论当前在原理图还是 PCB 视图都会保存）
  useEffect(() => {
    const sig = JSON.stringify(schDoc)
    schDirtyRef.current = sig !== schInitialSigRef.current
    if (sig === schSavedSigRef.current) {
      setSchSaveState('saved')
      return
    }
    setSchSaveState('dirty')
    const snapshot = schDoc
    const t = setTimeout(() => {
      window.minihub.projects
        .saveSch(projectId, snapshot)
        .then(() => {
          schSavedSigRef.current = JSON.stringify(snapshot)
          schSavedDocRef.current = snapshot
          if (JSON.stringify(schDocRef.current) === schSavedSigRef.current) setSchSaveState('saved')
        })
        .catch(() => setStatus('原理图保存失败'))
    }, 600)
    return () => clearTimeout(t)
  }, [schDoc, projectId])

  const saveSchNow = useCallback(async (): Promise<void> => {
    const current = schDocRef.current
    await window.minihub.projects.saveSch(projectId, current)
    schSavedSigRef.current = JSON.stringify(current)
    schSavedDocRef.current = current
    schDirtyRef.current = false
    setSchSaveState('saved')
  }, [projectId])

  // 有未保存修改时通知主进程：关闭窗口前弹确认
  useEffect(() => {
    const dirty = saveState === 'dirty' || rev > savedRevRef.current
    window.minihub.windowCtl.setDirty(dirty)
    return () => window.minihub.windowCtl.setDirty(false)
  }, [saveState, rev])

  // ---- 多人协作 ----
  const loadCollab = useCallback(async (): Promise<void> => {
    try {
      const info = await window.minihub.projects.collabInfo(projectId)
      setCollab(info)
      readOnlyRef.current = info.myRole === 'read'
    } catch {
      /* 忽略：取不到协作信息时按普通项目处理 */
    }
  }, [projectId])

  useEffect(() => { void loadCollab() }, [loadCollab])

  const runCollab = useCallback(async (fn: () => Promise<CollabInfo>): Promise<void> => {
    setCollabBusy(true)
    setCollabErr('')
    try {
      const r = await fn()
      setCollab(r)
      readOnlyRef.current = r.myRole === 'read'
    } catch (e) {
      setCollabErr(e instanceof Error ? e.message : String(e))
      void loadCollab()
    } finally {
      setCollabBusy(false)
    }
  }, [loadCollab])

  const setCollabEnabled = (enabled: boolean): void => {
    if (!enabled && !window.confirm('转为私有后，所有协作成员都会被移除且无法再访问该项目。确定？')) return
    void runCollab(() => window.minihub.projects.setCollab(projectId, enabled))
  }
  const changeMemberRole = (userId: number, role: 'edit' | 'read'): void => {
    void runCollab(() => window.minihub.projects.setMemberRole(projectId, userId, role))
  }
  const removeMember = (userId: number): void => {
    if (!window.confirm('把该成员从项目中移除？')) return
    void runCollab(() => window.minihub.projects.removeMember(projectId, userId))
  }
  const leaveCollab = async (): Promise<void> => {
    if (!window.confirm('退出这个协作项目？退出后该项目不再出现在你的列表里。')) return
    setCollabBusy(true)
    setCollabErr('')
    try {
      const me = await window.minihub.auth.current()
      if (!me) throw new Error('未登录')
      await window.minihub.projects.removeMember(projectId, Number(me.id))
      setCollabOpen(false)
      onBack()
    } catch (e) {
      setCollabErr(e instanceof Error ? e.message : String(e))
    } finally {
      setCollabBusy(false)
    }
  }
  const copyTeamCode = (): void => {
    if (collab && collab.myRole !== 'owner') return
    const code = collab?.teamCode
    if (!code) return
    void navigator.clipboard.writeText(code).then(() => {
      setCodeCopied(true)
      window.setTimeout(() => setCodeCopied(false), 1500)
    }).catch(() => { /* ignore */ })
  }

  const handleBack = useCallback((): void => {
    if (!pcbModifiedRef.current && !schDirtyRef.current) {
      onBack()
      return
    }
    setLeaveOpen(true)
  }, [onBack])

  const leaveWithSave = async (): Promise<void> => {
    try {
      await saveNow()
      if (schDirtyRef.current) await saveSchNow()
      setLeaveOpen(false)
      onBack()
    } catch (e) {
      setStatus('保存失败：' + (e instanceof Error ? e.message : String(e)))
    }
  }

  const leaveDiscard = (): void => {
    // 不保存退出：回滚到最近一次成功保存的版本（自动保存不算「保存」）
    coalesceRef.current = null
    rawDispatch({ type: 'load', doc: savedDocRef.current })
    revRef.current = savedRevRef.current
    setRev(savedRevRef.current)
    pcbModifiedRef.current = false
    rawSchDispatch({ type: 'load', doc: schSavedDocRef.current })
    schDirtyRef.current = false
    setLeaveOpen(false)
    onBack()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const typing = isTypingTarget(e.target)
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (mod && key === 's') {
        e.preventDefault()
        void saveNow()
        return
      }
      if (typing) return
      if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if (mod && key === 'y') {
        e.preventDefault()
        redo()
        return
      }
      if (mod && key === 'a') {
        e.preventDefault()
        const s = new Set<string>()
        for (const f of docRef.current.footprints) s.add(f.id)
        for (const tr of docRef.current.traces) s.add(tr.id)
        for (const v of docRef.current.vias) s.add(v.id)
        setSelection(s)
        return
      }
      if (mod) return
      if (e.key === 'Delete') {
        if (selection.size > 0) {
          applyDispatch({ type: 'delete-ids', ids: [...selection] })
          setSelection(new Set())
        }
        return
      }
      if (e.key === 'Escape') {
        setPlaceComponent(null)
        setExportOpen(false)
        setTool('select')
        return
      }
      if (key === 'r') {
        if (tool === 'select') {
          for (const id of selection) {
            if (docRef.current.footprints.some((f) => f.id === id)) {
              applyDispatch({ type: 'rotate-footprint', id, delta: 90 })
            }
          }
        }
        return
      }
      if (key === 'b') {
        if (tool === 'select') {
          const selFps = docRef.current.footprints.filter((f) => selection.has(f.id))
          if (selFps.length > 0) {
            const toBottom = selFps.some((f) => (f.side ?? 'top') === 'top')
            for (const f of selFps) {
              applyDispatch({ type: 'update-footprint', id: f.id, patch: { side: toBottom ? 'bottom' : 'top' } })
            }
            setStatus(toBottom ? '已翻到背面（底层）' : '已翻到正面（顶层）')
          }
        }
        return
      }
      if (e.key === '1') {
        changeTool('select')
        return
      }
      if (e.key === '2') {
        changeTool('place')
        return
      }
      if (e.key === '3') {
        changeTool('route')
        return
      }
      if (e.key === '4') {
        changeTool('via')
        return
      }
      if (e.key === '5') {
        changeTool(outlineShape === 'rect' ? 'outlineRect' : 'outlinePoly')
        return
      }
      if (e.key === '6') {
        changeTool('pad')
        return
      }
      if (e.key === '7') {
        changeTool(pourShape === 'rect' ? 'pourRect' : 'pourPoly')
        return
      }
      if (key === 'f') {
        setFitSignal((v) => v + 1)
        return
      }
      if (e.key.startsWith('Arrow')) {
        const d = e.shiftKey ? grid * 5 : grid
        const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0
        const dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0
        if (dx !== 0 || dy !== 0) {
          e.preventDefault()
          const movable = [...selection].filter((id) => {
            const d = docRef.current
            if (d.traces.some((t) => t.id === id)) return false
            const cr = Object.values(d.copper).flat().find((r) => r.id === id)
            if (cr) return cr.shape !== 'trace'
            return true
          })
          if (movable.length > 0) applyDispatch({ type: 'translate-ids', ids: movable, dx, dy })
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection, tool, grid, outlineShape, pourShape, saveNow, applyDispatch, undo, redo, changeTool])

  // 项目库 = 项目库 JSON 里的条目 + 板上已放置、但还没入库的非内置元件（随项目自动归入，团队共用）
  useEffect(() => {
    setBoardComponents(componentsUsedByBoard(docRef.current), projectId)
    void refreshProjectLibrary(projectId).then(() => {
      setBoardComponents(componentsUsedByBoard(docRef.current), projectId)
    })
    return () => {
      setProjectComponents([], '')
    }
  }, [projectId])

  const boardLibKey = doc.footprints.map((f) => f.libraryId ?? '').join('|')
  useEffect(() => {
    setBoardComponents(componentsUsedByBoard(docRef.current), projectId)
  }, [projectId, boardLibKey])

  const pickComponent = (c: LibraryComponent): void => {
    setPlaceComponent(c)
    setTool('place')
  }

  // 右键「加入个人元件库」：已在个人库 / 内置元件给出提示，其余复制到账号级个人库
  const addToPersonal = useCallback((libId: string): void => {
    const lib = findAnyComponent(libId)
    if (!lib) {
      setLibNotice({ title: '找不到元件', text: '这个元件的封装定义已不存在，无法加入个人元件库。' })
      return
    }
    if (getCustomComponents().some((c) => c.id === libId)) {
      setLibNotice({ title: '已在个人元件库', text: '「' + lib.name + '」已在你的个人元件库中，无需重复添加。' })
      return
    }
    if (LIBRARY.some((c) => c.id === libId)) {
      setLibNotice({ title: '内置元件', text: '「' + lib.name + '」是软件内置元件，无需加入个人元件库。' })
      return
    }
    void addCustomComponents([JSON.parse(JSON.stringify(lib)) as LibraryComponent]).then((res) => {
      if (res.cloudOk) {
        setLibNotice({ title: '已加入个人元件库', text: '「' + lib.name + '」已保存到你的个人元件库并同步到账号，在其它项目里也能使用。' })
      } else {
        setLibNotice({ title: '已加入个人元件库（仅本机）', text: '「' + lib.name + '」已保存在本机缓存，但暂未同步到账号：' + (res.error ?? '未知错误') })
      }
    })
  }, [])

  const syncSchToPcb = useCallback((sch: SchDocument): AgentActionResult => {
    const netlist = extractNetlist(sch)
    const netByPin = new Map<string, string>()
    for (const n of netlist.nets) for (const p of n.pins) netByPin.set(p.ref + '.' + p.pin, n.name)
    const existing = new Map(docRef.current.footprints.map((f) => [f.ref, f]))
    const withNets = (pads: Footprint['pads'], ref: string): Footprint['pads'] =>
      pads.map((p) => {
        if (!p.pin) return p
        const net = netByPin.get(ref + '.' + p.pin)
        if ((p.net ?? '') === (net ?? '')) return p
        const next = { ...p }
        if (net) next.net = net
        else delete next.net
        return next
      })
    let added = 0
    let updated = 0
    let idx = 0
    let assigned = 0
    for (const c of sch.components) {
      const libId = schKindToPcbLibId(c.kind)
      if (!libId) continue
      const old = existing.get(c.ref)
      if (old) {
        const pads = withNets(old.pads, c.ref)
        if (pads.some((p, i) => p !== old.pads[i])) {
          applyDispatch({ type: 'update-footprint', id: old.id, patch: { pads } })
          updated++
        }
        continue
      }
      const lib = findAnyComponent(libId)
      if (!lib) continue
      // 只关联了原理图符号、没有封装焊盘的自定义元件不同步到 PCB
      if (lib.footprint.pads.length === 0) continue
      const x = 24 + (idx % 6) * 18
      const y = 20 + Math.floor(idx / 6) * 16
      idx++
      const fp = instantiateFootprint(lib, x, y, 0, c.ref)
      fp.value = c.value
      const pads = withNets(fp.pads, c.ref)
      assigned += pads.filter((p) => p.net).length
      fp.pads = pads
      applyDispatch({ type: 'add-footprint', fp })
      existing.set(c.ref, fp)
      added++
    }
    setMode('pcb')
    const msg = '已从原理图更新 ' + added + ' 个元件、' + updated + ' 个元件网络 · 网表 ' + netlist.nets.length + ' 个网络 / ' + assigned + ' 个新焊盘已标注网络'
    setStatus(msg)
    return { applied: [msg], errors: [] }
  }, [applyDispatch])
  // 供 Agent 的 sync_schematic_to_pcb 工具调用（始终用最新的原理图文档）
  syncSchRef.current = () => syncSchToPcb(schDocRef.current)

  const doExport = async (format: 'x1' | 'x2', kind: 'package' | 'gerber'): Promise<void> => {
    setExportOpen(false)
    setPreflight(null)
    const cur = docRef.current
    const files = kind === 'package' ? exportManufacturing(cur, format) : exportGerber(cur, format)
    const dir = await window.minihub.dialog.chooseDir()
    if (!dir) return
    try {
      const n = await window.minihub.fs.writeFiles(dir, files)
      setStatus('已导出 ' + n + ' 个' + (kind === 'package' ? '制造' : ' Gerber ') + '文件 → ' + dir)
    } catch (e) {
      setStatus('导出失败：' + (e instanceof Error ? e.message : String(e)))
    }
  }

  // 导出前先做制造前检查；有问题先列出来，让用户决定返回修改还是仍然导出
  const beginExport = (format: 'x1' | 'x2', kind: 'package' | 'gerber'): void => {
    setExportOpen(false)
    const issues = manufacturingPreflight(docRef.current)
    if (issues.length === 0) {
      void doExport(format, kind)
      return
    }
    setPreflight({ format, kind, issues })
  }

  const readOnly = collab?.myRole === 'read'
  readOnlyRef.current = readOnly
  const collabBtn = (
    <Button
      variant={collabOpen ? 'default' : 'outline'}
      size='sm'
      className='h-7 gap-1.5 px-2.5 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5'
      title='多人协作：转私有 / 多人开发、团队码、成员权限'
      onClick={() => { setCollabErr(''); setCollabOpen((v) => !v); void loadCollab() }}
    >
      <Users />
      {collab?.collab ? '协作 · ' + (collab.members?.length ?? 1) + ' 人' : '多人协作'}
    </Button>
  )

  const isOutline = tool === 'outlineRect' || tool === 'outlinePoly'
  const isPour = tool === 'pourRect' || tool === 'pourPoly'
  const toolHint = isOutline
    ? (tool === 'outlineRect' ? '按住左键拖拽画矩形板框，松开完成 · 右键取消' : '左键沿板边加点 · 右键 / 回车 / 双击 闭合 · Esc 取消')
    : isPour
      ? (tool === 'pourRect' ? '按住左键拖拽画矩形铜皮，松开完成 · 右键取消 · 同网络焊盘在铜皮内即连通' : '左键沿板边加点 · 右键 / 回车 / 双击 闭合 · Esc 取消 · 同网络焊盘在铜皮内即连通')
      : tool === 'route'
        ? (routing ? '走线中：左键加点 · 右键 / 双击 完成 · W 换层 · Backspace 回退 · Esc 退出' : '点焊盘开始，或按住拖到终点松手完成 · W 换层打孔 · 右键结束')
        : tool === 'place' ? '左键放置元件 · R 旋转 · 右键 / Esc 退出'
          : tool === 'via' ? '左键放置过孔 · Esc 退出'
            : tool === 'pad' ? '左键放置焊盘 · Esc 退出'
              : '拖动元件 · R 旋转 · B 翻面 · 右键 / Delete 删除 · 方向键微移 · 拖走线端点微调 · Ctrl+Z 撤销 · F 适应画布 · 滚轮缩放 · 中键平移'
  const conn = getPcbConnectivity(doc)
  const copperCount = Object.values(doc.copper).reduce((n, arr) => n + (Array.isArray(arr) ? arr.length : 0), 0)
  const counts = '元件 ' + doc.footprints.length + ' · 走线 ' + doc.traces.length + ' · 过孔 ' + doc.vias.length + ' · 铜皮 ' + copperCount + ' · 网络 ' + conn.nets.length + ' · 飞线 ' + conn.ratlines.length

  return (
    <div className="editor">
      <div className="topbar editor-topbar">
        <Button variant="ghost" size="icon" onClick={handleBack} title="返回项目"><ArrowLeft /></Button>
        <span className="editor-name" title={doc.name}>{doc.name}</span>
        <button
          type='button'
          className={cn('save-state', saveState === 'saved' && 'is-saved')}
          title='点击立即保存 (Ctrl+S)'
          onClick={() => void saveNow()}
        >
          {saveState === 'saved' ? <CheckCircle2 className='h-3.5 w-3.5' /> : <CircleDot className='h-3.5 w-3.5 animate-pulse' />}
          <span>{saveState === 'saved' ? '已保存' : '保存中…'}</span>
        </button>
        <Tabs value={mode} onValueChange={(v) => setMode(v as 'pcb' | 'sch')}>
          <TabsList className='h-8 p-0.5'>
            <TabsTrigger value='sch' className='h-7 px-3 text-xs'>原理图</TabsTrigger>
            <TabsTrigger value='pcb' className='h-7 px-3 text-xs'>PCB</TabsTrigger>
          </TabsList>
        </Tabs>
        {mode === 'pcb' && (
          <div className='tool-group flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5'>
            {PRIMARY_TOOLS.map((t) => {
              const active = tool === t.id || (t.id === 'outline' && isOutline) || (t.id === 'pour' && isPour)
              return (
                <Button
                  key={t.id}
                  size='sm'
                  variant={active ? 'default' : 'ghost'}
                  className='h-7 gap-1.5 px-2.5 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5'
                  title={t.label + ' (' + t.key + ')'}
                  onClick={() => (t.id === 'outline' ? changeTool(outlineShape === 'rect' ? 'outlineRect' : 'outlinePoly') : t.id === 'pour' ? changeTool(pourShape === 'rect' ? 'pourRect' : 'pourPoly') : changeTool(t.id as Tool))}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </Button>
              )
            })}
          </div>
        )}
        <div className="flex-1" />
        {mode === 'pcb' && (
          <>
            <div className='topbar-group flex items-center gap-0.5'>
              <Button variant='ghost' size='icon' title='撤销 (Ctrl+Z)' onClick={undo}><Undo2 /></Button>
              <Button variant='ghost' size='icon' title='重做 (Ctrl+Y)' onClick={redo}><Redo2 /></Button>
            </div>
            <div className='topbar-group flex items-center gap-1'>
              <Button variant={showRatlines ? 'default' : 'ghost'} size='sm' className='h-7 px-2.5 text-xs' title='显示 / 隐藏未连通网络的飞线' onClick={() => setShowRatlines((v) => !v)}>飞线</Button>
              <Button variant='ghost' size='sm' className='h-7 px-2.5 text-xs' title='查看网表与连通状态' onClick={() => setNetlistOpen(true)}>网表</Button>
              <Button variant={view3D ? 'default' : 'ghost'} size='sm' className='h-7 gap-1.5 px-2.5 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5' title={view3D ? '返回 2D 编辑器' : '3D 视图（立体预览，只读）'} onClick={() => setView3D((v) => !v)}><Box />{view3D ? '2D 编辑' : '3D 视图'}</Button>
            </div>
            <Button variant='outline' size='sm' className='h-7 gap-1.5 px-2.5 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5' title='导出制造文件（Gerber / 钻孔 / 网表 / BOM / 贴片坐标）' onClick={() => setExportOpen(true)}><Download />导出制造文件</Button>
          </>
        )}
        <PluginTopbarButtons placement='editor.topbar' />
        {collabBtn}
        <Button variant={agentOpen ? 'default' : 'ghost'} size='icon' onClick={() => setAgentOpen(!agentOpen)} title='Minihub Agent（可读写原理图与 PCB）'><Sparkles /></Button>
      </div>

      {readOnly && (
        <div className='flex shrink-0 items-center gap-2 border-b border-border bg-[color:var(--accent-soft)] px-4 py-1.5 text-xs text-primary'>
          <Users className='h-3.5 w-3.5' />
          你是只读成员{collab?.ownerName ? '（所有者：' + collab.ownerName + '）' : ''}：可以查看、缩放、导出，不能修改 PCB / 原理图。
        </div>
      )}

      {collabOpen && (
        <Dialog open onOpenChange={(o) => { if (!o) setCollabOpen(false) }}>
          <DialogContent className='sm:max-w-lg'>
            <DialogHeader>
              <DialogTitle className='flex items-center gap-2'><Users className='h-4 w-4' />多人协作 · {collab?.name || doc.name}</DialogTitle>
            </DialogHeader>
            {collabErr && <div className='text-xs text-destructive'>{collabErr}</div>}
            {!collab ? (
              <div className='text-xs text-muted-foreground'>加载中…</div>
            ) : collab.myRole !== 'owner' ? (
              <div className='space-y-3'>
                <div className='rounded-lg border border-border p-3 text-xs leading-relaxed'>
                  <div className='text-muted-foreground'>项目所有者</div>
                  <div className='mt-0.5 font-medium'>{collab.ownerName}</div>
                  <div className='mt-2 text-muted-foreground'>你的权限</div>
                  <div className='mt-0.5'>{collab.myRole === 'read' ? '只读（可查看，不能修改）' : '可编辑'}</div>
                </div>
                <div className='text-xs leading-relaxed text-muted-foreground'>只有项目所有者能看到团队码；新成员加入后默认只读，需要所有者把你改为「可编辑」才能修改。</div>
                <div className='flex flex-wrap items-center gap-2'>
                  <Button size='sm' variant='outline' disabled={collabBusy} onClick={() => void leaveCollab()}>退出该协作项目</Button>
                  <div className='flex-1' />
                  <Button variant='outline' onClick={() => setCollabOpen(false)}>关闭</Button>
                </div>
              </div>
            ) : !collab.collab ? (
              <div className='space-y-3'>
                <div className='text-xs leading-relaxed text-muted-foreground'>这个项目现在是<b className='text-foreground'>个人（私有）</b>状态，只有你自己能看到和编辑。转为多人开发后会生成一个团队码，其他用户输入团队码即可加入，你可以给每个成员设定「可编辑 / 只读」权限。</div>
                <div className='flex justify-end gap-2'>
                  <Button variant='outline' onClick={() => setCollabOpen(false)}>取消</Button>
                  <Button onClick={() => setCollabEnabled(true)} disabled={collabBusy}><Users className='h-3.5 w-3.5' />{collabBusy ? '处理中…' : '转为多人开发'}</Button>
                </div>
              </div>
            ) : (
              <div className='space-y-3'>
                <div className='flex flex-wrap items-center gap-2 rounded-lg border border-border bg-[color:var(--accent-soft)] p-2.5 text-xs'>
                  <span className='text-muted-foreground'>团队码</span>
                  <span className='font-mono text-base font-semibold tracking-widest text-primary'>{collab.teamCode}</span>
                  <span className='text-xs text-muted-foreground'>发给同伴，让他在首页「加入多人项目」里输入</span>
                  <div className='flex-1' />
                  <Button size='sm' variant='outline' className='h-7 px-2 text-xs' onClick={copyTeamCode}><Copy className='h-3.5 w-3.5' />{codeCopied ? '已复制' : '复制'}</Button>
                </div>
                <div>
                  <div className='mb-1.5 flex items-center gap-2 text-xs font-medium text-muted-foreground'>
                    成员（{collab.members.length}）
                    {collab.members.length > 6 && <span className='text-xs font-normal'>列表可上下滚动</span>}
                  </div>
                  <div className='max-h-[264px] space-y-1.5 overflow-y-auto pr-1'>
                    {collab.members.map((m) => (
                      <div key={m.userId} className='flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-xs'>
                        <CircleUser className='h-4 w-4 shrink-0 text-muted-foreground' />
                        <span className='min-w-0 flex-1 truncate font-medium'>{m.name}{m.userId === collab.ownerId ? '（我）' : ''}</span>
                        {m.role === 'owner' ? (
                          <Badge variant='secondary' className='font-normal'>所有者</Badge>
                        ) : (
                          <>
                            <Select value={m.role} onValueChange={(v) => changeMemberRole(m.userId, v as 'edit' | 'read')}>
                              <SelectTrigger className='h-7 w-[104px] shrink-0 text-xs'><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value='edit'>可编辑</SelectItem>
                                <SelectItem value='read'>只读</SelectItem>
                              </SelectContent>
                            </Select>
                            <Button size='sm' variant='ghost' className='h-7 shrink-0 px-2 text-xs text-muted-foreground hover:text-destructive' title='移除成员' onClick={() => removeMember(m.userId)}><Trash2 className='h-3.5 w-3.5' /></Button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                <div className='flex flex-wrap items-center gap-2'>
                  <Button size='sm' variant='outline' disabled={collabBusy} onClick={() => setCollabEnabled(false)}>转为私有（清除成员）</Button>
                  <div className='flex-1' />
                  <Button variant='outline' onClick={() => setCollabOpen(false)}>关闭</Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}

      {/* 插件栏：位置选为「编辑器插件栏」的插件前端入口按钮（装了某个插件后多出来的按钮 / 功能） */}
      <PluginFrontendBar placement='editor.bar' />

      {/* Agent 面板放在这一层：原理图 / PCB 视图切换时不会卸载它（对话与正在执行的工具不会中断） */}
      <div className='flex min-h-0 min-w-0 flex-1'>
        <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
      {mode === 'sch' ? (
        <SchView doc={schDoc} rawDispatch={rawSchDispatch} theme={theme} readOnly={readOnly} onSyncToPcb={syncSchToPcb} saveState={schSaveState} />
      ) : (
      <>
      <div className="tool-options">
        {tool === 'select' && (
          <span className="opt-hint">画布左上角切换工具 · 滚轮缩放 · 中键平移 · F 适应画布</span>
        )}
        {tool === 'place' && (
          <>
            <span className="opt-label">当前元件</span>
            <span className="opt-value">{placeComponent ? placeComponent.name : '未选择 — 请在左侧元件库点选'}</span>
          </>
        )}
        {tool === 'route' && (
          <>
            <span className="opt-label">走线层</span>
            <LayerPicker layers={docLayers} value={routeLayer} onChange={setRouteLayer} title='选择走线层（32 层板时在下拉面板里滚动选择）' menuTitle='选择走线层' />
            <span className="opt-label">线宽</span>
            <NumField value={doc.rules.defaultTraceWidth} step={0.05} min={0.1} onChange={(v) => applyDispatch({ type: 'set-rule', key: 'defaultTraceWidth', value: v })} />
            <span className="opt-unit">mm</span>
            <span className="opt-label">拐角</span>
            <Select value={routeMode} onValueChange={(v) => setRouteMode(v as RouteMode)}>
              <SelectTrigger className='h-7 w-[104px] text-xs'><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="45">45°</SelectItem>
                <SelectItem value="90">直角</SelectItem>
                <SelectItem value="any">任意角度</SelectItem>
              </SelectContent>
            </Select>
          </>
        )}
        {tool === 'via' && (
          <>
            <span className="opt-label">孔径</span>
            <NumField value={doc.rules.defaultViaDrill} step={0.05} onChange={(v) => applyDispatch({ type: 'set-rule', key: 'defaultViaDrill', value: v })} />
            <span className="opt-label">外径</span>
            <NumField value={doc.rules.defaultViaDiameter} step={0.05} onChange={(v) => applyDispatch({ type: 'set-rule', key: 'defaultViaDiameter', value: v })} />
            <span className="opt-unit">mm</span>
          </>
        )}
        {tool === 'pad' && (
          <>
            <span className="opt-label">形状</span>
            <Select value={padShape} onValueChange={(v) => setPadShape(v as 'rect' | 'circle' | 'oval')}>
              <SelectTrigger className='h-7 w-[96px] text-xs'><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="rect">矩形</SelectItem>
                <SelectItem value="circle">圆形</SelectItem>
                <SelectItem value="oval">椭圆</SelectItem>
              </SelectContent>
            </Select>
            <span className="opt-label">宽</span>
            <NumField value={padW} step={0.1} min={0.2} onChange={setPadW} />
            <span className="opt-label">高</span>
            <NumField value={padH} step={0.1} min={0.2} onChange={setPadH} />
            <span className="opt-label">孔径</span>
            <NumField value={padDrill} step={0.1} min={0} onChange={setPadDrill} />
            <span className="opt-unit">mm（0=贴片，&gt;0 通孔）</span>
          </>
        )}
        {isPour && (
          <>
            <span className="opt-label">铺铜层</span>
            <LayerPicker layers={docLayers} value={routeLayer} onChange={setRouteLayer} title='选择铺铜层（32 层板时在下拉面板里滚动选择）' menuTitle='选择铺铜层' />
            <span className="opt-label">网络</span>
            <Input
              value={pourNet}
              onChange={(e) => setPourNet(e.target.value)}
              list='pour-net-options'
              placeholder='如 GND'
              title='铺铜所属网络：同网络焊盘/走线落在铜皮内会被视为连通'
              className='h-7 w-[110px] px-2 text-xs'
            />
            <datalist id='pour-net-options'>
              {conn.nets.map((n) => (<option key={n.name} value={n.name} />))}
            </datalist>
            <span className="opt-label">形状</span>
            <Tabs value={tool} onValueChange={(v) => changeTool(v as Tool)}>
              <TabsList className='h-7 p-0.5'>
                <TabsTrigger value='pourRect' className='h-6 px-2.5 text-xs'>矩形</TabsTrigger>
                <TabsTrigger value='pourPoly' className='h-6 px-2.5 text-xs'>多边形</TabsTrigger>
              </TabsList>
            </Tabs>
          </>
        )}
        {isOutline && (
          <>
            <span className="opt-label">形状</span>
            <Tabs value={tool} onValueChange={(v) => changeTool(v as Tool)}>
              <TabsList className='h-7 p-0.5'>
                <TabsTrigger value='outlineRect' className='h-6 px-2.5 text-xs'>矩形</TabsTrigger>
                <TabsTrigger value='outlinePoly' className='h-6 px-2.5 text-xs'>多边形</TabsTrigger>
              </TabsList>
            </Tabs>
          </>
        )}
        <span className="flex-1" />
        <PluginRegion region='editor.tools' />
        <span className="opt-label">栅格</span>
        <Select value={String(grid)} onValueChange={(v) => setGrid(parseFloat(v))}>
          <SelectTrigger className='h-7 w-[96px] text-xs'><SelectValue /></SelectTrigger>
          <SelectContent>
            {[2.5, 1, 0.5, 0.25, 0.1].map((g) => (
              <SelectItem key={g} value={String(g)}>{g} mm</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="editor-body">
        <div className={cn('left-panel', libraryCollapsed && 'is-collapsed')}>
          {libraryCollapsed ? (
            <button
              type='button'
              className='panel-rail'
              title='展开元件库'
              aria-label='展开元件库'
              onClick={() => setLibraryCollapsed(false)}
            >
              <PanelLeftOpen className='h-3.5 w-3.5' />
              <span className='panel-rail-label'>元件库</span>
            </button>
          ) : (
            <>
              <PluginRegion region='editor.left' />
              <LibraryPanel
                onPick={pickComponent}
                activeId={placeComponent?.id ?? null}
                onCollapse={() => setLibraryCollapsed(true)}
                onAddToPersonal={addToPersonal}
                readOnly={readOnly}
              />
            </>
          )}
        </div>
        <div className="canvas-wrap">
          {view3D ? (
            <Board3DView doc={doc} theme={theme} />
          ) : (
          <>
          <EditorCanvas
            doc={doc}
            dispatch={applyDispatch}
            tool={tool}
            grid={grid}
            layers={layers}
            theme={theme}
            placeComponent={placeComponent}
            routeLayer={routeLayer}
            routeMode={routeMode}
            padOpts={{ shape: padShape, w: padW, h: padH, drill: padDrill }}
            selection={selection}
            setSelection={setSelection}
            requestRef={requestRef}
            onRoutingChange={setRouting}
            onToolChange={changeTool}
            fitSignal={fitSignal}
            zoomRequest={zoomRequest}
            showRatlines={showRatlines}
            pourNet={pourNet}
            onAddToPersonal={addToPersonal}
          />
          </>
          )}
          <PluginRegion region='editor.canvas' />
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
              <span className='panel-rail-label'>属性与图层</span>
            </button>
          ) : (
            <>
              <PluginRegion region='editor.right' />
              <PropertiesPanel
                doc={doc}
                selection={selection}
                dispatch={applyDispatch}
                onCollapse={() => setRightCollapsed(true)}
              />
              <LayersPanel
                layers={layers}
                setLayers={setLayers}
                copperLayers={docLayers}
                routeLayer={routeLayer}
                setRouteLayer={setRouteLayer}
                onSetLayerCount={(n) => {
                  const stack = stackOf(n)
                  applyDispatch({ type: 'set-layers', layers: stack })
                  if (!stack.includes(routeLayer)) setRouteLayer('top')
                }}
                grid={grid}
                setGrid={setGrid}
              />
            </>
          )}
        </div>
      </div>

      <div className="statusbar">
        <span className="status-hint" title={toolHint}>{isOutline || isPour ? toolHint : status !== '就绪' ? toolHint + ' · ' + status : toolHint}</span>
        <span className="spacer" />
        <span>{counts}</span>
      </div>
      </>
      )}
        </div>
        {agentOpen && <AgentPanel host={host} projectId={projectId} onClose={() => setAgentOpen(false)} />}
      </div>

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className='sm:max-w-[500px]'>
          <DialogHeader>
            <DialogTitle>导出制造文件</DialogTitle>
            <DialogDescription>可直接交板厂打样的文件包：Gerber + Excellon 钻孔 + 网表 + BOM + 贴片坐标 + 飞针测试文件（FlyingProbeTesting.json）；导出前先做制造前检查。</DialogDescription>
          </DialogHeader>
          <div className='grid gap-2'>
            <Button variant='outline' className='h-auto flex-col items-start gap-1 whitespace-normal p-3 text-left' onClick={() => beginExport('x2', 'package')}>
              <span className='flex items-center gap-1.5 text-[13px] font-medium'><PackageCheck className='h-3.5 w-3.5' />完整制造文件包（Gerber X2 · 推荐）</span>
              <span className='text-xs font-normal text-muted-foreground'>铜层 / 阻焊 GTS·GBS / 钢网 GTP·GBP / 丝印 GTO·GBO / 板框 GKO / 钻孔 / 网表 NETLIST / BOM / 贴片坐标 / README</span>
            </Button>
            <Button variant='outline' className='h-auto flex-col items-start gap-1 whitespace-normal p-3 text-left' onClick={() => beginExport('x1', 'package')}>
              <span className='text-[13px] font-medium'>完整制造文件包（Gerber X1 兼容）</span>
              <span className='text-xs font-normal text-muted-foreground'>同上，但不带 X2 层属性元数据，兼容老 CAM</span>
            </Button>
            <Button variant='outline' className='h-auto flex-col items-start gap-1 whitespace-normal p-3 text-left' onClick={() => beginExport('x2', 'gerber')}>
              <span className='text-[13px] font-medium'>仅 Gerber + 钻孔（X2）</span>
              <span className='text-xs font-normal text-muted-foreground'>不含 BOM、贴片坐标与 README</span>
            </Button>
          </div>
          <DialogFooter>
            <Button variant='outline' onClick={() => setExportOpen(false)}>取消</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!preflight} onOpenChange={(o) => { if (!o) setPreflight(null) }}>
        <DialogContent className='sm:max-w-[560px]'>
          <DialogHeader>
            <DialogTitle className='flex items-center gap-2'><AlertTriangle className='h-4 w-4 text-amber-500' />制造前检查</DialogTitle>
            <DialogDescription>
              发现 {preflight ? preflight.issues.filter((i) => i.level === 'error').length : 0} 个错误、{preflight ? preflight.issues.filter((i) => i.level === 'warn').length : 0} 个警告。建议返回修改；也可以带着这些问题继续导出。
            </DialogDescription>
          </DialogHeader>
          <div className='max-h-64 overflow-y-auto rounded-md border border-border/60 bg-muted/30 p-2 text-xs'>
            {preflight?.issues.map((it, i) => (
              <div key={i} className='flex items-start gap-2 px-1 py-1'>
                <span className={cn('mt-0.5 shrink-0 rounded px-1 py-px text-xs font-semibold', it.level === 'error' ? 'bg-red-500/15 text-red-600' : 'bg-amber-500/15 text-amber-600')}>{it.level === 'error' ? '错误' : '警告'}</span>
                <span className='flex-1 leading-relaxed'>{it.message}</span>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant='outline' onClick={() => setPreflight(null)}>返回修改</Button>
            <Button onClick={() => { if (preflight) void doExport(preflight.format, preflight.kind) }}>仍然导出</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <NetlistDialog
        open={netlistOpen}
        onClose={() => setNetlistOpen(false)}
        title='网表 · PCB 连通状态'
        description='按焊盘网络分组，检查焊盘 / 走线 / 过孔是否真实连通；未连通的块之间会生成飞线（画布上的琥珀色虚线）。'
        nets={conn.nets.map((n) => ({ name: n.name, pins: n.pins, connected: n.connected, ratlineCount: n.ratlineCount }))}
        warnings={[
          ...(conn.openNets > 0 ? ['还有 ' + conn.openNets + ' 个网络未连通，共 ' + conn.ratlines.length + ' 条飞线：在画布顶部用「飞线」开关显示。'] : []),
          ...(conn.noNetPads > 0 ? ['还有 ' + conn.noNetPads + ' 个焊盘没有网络：可从原理图点「更新到 PCB」同步网表，或在属性面板里手动填写。'] : [])
        ]}
      />

      <Dialog open={!!libNotice} onOpenChange={(o) => { if (!o) setLibNotice(null) }}>
        <DialogContent className='sm:max-w-[420px]'>
          <DialogHeader>
            <DialogTitle>{libNotice?.title ?? ''}</DialogTitle>
            <DialogDescription>{libNotice?.text ?? ''}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setLibNotice(null)}>知道了</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={leaveOpen} onOpenChange={setLeaveOpen}>
        <DialogContent className='sm:max-w-[440px]'>
          <DialogHeader>
            <DialogTitle>退出项目</DialogTitle>
            <DialogDescription>把当前修改保存到云端，还是放弃本次修改并回到上次保存的版本？</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant='ghost' onClick={leaveDiscard}>放弃修改并退出</Button>
            <Button onClick={() => void leaveWithSave()}>保存并退出</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
