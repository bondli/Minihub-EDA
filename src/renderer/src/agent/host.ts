// 用途：IAgentHost 实现：读取当前 PCB 与原理图；applyActions（放/移/转元件、走线、过孔、删除、设网络、折线、板框、层数、铺铜、规则、改元件/走线属性）；
// applySchActions（原理图：放符号、改位号/值/坐标/旋转、导线、网络标签、删除）；syncSchToPcb；runTests、zoomTo、listLibrary、快照/回滚。
import type { PcbDocument, Point, Via } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import type { LibraryComponent } from '@/types/library'
import type { IAgentHost, AgentContext, AgentAction, AgentSchAction, AgentTestReport, AgentActionResult, AgentUiState } from './types'
import { uid, pointInPolygon, dist } from '@/lib/geo'
import { instantiateFootprint, type PcbAction } from '@/store/pcbStore'
import type { SchAction } from '@/sch/schStore'
import { instantiateSchComp } from '@/sch/schStore'
import { findSymbol } from '@/sch/symbols'
import { stackOf, layersOf } from '@/types/layers'
import { findAnyComponent, listAllComponents } from '@/library/custom'
import { nextNet, padWorldPosition } from '@/editor/tools'
import { runDrc } from './drc'

export interface AgentHostOptions {
  getSelection?: () => string[]
  zoomTo?: (points: Point[]) => void
  requestRef?: (prefix: string) => string
  /** 编辑器恢复整个文档（撤销整轮 Agent 修改用） */
  restoreDoc?: (doc: PcbDocument) => void
  getUiState?: () => AgentUiState
  selectIds?: (ids: string[]) => void
  setActiveLayer?: (layer: string) => void
  // ---- 原理图（编辑器提供后 Agent 才能读写原理图）----
  getSch?: () => SchDocument
  dispatchSch?: (a: SchAction) => void
  restoreSch?: (doc: SchDocument) => void
  switchMode?: (mode: 'pcb' | 'sch') => void
  syncSchToPcb?: () => AgentActionResult
}

export function createAgentHost(
  getDoc: () => PcbDocument,
  dispatch: (a: PcbAction) => void,
  opts: AgentHostOptions = {}
): IAgentHost {
  const listeners = new Set<(doc: PcbDocument) => void>()
  let checkpointDoc: PcbDocument | null = null
  let checkpointSch: SchDocument | null = null

  const emit = (): void => {
    const d = getDoc()
    for (const l of listeners) l(d)
  }

  const emptySch = (): SchDocument => ({ format: 'minihub-sch', version: 1, name: '', updatedAt: 0, components: [], wires: [], labels: [] })
  const getSch = (): SchDocument => (opts.getSch ? opts.getSch() : emptySch())
  const clone = <T,>(v: T): T => {
    try {
      return JSON.parse(JSON.stringify(v)) as T
    } catch {
      return v
    }
  }

  const nextSchRef = (sch: SchDocument, prefix: string): string => {
    let max = 0
    for (const c of sch.components) {
      const m = /^([A-Za-z]+)(\d+)$/.exec(c.ref)
      if (m && m[1].toUpperCase() === prefix.toUpperCase()) max = Math.max(max, parseInt(m[2], 10))
    }
    return prefix + (max + 1)
  }

  return {
    getContext(): AgentContext {
      const doc = getDoc()
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (const poly of doc.outline) {
        for (const p of poly) {
          minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
          minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
        }
      }
      const center = isFinite(minX) ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } : { x: 0, y: 0 }
      return { doc, sch: getSch(), viewport: { center, scale: 1 }, selection: opts.getSelection ? opts.getSelection() : [] }
    },

    applyActions(actions: AgentAction[]): AgentActionResult {
      const applied: string[] = []
      const errors: string[] = []
      for (const a of actions) {
        const doc = getDoc()
        switch (a.type) {
          case 'move-footprint': {
            const fp = doc.footprints.find((f) => f.id === a.id)
            if (!fp) { errors.push('找不到元件 ' + a.id); break }
            dispatch({ type: 'move-footprint', id: a.id, x: a.x, y: a.y })
            applied.push('已移动 ' + fp.ref + ' 到 (' + a.x + ', ' + a.y + ')')
            break
          }
          case 'rotate-footprint': {
            const fp = doc.footprints.find((f) => f.id === a.id)
            if (!fp) { errors.push('找不到元件 ' + a.id); break }
            dispatch({ type: 'rotate-footprint', id: a.id, delta: a.delta })
            applied.push('已旋转 ' + fp.ref + ' ' + a.delta + '°')
            break
          }
          case 'place-footprint': {
            const lib = findAnyComponent(a.libraryId)
            if (!lib) { errors.push('元件库中找不到 ' + a.libraryId); break }
            const ref = a.ref && a.ref.trim() ? a.ref.trim() : (opts.requestRef ? opts.requestRef(lib.refPrefix) : lib.refPrefix + (doc.footprints.length + 1))
            const fp = instantiateFootprint(lib, a.x, a.y, a.rotation ?? 0, ref)
            dispatch({ type: 'add-footprint', fp })
            applied.push('已放置 ' + ref + '（' + lib.name + '）于 (' + a.x + ', ' + a.y + ')，id=' + fp.id)
            break
          }
          case 'add-trace': {
            const pts = (a.points || []).filter((p) => typeof p.x === 'number' && typeof p.y === 'number')
            if (pts.length < 2) { errors.push('走线至少需要 2 个点'); break }
            const net = a.net && a.net.trim() ? a.net.trim() : nextNet(doc)
            const tr = {
              id: uid('t-'),
              net,
              layer: a.layer || 'top',
              width: typeof a.width === 'number' && a.width > 0 ? a.width : doc.rules.defaultTraceWidth,
              points: pts
            }
            dispatch({ type: 'add-trace', trace: tr })
            applied.push('已添加走线 ' + tr.id + '（net ' + tr.net + '，' + tr.layer + ' 层，' + tr.width + 'mm，' + pts.length + ' 个点）')
            break
          }
          case 'add-via': {
            const v: Via = {
              id: uid('v-'),
              net: a.net && a.net.trim() ? a.net.trim() : nextNet(doc),
              x: a.x,
              y: a.y,
              drill: a.drill ?? doc.rules.defaultViaDrill,
              diameter: a.diameter ?? doc.rules.defaultViaDiameter
            }
            dispatch({ type: 'add-via', via: v })
            applied.push('已添加过孔 ' + v.id + ' 于 (' + a.x + ', ' + a.y + ')，net ' + v.net)
            break
          }
          case 'delete': {
            const ids = a.ids || []
            dispatch({ type: 'delete-ids', ids })
            applied.push('已删除 ' + ids.length + ' 个对象：' + ids.join(', '))
            break
          }
          case 'set-trace-points': {
            const tr = doc.traces.find((t) => t.id === a.id)
            if (!tr) { errors.push('找不到走线 ' + a.id); break }
            if (!Array.isArray(a.points) || a.points.length < 2) { errors.push('走线至少需要 2 个点'); break }
            dispatch({ type: 'set-trace-points', id: a.id, points: a.points })
            applied.push('已改写走线 ' + a.id + ' 为 ' + a.points.length + ' 个点')
            break
          }
          case 'set-net': {
            let okTarget = false
            if (a.target === 'pad') okTarget = doc.footprints.some((f) => f.pads.some((p) => p.id === a.id))
            else if (a.target === 'via') okTarget = doc.vias.some((v) => v.id === a.id)
            else if (a.target === 'trace') okTarget = doc.traces.some((t) => t.id === a.id)
            else if (a.target === 'copper') okTarget = Object.values(doc.copper).some((arr) => arr.some((r) => r.id === a.id))
            if (!okTarget) { errors.push('找不到 ' + a.target + ' 对象 ' + a.id); break }
            dispatch({ type: 'set-net', target: a.target, id: a.id, net: a.net })
            applied.push('已把 ' + a.target + ' ' + a.id + ' 的网络设为 ' + (a.net || '（清空）'))
            break
          }
          case 'set-trace-point': {
            const tr = doc.traces.find((t) => t.id === a.id)
            if (!tr) { errors.push('找不到走线 ' + a.id); break }
            if (a.index < 1 || a.index >= tr.points.length) { errors.push('走线 ' + a.id + ' 没有 index=' + a.index + ' 的节点（0 为起点，锁定）'); break }
            dispatch({ type: 'set-trace-point', id: a.id, index: a.index, point: a.point })
            applied.push('已把走线 ' + a.id + ' 的第 ' + a.index + ' 个节点移到 (' + a.point.x + ', ' + a.point.y + ')')
            break
          }
          case 'set-outline': {
            const polys = (a.polys || []).filter((poly) => Array.isArray(poly) && poly.length >= 3 && poly.every((p) => p && typeof p.x === 'number' && typeof p.y === 'number'))
            if (polys.length === 0) { errors.push('板框至少需要 1 个多边形，且每个多边形至少 3 个点'); break }
            dispatch({ type: 'set-outline', polys })
            applied.push('已设置板框：' + polys.length + ' 个多边形，共 ' + polys.reduce((s, p) => s + p.length, 0) + ' 个点')
            break
          }
          case 'set-layer-count': {
            const count = Math.round(Number(a.count))
            if (!isFinite(count) || count < 2 || count > 32) { errors.push('铜层数必须是 2–32 的整数'); break }
            if (count % 2 !== 0) { errors.push('铜层数必须是偶数（2 / 4 / 6 … 32）'); break }
            const next = stackOf(count)
            dispatch({ type: 'set-layers', layers: next })
            const cur = opts.getUiState ? opts.getUiState().activeLayer : 'top'
            if (!next.includes(cur) && opts.setActiveLayer) opts.setActiveLayer('top')
            applied.push('已把铜层数设为 ' + count + ' 层：' + next.join(' / '))
            break
          }
          case 'add-copper': {
            const pts = (a.points || []).filter((p) => p && typeof p.x === 'number' && typeof p.y === 'number')
            if (pts.length < 3) { errors.push('铺铜（多边形铜皮）至少需要 3 个点'); break }
            const stack = layersOf(doc)
            const layer = a.layer && stack.includes(a.layer) ? a.layer : 'top'
            const region = { id: uid('cu-'), layer, shape: 'polygon' as const, points: pts, net: a.net && a.net.trim() ? a.net.trim() : undefined }
            dispatch({ type: 'add-copper', region })
            applied.push('已在 ' + layer + ' 层添加铺铜 ' + region.id + '（' + pts.length + ' 个点' + (region.net ? '，net ' + region.net : '，无网络') + '）')
            break
          }
          case 'update-footprint': {
            const fp = doc.footprints.find((f) => f.id === a.id)
            if (!fp) { errors.push('找不到元件 ' + a.id); break }
            const patch = { ...(a.patch || {}) }
            if (patch.side && patch.side !== 'top' && patch.side !== 'bottom') delete patch.side
            if (patch.ref && patch.ref.trim() && doc.footprints.some((f) => f.id !== fp.id && f.ref.toLowerCase() === patch.ref!.trim().toLowerCase())) {
              errors.push('位号已存在 ' + patch.ref)
              delete patch.ref
            }
            if (Object.keys(patch).length === 0) { errors.push('没有可修改的字段（可改 ref / value / desc / side）'); break }
            dispatch({ type: 'update-footprint', id: fp.id, patch })
            applied.push('已修改元件 ' + fp.ref + '：' + Object.keys(patch).map((k) => k + '=' + String((patch as Record<string, unknown>)[k])).join('，'))
            break
          }
          case 'update-trace': {
            const tr = doc.traces.find((t) => t.id === a.id)
            if (!tr) { errors.push('找不到走线 ' + a.id); break }
            const patch: { net?: string; layer?: string; width?: number; desc?: string } = {}
            const stack = layersOf(doc)
            if (a.patch?.layer !== undefined) {
              if (!stack.includes(a.patch.layer)) { errors.push('没有铜层 ' + a.patch.layer + '，可用层：' + stack.join(' / ')); break }
              patch.layer = a.patch.layer
            }
            if (a.patch?.net !== undefined) patch.net = a.patch.net
            if (a.patch?.desc !== undefined) patch.desc = a.patch.desc
            if (a.patch?.width !== undefined) {
              if (!(typeof a.patch.width === 'number' && a.patch.width > 0)) { errors.push('走线宽度必须大于 0'); break }
              patch.width = a.patch.width
            }
            if (Object.keys(patch).length === 0) { errors.push('没有可修改的字段（可改 net / layer / width / desc）'); break }
            dispatch({ type: 'update-trace', id: tr.id, patch })
            applied.push('已修改走线 ' + tr.id + '：' + Object.keys(patch).map((k) => k + '=' + String((patch as Record<string, unknown>)[k])).join('，'))
            break
          }
          case 'set-rule': {
            const keys = ['defaultTraceWidth', 'defaultClearance', 'defaultViaDrill', 'defaultViaDiameter']
            if (!keys.includes(a.key)) { errors.push('未知规则 ' + String(a.key) + '，可用：' + keys.join(' / ')); break }
            const value = Number(a.value)
            if (!isFinite(value) || value < 0) { errors.push('规则值必须是非负数'); break }
            const before = doc.rules[a.key]
            dispatch({ type: 'set-rule', key: a.key, value })
            applied.push('已把规则 ' + a.key + ' 从 ' + before + ' 改为 ' + value)
            break
          }
        }
      }
      emit()
      return { applied, errors }
    },

    // ---- 原理图：把高层动作翻译成 schReducer 的动作（编辑器把 reducer 放在 EditorView 里，切换视图不丢）----
    applySchActions(actions: AgentSchAction[]): AgentActionResult {
      const applied: string[] = []
      const errors: string[] = []
      const results: Record<string, unknown>[] = []
      if (!opts.getSch || !opts.dispatchSch) return { applied, errors: ['当前编辑器不支持原理图操作'] }
      const schDispatch = opts.dispatchSch
      for (const a of actions) {
        const sch = getSch()
        switch (a.type) {
          case 'place-component': {
            const def = findSymbol(a.kind)
            if (!def) { errors.push('找不到原理图符号 ' + a.kind); break }
            const ref = a.ref && a.ref.trim() ? a.ref.trim() : nextSchRef(sch, def.refPrefix)
            if (sch.components.some((c) => c.ref === ref)) { errors.push('位号已存在 ' + ref); break }
            const comp = instantiateSchComp(def, a.x, a.y, a.rotation ?? 0, ref)
            if (a.value !== undefined && a.value !== '') comp.value = a.value
            schDispatch({ type: 'add-component', comp })
            applied.push('已在原理图放置 ' + ref + '（' + def.name + '，值 ' + comp.value + '）于 (' + a.x + ', ' + a.y + ')，id=' + comp.id)
            results.push({ component: { id: comp.id, ref: comp.ref, kind: comp.kind, symbol: def.name, value: comp.value, x: comp.x, y: comp.y } })
            break
          }
          case 'update-component': {
            const comp = sch.components.find((c) => c.id === a.id)
            if (!comp) { errors.push('找不到原理图元件 ' + a.id); break }
            const notes: string[] = []
            if (typeof a.x === 'number' && typeof a.y === 'number' && (a.x !== comp.x || a.y !== comp.y)) {
              schDispatch({ type: 'move-component', id: comp.id, x: a.x, y: a.y })
              notes.push('移到 (' + a.x + ', ' + a.y + ')')
            }
            if (typeof a.rotation === 'number' && isFinite(a.rotation)) {
              const target = ((a.rotation % 360) + 360) % 360
              const delta = ((target - comp.rotation) % 360 + 360) % 360
              if (delta) {
                schDispatch({ type: 'rotate-component', id: comp.id, delta })
                notes.push('旋转到 ' + target + '°')
              }
            }
            let newRef: string | undefined
            if (a.ref !== undefined && a.ref !== '' && a.ref !== comp.ref) {
              if (sch.components.some((c) => c.id !== comp.id && c.ref === a.ref)) errors.push('位号已存在 ' + a.ref)
              else { newRef = a.ref; notes.push('位号 ' + comp.ref + ' → ' + a.ref) }
            }
            let newValue: string | undefined
            if (a.value !== undefined && a.value !== comp.value) { newValue = a.value; notes.push('值 ' + comp.value + ' → ' + a.value) }
            if (newRef !== undefined || newValue !== undefined) schDispatch({ type: 'update-component', id: comp.id, ref: newRef, value: newValue })
            if (notes.length) applied.push('已修改原理图元件 ' + comp.ref + '：' + notes.join('，'))
            results.push({ id: comp.id, ref: newRef ?? comp.ref, value: newValue ?? comp.value })
            break
          }
          case 'delete': {
            const ids = (a.ids || []).filter(Boolean)
            if (ids.length === 0) { errors.push('没有要删除的原理图对象'); break }
            schDispatch({ type: 'delete-ids', ids })
            applied.push('已删除原理图对象 ' + ids.length + ' 个：' + ids.join(', '))
            break
          }
          case 'add-wire': {
            const pts = (a.points || []).filter((p) => p && typeof p.x === 'number' && typeof p.y === 'number').map((p) => ({ x: p.x, y: p.y }))
            if (pts.length < 2) { errors.push('原理图导线至少需要 2 个点'); break }
            // 与手动画导线一致：相邻两点既不同 x 也不同 y 时插入正交拐角（先水平后垂直）
            const out: Point[] = [pts[0]]
            for (let i = 1; i < pts.length; i++) {
              const p0 = out[out.length - 1]
              const b = pts[i]
              if (p0.x !== b.x && p0.y !== b.y) out.push({ x: b.x, y: p0.y })
              out.push(b)
            }
            const wire = { id: uid('sw-'), points: out }
            schDispatch({ type: 'add-wire', wire })
            applied.push('已添加原理图导线 ' + wire.id + '：' + pts.map((p) => '(' + p.x + ',' + p.y + ')').join(' → '))
            break
          }
          case 'add-label': {
            const text = String(a.text ?? '').trim()
            if (!text) { errors.push('网络标签文字不能为空'); break }
            const label = { id: uid('sl-'), text, x: a.x, y: a.y }
            schDispatch({ type: 'add-label', label })
            applied.push('已放置网络标签「' + text + '」于 (' + a.x + ', ' + a.y + ')，id=' + label.id)
            break
          }
        }
      }
      emit()
      return { applied, errors, results }
    },

    switchMode(mode: 'pcb' | 'sch'): void {
      if (opts.switchMode) opts.switchMode(mode)
    },

    syncSchToPcb(): AgentActionResult {
      if (!opts.syncSchToPcb) return { applied: [], errors: ['当前编辑器不支持同步原理图到 PCB'] }
      return opts.syncSchToPcb()
    },

    async runTests(): Promise<AgentTestReport> {
      return runDrc(getDoc())
    },

    subscribe(listener: (doc: PcbDocument) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    zoomTo(points: Point[]): void {
      if (opts.zoomTo && points.length > 0) opts.zoomTo(points)
    },

    listLibrary(): LibraryComponent[] {
      return listAllComponents()
    },

    checkpoint(): void {
      // 深拷贝一份当前文档作为整轮改动的回滚点（PCB + 原理图）
      checkpointDoc = clone(getDoc())
      checkpointSch = opts.getSch ? clone(getSch()) : null
    },

    rollback(): void {
      const snap = checkpointDoc
      const snapSch = checkpointSch
      checkpointDoc = null
      checkpointSch = null
      if (snap) {
        if (opts.restoreDoc) opts.restoreDoc(snap)
        else dispatch({ type: 'load', doc: snap })
      }
      if (snapSch && opts.restoreSch) opts.restoreSch(snapSch)
      if (snap) emit()
    },

    captureSnapshot(): PcbDocument {
      return clone(getDoc())
    },

    restoreSnapshot(doc: PcbDocument): void {
      const snap = clone(doc)
      if (opts.restoreDoc) opts.restoreDoc(snap)
      else dispatch({ type: 'load', doc: snap })
      emit()
    },

    captureSchSnapshot(): SchDocument {
      return clone(getSch())
    },

    restoreSchSnapshot(doc: SchDocument): void {
      const snap = clone(doc)
      if (opts.restoreSch) opts.restoreSch(snap)
      else if (opts.dispatchSch) opts.dispatchSch({ type: 'load', doc: snap })
      emit()
    },

    getUiState(): AgentUiState {
      return opts.getUiState ? opts.getUiState() : { activeLayer: 'top', grid: 0.5, mode: 'pcb' }
    },

    selectIds(ids: string[]): void {
      if (opts.selectIds) opts.selectIds(ids)
    },

    setActiveLayer(layer: string): void {
      if (opts.setActiveLayer) opts.setActiveLayer(layer)
    }
  }
}

export function footprintPadsWorld(doc: PcbDocument, fpId: string): Point[] {
  const fp = doc.footprints.find((f) => f.id === fpId)
  if (!fp) return []
  return fp.pads.map((p) => padWorldPosition(fp, p))
}
